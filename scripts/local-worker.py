#!/usr/bin/env python3
"""Generate and validate one local patch using OpenRouter's free route.

This prototype never runs model-produced shell commands. It asks for a unified
diff, applies it only inside a temporary Git worktree, then runs fixed checks.
"""

import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import urllib.request


MAX_CONTEXT_CHARS = 24_000
SKIP_PARTS = {".git", "node_modules", "data", "__pycache__", ".venv"}
FREE_FALLBACK_MODELS = (
    "z-ai/glm-5.3:free",
    "google/gemma-4-31b-it:free",
    "openrouter/free",
    "recursive/flint-v1.1:free",
)


def run(command, cwd, *, capture=True):
    return subprocess.run(command, cwd=cwd, check=True, text=True,
                          stdout=subprocess.PIPE if capture else None,
                          stderr=subprocess.STDOUT if capture else None).stdout or ""


def repo_context(repo, intent):
    chunks = []
    intent_words = {word.lower() for word in re.findall(r"[a-zA-Z0-9_:-]+", intent) if len(word) > 2}
    candidates = []
    for path in sorted(repo.rglob("*")):
        if not path.is_file() or any(part in SKIP_PARTS for part in path.parts):
            continue
        if path.suffix.lower() in {".pem", ".key", ".p12", ".sqlite", ".db"} or path.name.startswith(".env"):
            continue
        try:
            content = path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        relative = str(path.relative_to(repo))
        haystack = f"{relative} {content}".lower()
        score = sum(1 for word in intent_words if word in haystack)
        if relative in {"package.json", "README.md", "index.html"}:
            score += 4
        candidates.append((score, relative, content))
    used = 0
    for score, relative, content in sorted(candidates, key=lambda item: (-item[0], item[1])):
        block = f"\n--- {relative} ---\n{content}\n"
        if used + len(block) > MAX_CONTEXT_CHARS:
            continue
        chunks.append(block)
        used += len(block)
        if used >= MAX_CONTEXT_CHARS:
            break
    return "".join(chunks)


def request_model(model, messages, max_tokens, json_mode=False):
    key = os.environ.get("OPENROUTER_API_KEY", "").strip()
    if not key:
        raise RuntimeError("OPENROUTER_API_KEY is not configured; no model request was sent")
    payload = {"model": model, "max_tokens": max_tokens, "messages": messages,
               "tool_choice": "none", "include_reasoning": False}
    if model in {"z-ai/glm-5.3:free", "google/gemma-4-31b-it:free"}:
        payload["reasoning"] = {"max_tokens": 256}
    if json_mode:
        payload["response_format"] = {"type": "json_object"}
    request = urllib.request.Request(
        "https://openrouter.ai/api/v1/chat/completions",
        data=json.dumps(payload).encode(),
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            result = json.loads(response.read())
    except urllib.error.HTTPError as error:
        details = error.read().decode("utf-8", errors="replace")
        try:
            error_body = json.loads(details).get("error", {})
            provider_error = error_body.get("message", "")
            provider_code = error_body.get("code", "")
        except (json.JSONDecodeError, AttributeError):
            provider_error = ""
            provider_code = ""
        raise RuntimeError(f"OpenRouter returned HTTP {error.code} (provider_code={provider_code}): {provider_error[:300] or 'request rejected'}") from None
    choices = result.get("choices") or []
    content = choices[0].get("message", {}).get("content") if choices else None
    if not isinstance(content, str) or not content.strip():
        finish_reason = choices[0].get("finish_reason", "unknown") if choices else "no_choices"
        raise RuntimeError(f"OpenRouter returned no text content (finish_reason={finish_reason}); inspect provider availability")
    return content


def request_free_model(preferred, messages, max_tokens, json_mode=False):
    candidates = [preferred] + [model for model in FREE_FALLBACK_MODELS if model != preferred]
    errors = []
    for model in candidates:
        try:
            content = request_model(model, messages, max_tokens, json_mode=json_mode)
            if model != preferred:
                print(f"Used free fallback model: {model}", flush=True)
            return content
        except RuntimeError as error:
            errors.append(f"{model}: {error}")
    raise RuntimeError("All approved free models failed: " + "; ".join(errors))


def plan_and_route(intent, temp):
    plan = {
        "title": intent[:120],
        "summary": intent,
        "steps": ["Inspect the relevant files", "Apply the smallest scoped change", "Run configured checks"],
    }
    plan_path = Path(temp) / "plan.json"
    plan_path.write_text(json.dumps(plan), encoding="utf-8")
    decision = run(["node", str(Path(__file__).with_name("model-router.js")), str(plan_path)], Path(__file__).resolve().parents[1])
    print(f"Routing decision: {decision.strip()}", flush=True)
    return json.dumps(plan, ensure_ascii=False)


def apply_model_edits(worktree, response_text):
    try:
        response = json.loads(response_text)
    except json.JSONDecodeError as error:
        raise RuntimeError(f"Model edit response is not valid JSON: {error.msg}") from None
    edits = response.get("files") if isinstance(response, dict) else None
    if not isinstance(edits, list) or not edits:
        raise RuntimeError("Model edit response must contain a non-empty files array")

    changed = set()
    for item in edits:
        if not isinstance(item, dict) or not isinstance(item.get("path"), str):
            raise RuntimeError("Each file edit must include a relative path")
        path = (worktree / item["path"]).resolve()
        if not path.is_relative_to(worktree.resolve()) or not path.is_file():
            raise RuntimeError(f"Edit target must be an existing file inside the worktree: {item['path']}")
        replacements = item.get("replacements")
        if not isinstance(replacements, list) or not replacements:
            raise RuntimeError(f"Edit target has no replacements: {item['path']}")
        content = path.read_text(encoding="utf-8")
        for replacement in replacements:
            if not isinstance(replacement, dict) or not isinstance(replacement.get("find"), str) or not replacement["find"] or not isinstance(replacement.get("replace"), str):
                raise RuntimeError(f"Replacement must include non-empty find and string replace values: {item['path']}")
            occurrences = content.count(replacement["find"])
            if occurrences != 1:
                raise RuntimeError(f"Expected one exact match in {item['path']}, found {occurrences}")
            content = content.replace(replacement["find"], replacement["replace"], 1)
        path.write_text(content, encoding="utf-8")
        changed.add(item["path"])
    return sorted(changed)


def configured_checks(worktree):
    config_path = worktree / ".sdlc-checks.json"
    if not config_path.is_file():
        raise RuntimeError("Repository check configuration .sdlc-checks.json is missing")
    try:
        config = json.loads(config_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise RuntimeError(f"Invalid .sdlc-checks.json: {error}") from None
    scripts = config.get("scripts") if isinstance(config, dict) and config.get("version") == 1 else None
    if not isinstance(scripts, list) or not scripts or any(not isinstance(name, str) or not re.fullmatch(r"[a-zA-Z0-9:_-]+", name) for name in scripts):
        raise RuntimeError(".sdlc-checks.json must contain version 1 and a non-empty scripts array of npm script names")
    package_path = worktree / "package.json"
    if not package_path.is_file():
        raise RuntimeError("Configured npm checks require package.json")
    package = json.loads(package_path.read_text(encoding="utf-8"))
    available = package.get("scripts", {})
    missing = [name for name in scripts if name not in available]
    if missing:
        raise RuntimeError("Configured npm scripts are missing: " + ", ".join(missing))
    return [{"id": name, "command": ["npm", "run", name]} for name in scripts]


def main():
    if len(sys.argv) != 3:
        raise RuntimeError("Usage: python3 scripts/local-worker.py <repo-path> <task-description>")
    repo = Path(sys.argv[1]).expanduser().resolve()
    intent = sys.argv[2].strip()
    if not repo.is_dir() or not (repo / ".git").exists():
        raise RuntimeError("Repository path must be a Git working tree")
    if not intent:
        raise RuntimeError("Task description is required")
    if run(["git", "status", "--porcelain"], repo):
        raise RuntimeError("Source repository has uncommitted changes; commit or stash them first")

    base = run(["git", "rev-parse", "HEAD"], repo).strip()
    with tempfile.TemporaryDirectory(prefix="sdlc-task-") as temp:
        worktree = Path(temp) / "worktree"
        run(["git", "worktree", "add", "--detach", str(worktree), base], repo)
        try:
            plan_text = plan_and_route(intent, temp)
            route_decision = json.loads(run(["node", str(Path(__file__).with_name("model-router.js")), str(Path(temp) / "plan.json")], Path(__file__).resolve().parents[1]))
            model = route_decision["selectedRoute"]
            context = repo_context(worktree, intent)
            edit_response = request_free_model(model, [
                {"role": "system", "content": "Return JSON only with shape {\"files\":[{\"path\":\"relative/path\",\"replacements\":[{\"find\":\"exact existing text\",\"replace\":\"replacement text\"}]}]}. Every find string must occur exactly once in the supplied file. Include only existing repository files and the smallest necessary edits. Do not return diffs, markdown, or prose."},
                {"role": "user", "content": f"Approved plan:\n{plan_text}\nTask:\n{intent}\nRepository files:\n{context}"},
            ], 3000, json_mode=True)
            print("Model edit response:\n" + edit_response, flush=True)
            changed_paths = apply_model_edits(worktree, edit_response)
            print("Edited files: " + ", ".join(changed_paths), flush=True)
            diff = run(["git", "diff", "--"], worktree)
            if not diff.strip():
                raise RuntimeError("Validated model edits produced no diff")
            print("Generated diff:\n" + diff, flush=True)
            proposed_commit = run(["git", "write-tree"], worktree).strip()
            check_definitions = configured_checks(worktree)
            check_results = []
            for definition in check_definitions:
                try:
                    result = subprocess.run(definition["command"], cwd=worktree, text=True,
                                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                            timeout=180, check=False)
                    check_results.append({
                        "id": definition["id"],
                        "status": "passed" if result.returncode == 0 else "failed",
                        "exit_code": result.returncode,
                        "output": result.stdout[-12000:],
                        "commit_tree": proposed_commit,
                    })
                except subprocess.TimeoutExpired as error:
                    output = error.stdout or ""
                    if isinstance(output, bytes):
                        output = output.decode("utf-8", errors="replace")
                    check_results.append({"id": definition["id"], "status": "timed_out",
                                          "exit_code": None, "output": output[-12000:],
                                          "commit_tree": proposed_commit, "timeout_seconds": 180})
            checks_path = Path(temp) / "check-results.json"
            checks_path.write_text(json.dumps({"commit_tree": proposed_commit, "checks": check_results}, ensure_ascii=False), encoding="utf-8")
            print("Check results JSON:\n" + checks_path.read_text(encoding="utf-8"), flush=True)
            if any(item["status"] != "passed" for item in check_results):
                raise RuntimeError("One or more configured checks did not pass")
            print(f"Proposed tree: {proposed_commit}", flush=True)
            print(f"Base commit: {base}")
            print("Proposed diff:")
            print(run(["git", "diff", "--"], worktree))
        finally:
            subprocess.run(["git", "worktree", "remove", "--force", str(worktree)], cwd=repo,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"Local worker failed: {error}", file=sys.stderr)
        sys.exit(1)
