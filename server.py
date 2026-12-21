#!/usr/bin/env python3
"""Local development server and durable task-intake API.

This is a local-only development foundation, not a production service. It stores
task requests in SQLite and can verify one GitHub App installation. It does not
execute agents or run checks.
"""

from datetime import datetime, timezone
from contextlib import closing
import base64
import hashlib
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import stat
import sys
import tempfile
from urllib.parse import parse_qs, quote, urlencode, urlsplit
import secrets
import sqlite3
import subprocess
import threading
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
import uuid

try:
    import jwt
except ImportError:  # pragma: no cover - reported clearly when GitHub is configured
    jwt = None


ROOT = Path(__file__).resolve().parent
DATABASE = ROOT / "data" / "tasks.sqlite3"
MAX_BODY_BYTES = 64 * 1024


def load_local_env():
    """Load simple KEY=VALUE entries without overriding process environment."""
    env_path = ROOT / ".env"
    if not env_path.is_file():
        return
    if os.name == "posix":
        os.chmod(env_path, 0o600)
    for line in env_path.read_text(encoding="utf-8").splitlines():
        entry = line.strip()
        if not entry or entry.startswith("#") or "=" not in entry:
            continue
        key, value = entry.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        if key and key.replace("_", "").isalnum():
            os.environ.setdefault(key, value)


load_local_env()


def connect_db():
    DATABASE.parent.mkdir(parents=True, exist_ok=True)
    if os.name == "posix":
        os.chmod(DATABASE.parent, 0o700)
    connection = sqlite3.connect(DATABASE)
    if os.name == "posix" and DATABASE.exists():
        os.chmod(DATABASE, 0o600)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA journal_mode=WAL")
    connection.executescript(
        """
        CREATE TABLE IF NOT EXISTS tasks (
            id TEXT PRIMARY KEY,
            status TEXT NOT NULL,
            intent TEXT NOT NULL,
            configuration_json TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS task_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            task_id TEXT NOT NULL REFERENCES tasks(id),
            event_type TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS task_events_task_id_idx
            ON task_events(task_id, id);
        CREATE TABLE IF NOT EXISTS auth_states (
            state TEXT PRIMARY KEY,
            provider TEXT NOT NULL,
            verifier TEXT,
            created_at REAL NOT NULL
        );
        CREATE TABLE IF NOT EXISTS github_connections (
            workspace_id TEXT PRIMARY KEY,
            installation_id TEXT NOT NULL,
            account_login TEXT NOT NULL,
            account_type TEXT NOT NULL,
            repositories_json TEXT NOT NULL,
            connected_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS app_settings (
            setting_key TEXT PRIMARY KEY,
            setting_value TEXT NOT NULL
        );
        """
    )
    return connection


def get_setting(name, default=""):
    with closing(connect_db()) as connection, connection:
        row = connection.execute(
            "SELECT setting_value FROM app_settings WHERE setting_key = ?",
            (name,),
        ).fetchone()
    if row:
        return row["setting_value"]
    return os.environ.get(name, default)


def github_settings():
    return {
        "app_slug": get_setting("GITHUB_APP_SLUG"),
        "app_id": get_setting("GITHUB_APP_ID"),
        "private_key_path": get_setting("GITHUB_APP_PRIVATE_KEY_PATH"),
        "callback_url": os.environ.get(
            "GITHUB_APP_SETUP_URL", "http://localhost:8000/auth/github/callback"
        ),
    }


def github_app_private_key():
    key_path = get_setting("GITHUB_APP_PRIVATE_KEY_PATH").strip()
    if not key_path:
        raise RuntimeError("Set GITHUB_APP_PRIVATE_KEY_PATH to the GitHub App private key file.")
    path = Path(key_path).expanduser().resolve()
    if not path.is_file():
        raise RuntimeError("The configured GitHub App private key file was not found.")
    if os.name == "posix" and stat.S_IMODE(path.stat().st_mode) & 0o077:
        raise RuntimeError("The GitHub App private key file must not be accessible to group or other users (chmod 600).")
    return path.read_text(encoding="utf-8")


def github_app_ready():
    key_path = get_setting("GITHUB_APP_PRIVATE_KEY_PATH").strip()
    if not all((
        get_setting("GITHUB_APP_SLUG"),
        get_setting("GITHUB_APP_ID"),
        key_path,
        jwt is not None,
    )):
        return False
    path = Path(key_path).expanduser()
    if not path.is_file():
        return False
    return os.name != "posix" or not (stat.S_IMODE(path.stat().st_mode) & 0o077)


def github_app_jwt():
    app_id = get_setting("GITHUB_APP_ID").strip()
    if not app_id:
        raise RuntimeError("Set GITHUB_APP_ID for the GitHub App.")
    if jwt is None:
        raise RuntimeError("Install the PyJWT crypto dependency to enable GitHub App authentication.")
    now = int(time.time())
    return jwt.encode(
        {"iat": now - 60, "exp": now + 540, "iss": app_id},
        github_app_private_key(),
        algorithm="RS256",
    )


def github_api(path, token, method="GET", payload=None):
    body = json.dumps(payload).encode("utf-8") if payload is not None else None
    request = Request(
        f"https://api.github.com{path}",
        data=body,
        method=method,
        headers={
            "Accept": "application/vnd.github+json",
            "Authorization": f"Bearer {token}",
            "X-GitHub-Api-Version": "2022-11-28",
            "Content-Type": "application/json",
            "User-Agent": "AI-Native-SDLC-Local-Prototype",
        },
    )
    try:
        with urlopen(request, timeout=20) as response:
            return json.loads(response.read().decode("utf-8"))
    except HTTPError as error:
        # Do not pass request headers or credentials into logs or UI errors.
        raise RuntimeError(f"GitHub API rejected the request (HTTP {error.code}). Check App permissions and installation access.") from None
    except URLError:
        raise RuntimeError("Could not reach GitHub. Check network access and try again.") from None


def get_github_installation_token(installation_id):
    app_token = github_app_jwt()
    result = github_api(
        f"/app/installations/{quote(str(installation_id), safe='')}/access_tokens",
        app_token,
        method="POST",
        payload={},
    )
    token = result.get("token") if isinstance(result, dict) else None
    if not token:
        raise RuntimeError("GitHub did not return an installation access token.")
    return token


def refresh_github_connection():
    current = load_github_connection()
    if not current:
        raise RuntimeError("Connect the GitHub App before refreshing repository access.")
    installation_id = current["installation_id"]
    app_token = github_app_jwt()
    installation = github_api(f"/app/installations/{quote(str(installation_id), safe='')}", app_token)
    account = installation.get("account") or {}
    if account.get("login", "").lower() != current["account_login"].lower():
        raise RuntimeError("The saved GitHub installation account did not match the refreshed installation.")
    token = get_github_installation_token(installation_id)
    repositories = []
    for page in range(1, 6):
        result = github_api(f"/installation/repositories?per_page=100&page={page}", token)
        page_repositories = result.get("repositories", [])
        repositories.extend({
            "full_name": repo.get("full_name", ""),
            "default_branch": repo.get("default_branch", ""),
            "private": bool(repo.get("private")),
            "html_url": repo.get("html_url", ""),
        } for repo in page_repositories if repo.get("full_name"))
        if len(page_repositories) < 100:
            break
    connected_at = datetime.now(timezone.utc).isoformat(timespec="milliseconds")
    with closing(connect_db()) as connection, connection:
        connection.execute(
            "UPDATE github_connections SET repositories_json = ?, connected_at = ? WHERE workspace_id = 'local'",
            (json.dumps(repositories, sort_keys=True), connected_at),
        )
    return repositories


def load_github_connection():
    with closing(connect_db()) as connection, connection:
        row = connection.execute(
            "SELECT installation_id, account_login, account_type, repositories_json, connected_at "
            "FROM github_connections WHERE workspace_id = 'local'"
        ).fetchone()
    if not row:
        return None
    return {
        "installation_id": row["installation_id"],
        "account_login": row["account_login"],
        "account_type": row["account_type"],
        "repositories": json.loads(row["repositories_json"]),
        "connected_at": row["connected_at"],
    }


def serialize_task(row):
    return {
        "id": row["id"],
        "status": row["status"],
        "intent": row["intent"],
        "configuration": json.loads(row["configuration_json"]),
        "created_at": row["created_at"],
    }


def update_task(task_id, status, event_type, payload):
    created_at = datetime.now(timezone.utc).isoformat(timespec="milliseconds")
    with closing(connect_db()) as connection, connection:
        connection.execute("UPDATE tasks SET status = ? WHERE id = ?", (status, task_id))
        connection.execute(
            "INSERT INTO task_events (task_id, event_type, payload_json, created_at) VALUES (?, ?, ?, ?)",
            (task_id, event_type, json.dumps(payload, sort_keys=True), created_at),
        )


def prepare_plan_approval(task_id, intent):
    plan = {
        "title": intent[:120],
        "summary": intent,
        "steps": ["Inspect task-relevant files", "Apply the smallest scoped change", "Run configured checks"],
    }
    plan_json = json.dumps(plan, ensure_ascii=False, sort_keys=True)
    plan_hash = hashlib.sha256(plan_json.encode("utf-8")).hexdigest()
    artifact_dir = ROOT / "data" / "task-artifacts"
    artifact_dir.mkdir(parents=True, exist_ok=True)
    (artifact_dir / f"{task_id}.log").write_text(
        f"Plan awaiting approval (sha256:{plan_hash}):\n{json.dumps(plan, ensure_ascii=False, indent=2)}\n",
        encoding="utf-8",
    )
    update_task(task_id, "awaiting_approval", "task.plan_awaiting_approval", {"plan_sha256": plan_hash})


def run_local_task(task_id, intent):
    update_task(task_id, "running", "task.worker_started", {"executor": "local_worktree"})
    try:
        result = subprocess.run(
            [sys.executable, str(ROOT / "scripts" / "local-worker.py"), str(ROOT), intent],
            cwd=ROOT, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            timeout=600, check=False,
        )
        artifact_dir = ROOT / "data" / "task-artifacts"
        artifact_dir.mkdir(parents=True, exist_ok=True)
        artifact_path = artifact_dir / f"{task_id}.log"
        artifact_path.write_text(result.stdout, encoding="utf-8")
        checks_marker = "Check results JSON:\n"
        check_results = None
        if checks_marker in result.stdout:
            raw_checks = result.stdout.split(checks_marker, 1)[1].split("\nProposed tree: ", 1)[0]
            try:
                check_results = json.loads(raw_checks)
            except json.JSONDecodeError:
                check_results = None
        if check_results is not None:
            checks_path = artifact_dir / f"{task_id}.checks.json"
            checks_path.write_text(json.dumps(check_results, indent=2, sort_keys=True), encoding="utf-8")
            update_task(task_id, "running", "task.checks_completed", {
                "artifact": str(checks_path.relative_to(ROOT)),
                "commit_tree": check_results.get("commit_tree"),
                "checks": [{key: value for key, value in item.items() if key != "output"}
                           for item in check_results.get("checks", [])],
            })
        if result.returncode:
            update_task(task_id, "failed", "task.worker_failed", {
                "exit_code": result.returncode,
                "diagnostic": result.stdout[-4000:],
                "artifact": str(artifact_path.relative_to(ROOT)),
            })
            return
        diff_marker = "Generated diff:\n"
        diff_text = result.stdout.split(diff_marker, 1)[1].split("\nCheck results JSON:\n", 1)[0] if diff_marker in result.stdout else ""
        diff_path = artifact_dir / f"{task_id}.diff"
        diff_path.write_text(diff_text, encoding="utf-8")
        diff_hash = hashlib.sha256(diff_text.encode("utf-8")).hexdigest()
        update_task(task_id, "ready_for_review", "task.patch_ready", {
            "artifact": str(artifact_path.relative_to(ROOT)),
            "diff_artifact": str(diff_path.relative_to(ROOT)),
            "patch_sha256": diff_hash,
            "base_commit": result.stdout.split("Base commit: ", 1)[-1].splitlines()[0]
            if "Base commit: " in result.stdout else None,
            "proposed_tree": check_results.get("commit_tree") if check_results else None,
        })
    except subprocess.TimeoutExpired:
        update_task(task_id, "failed", "task.worker_timeout", {"limit_seconds": 600})
    except Exception as error:
        update_task(task_id, "failed", "task.worker_failed", {"diagnostic": str(error)[:1000]})


def create_pull_request(task_id):
    with closing(connect_db()) as connection:
        task = connection.execute(
            "SELECT intent, configuration_json FROM tasks WHERE id = ?", (task_id,)
        ).fetchone()
        events = connection.execute(
            "SELECT event_type, payload_json FROM task_events WHERE task_id = ? ORDER BY id",
            (task_id,),
        ).fetchall()
    if not task:
        raise RuntimeError("Task not found")
    event_map = {event["event_type"]: json.loads(event["payload_json"]) for event in events}
    if "task.patch_approved" not in event_map:
        raise RuntimeError("Approve the patch before requesting PR creation")
    configuration = json.loads(task["configuration_json"])
    repository = configuration.get("repository")
    if not repository:
        raise RuntimeError("Select a connected GitHub repository for this task")
    connection = load_github_connection()
    if not connection or repository not in {item["full_name"] for item in connection["repositories"]}:
        raise RuntimeError("The GitHub App does not have access to this repository; connect it first")

    artifact_dir = ROOT / "data" / "task-artifacts"
    diff_path = artifact_dir / f"{task_id}.diff"
    diff_bytes = diff_path.read_bytes() if diff_path.is_file() else b""
    digest = hashlib.sha256(diff_bytes).hexdigest()
    if digest != event_map["task.patch_approved"].get("patch_sha256"):
        raise RuntimeError("Approved patch changed; review and approve the current diff again")
    base_sha = event_map.get("task.patch_ready", {}).get("base_commit")
    if not base_sha:
        raise RuntimeError("Task evidence has no base commit")

    token = get_github_installation_token(connection["installation_id"])
    owner, repo_name = repository.split("/", 1)
    repo_info = github_api(f"/repos/{repository}", token)
    base_branch = repo_info.get("default_branch") or "main"
    branch = f"ai-native-sdlc/task-{task_id[:8]}"
    base_ref = github_api(f"/repos/{repository}/git/ref/heads/{quote(base_branch, safe='')}", token)
    if base_ref.get("object", {}).get("sha") != base_sha:
        raise RuntimeError("The repository base branch moved since this task started; rerun against the latest commit")

    existing = github_api(
        f"/repos/{repository}/pulls?state=all&head={quote(owner + ':' + branch, safe='')}&base={quote(base_branch, safe='')}",
        token,
    )
    if isinstance(existing, list) and existing:
        return {"number": existing[0]["number"], "url": existing[0]["html_url"], "branch": branch}

    temp_dir = tempfile.TemporaryDirectory(prefix="sdlc-pr-")
    worktree = Path(temp_dir.name) / "worktree"
    try:
        subprocess.run(["git", "worktree", "add", "--detach", str(worktree), base_sha], cwd=ROOT, check=True, capture_output=True, text=True)
        patch_file = Path(temp_dir.name) / "approved.diff"
        patch_file.write_bytes(diff_bytes)
        subprocess.run(["git", "apply", "--check", str(patch_file)], cwd=worktree, check=True, capture_output=True, text=True)
        subprocess.run(["git", "apply", str(patch_file)], cwd=worktree, check=True, capture_output=True, text=True)
        changes = subprocess.run(["git", "diff", "--name-status", "--no-renames"], cwd=worktree, check=True, capture_output=True, text=True).stdout
        tree_entries = []
        for line in changes.splitlines():
            change, path = line.split("\t", 1)
            if change == "D":
                tree_entries.append({"path": path, "mode": "100644", "type": "blob", "sha": None})
                continue
            file_content = (worktree / path).read_text(encoding="utf-8")
            blob = github_api(f"/repos/{repository}/git/blobs", token, method="POST", payload={"content": file_content, "encoding": "utf-8"})
            tree_entries.append({"path": path, "mode": "100644", "type": "blob", "sha": blob["sha"]})
        base_commit = github_api(f"/repos/{repository}/git/commits/{base_sha}", token)
        tree = github_api(f"/repos/{repository}/git/trees", token, method="POST", payload={"base_tree": base_commit["tree"]["sha"], "tree": tree_entries})
        commit = github_api(f"/repos/{repository}/git/commits", token, method="POST", payload={
            "message": f"AI Native SDLC task {task_id[:8]}", "tree": tree["sha"], "parents": [base_sha],
        })
        github_api(f"/repos/{repository}/git/refs", token, method="POST", payload={"ref": f"refs/heads/{branch}", "sha": commit["sha"]})
        pr = github_api(f"/repos/{repository}/pulls", token, method="POST", payload={
            "title": task["intent"][:120], "head": branch, "base": base_branch,
            "body": f"Created from local AI Native SDLC task `{task_id}`.\n\nBase commit: `{base_sha}`\nApproved diff SHA-256: `{digest}`\n\nReview checks and task evidence in the local task workspace.",
        })
        return {"number": pr["number"], "url": pr["html_url"], "branch": branch, "commit": commit["sha"]}
    finally:
        subprocess.run(["git", "worktree", "remove", "--force", str(worktree)], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        temp_dir.cleanup()


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, format_string, *args):
        # Authorization callbacks carry one-time codes and state in the query.
        # Keep those values out of the development server logs.
        if len(args) >= 3 and isinstance(args[2], str):
            request_parts = args[2].split()
            if len(request_parts) >= 2 and request_parts[1].startswith("/auth/"):
                request_parts[1] = urlsplit(request_parts[1]).path
                args = (*args[:2], " ".join(request_parts), *args[3:])
        super().log_message(format_string, *args)

    def send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def send_auth_result(self, title, message, status=200):
        body = ("<!doctype html><html lang='en'><meta charset='utf-8'>"
                "<meta name='viewport' content='width=device-width,initial-scale=1'>"
                f"<title>{title}</title><body style='font:16px system-ui;max-width:640px;margin:12vh auto;padding:24px;background:#0b0a18;color:#eee'>"
                f"<h1>{title}</h1><p>{message}</p><p><a style='color:#8b7cff' href='/'>Return to AI Native SDLC</a></p></body></html>").encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def begin_authorization(self, provider):
        state = secrets.token_urlsafe(32)
        verifier = None

        if provider == "github":
            slug = get_setting("GITHUB_APP_SLUG").strip()
            if not slug:
                self.send_json(409, {"error": "Set GITHUB_APP_SLUG to the registered GitHub App slug before connecting."})
                return
            try:
                github_app_jwt()
            except Exception as error:
                self.send_json(409, {"error": str(error) or "Complete GitHub App configuration before connecting."})
                return
            authorization_url = (
                f"https://github.com/apps/{quote(slug, safe='')}/installations/new?"
                + urlencode({"state": state})
            )
        else:
            client_id = os.environ.get("AZURE_ENTRA_CLIENT_ID", "").strip()
            tenant_id = os.environ.get("AZURE_ENTRA_TENANT_ID", "organizations").strip()
            app_base = os.environ.get("APP_BASE_URL", "http://localhost:8000").rstrip("/")
            redirect_uri = os.environ.get(
                "AZURE_ENTRA_REDIRECT_URI", f"{app_base}/auth/azure-devops/callback"
            ).strip()
            if not client_id:
                self.send_json(409, {"error": "Set AZURE_ENTRA_CLIENT_ID and register the local callback URL in Microsoft Entra before connecting."})
                return
            verifier = secrets.token_urlsafe(48)
            challenge = base64.urlsafe_b64encode(
                hashlib.sha256(verifier.encode("ascii")).digest()
            ).decode("ascii").rstrip("=")
            query = urlencode({
                "client_id": client_id,
                "response_type": "code",
                "redirect_uri": redirect_uri,
                "response_mode": "query",
                "scope": "openid profile offline_access 499b84ac-1321-427f-aa17-267ca6975798/.default",
                "state": state,
                "code_challenge": challenge,
                "code_challenge_method": "S256",
                "prompt": "select_account",
            })
            authorization_url = f"https://login.microsoftonline.com/{tenant_id}/oauth2/v2.0/authorize?{query}"

        with closing(connect_db()) as connection, connection:
            connection.execute(
                "INSERT INTO auth_states (state, provider, verifier, created_at) VALUES (?, ?, ?, ?)",
                (state, provider, verifier, time.time()),
            )
        self.send_json(200, {
            "authorization_url": authorization_url,
            "message": "Redirecting to provider authorization. Repository access is not active until callback/token handling is completed.",
        })

    def consume_auth_state(self, state, provider):
        if not state:
            return False
        with closing(connect_db()) as connection, connection:
            row = connection.execute(
                "SELECT created_at FROM auth_states WHERE state = ? AND provider = ?",
                (state, provider),
            ).fetchone()
            connection.execute("DELETE FROM auth_states WHERE state = ?", (state,))
        return bool(row and time.time() - row["created_at"] <= 600)

    def do_GET(self):
        parsed = urlsplit(self.path)
        path = parsed.path
        query = parse_qs(parsed.query)

        if path == "/api/health":
            self.send_json(200, {"status": "ok", "service": "local-task-intake"})
            return

        if path == "/api/integrations":
            github_connection = load_github_connection()
            github_ready = github_app_ready()
            self.send_json(200, {
                "source_control": {
                    "github": {
                        "authorization_ready": github_ready,
                        "configured": github_ready,
                        "connected": bool(github_connection),
                        "auth_method": "GitHub App installation",
                        "connection": github_connection,
                        "configuration": github_settings(),
                    },
                    "azure_devops": {
                        "authorization_ready": bool(os.environ.get("AZURE_ENTRA_CLIENT_ID")),
                        "configured": all(os.environ.get(key) for key in (
                            "AZURE_ENTRA_TENANT_ID", "AZURE_ENTRA_CLIENT_ID",
                            "AZURE_ENTRA_CLIENT_SECRET", "AZURE_ENTRA_REDIRECT_URI"
                        )),
                        "connected": False,
                        "auth_method": "Microsoft Entra ID",
                    },
                },
                "model": {
                    "provider": "OpenRouter",
                    "model": "openrouter/free",
                    "configured": bool(os.environ.get("OPENROUTER_API_KEY")),
                },
                "authorization_redirects_available": True,
                "github_installation_access": "active" if github_connection else "not_connected",
                "azure_devops_token_exchange_implemented": False,
            })
            return

        if path == "/api/integrations/github/authorize":
            self.begin_authorization("github")
            return
        if path == "/api/integrations/azure_devops/authorize":
            self.begin_authorization("azure_devops")
            return

        if path == "/auth/github/callback":
            if not self.consume_auth_state(query.get("state", [""])[0], "github"):
                self.send_auth_result("GitHub authorization not verified", "The state value is missing, expired, or invalid. No account was connected.", 400)
                return
            installation_id = query.get("installation_id", [""])[0]
            if not installation_id.isdigit() or len(installation_id) > 20:
                self.send_auth_result("GitHub App installation not completed", "GitHub returned without an installation ID. No account was connected.", 400)
                return
            try:
                app_token = github_app_jwt()
                installation = github_api(f"/app/installations/{installation_id}", app_token)
                installation_token = get_github_installation_token(installation_id)
                repositories = []
                for page in range(1, 6):
                    result = github_api(
                        f"/installation/repositories?per_page=100&page={page}",
                        installation_token,
                    )
                    page_repositories = result.get("repositories", [])
                    repositories.extend({
                        "full_name": repo.get("full_name", ""),
                        "default_branch": repo.get("default_branch", ""),
                        "private": bool(repo.get("private")),
                        "html_url": repo.get("html_url", ""),
                    } for repo in page_repositories if repo.get("full_name"))
                    if len(page_repositories) < 100:
                        break

                account = installation.get("account") or {}
                account_login = account.get("login")
                if not account_login:
                    raise RuntimeError("GitHub returned no account for this installation.")
                connected_at = datetime.now(timezone.utc).isoformat(timespec="milliseconds")
                with closing(connect_db()) as connection, connection:
                    connection.execute(
                        "INSERT INTO github_connections "
                        "(workspace_id, installation_id, account_login, account_type, repositories_json, connected_at) "
                        "VALUES ('local', ?, ?, ?, ?, ?) "
                        "ON CONFLICT(workspace_id) DO UPDATE SET "
                        "installation_id=excluded.installation_id, account_login=excluded.account_login, "
                        "account_type=excluded.account_type, repositories_json=excluded.repositories_json, "
                        "connected_at=excluded.connected_at",
                        (installation_id, account_login, account.get("type", "Unknown"),
                         json.dumps(repositories, sort_keys=True), connected_at),
                    )
                self.send_auth_result(
                    "GitHub connected",
                    f"Connected the GitHub App installation for {account_login}. {len(repositories)} accessible repositories are ready in this local workspace. Return to the task workspace to select one.",
                )
            except RuntimeError as error:
                self.send_auth_result(
                    "GitHub connection could not be completed",
                    str(error) or "Check the GitHub App settings and try again.",
                    502,
                )
            except Exception as error:
                print(f"GitHub installation callback failed: {type(error).__name__}")
                self.send_auth_result(
                    "GitHub connection could not be completed",
                    "An unexpected error occurred while verifying the installation. Check the local server and GitHub App configuration.",
                    502,
                )
            return

        if path == "/auth/azure-devops/callback":
            if not self.consume_auth_state(query.get("state", [""])[0], "azure_devops"):
                self.send_auth_result("Microsoft authorization not verified", "The state value is missing, expired, or invalid. No account was connected.", 400)
                return
            if query.get("error"):
                self.send_auth_result("Azure DevOps authorization cancelled", "The identity provider did not grant authorization. No account was connected.", 400)
                return
            if not query.get("code"):
                self.send_auth_result("Azure DevOps authorization incomplete", "No authorization code was returned. No account was connected.", 400)
                return
            self.send_auth_result("Microsoft authorization returned", "Sign-in completed. Delegated token exchange and secure token storage are not implemented, so Azure DevOps is not connected yet.")
            return

        if path == "/api/tasks":
            with closing(connect_db()) as connection, connection:
                rows = connection.execute(
                    "SELECT id, status, intent, configuration_json, created_at "
                    "FROM tasks ORDER BY created_at DESC LIMIT 100"
                ).fetchall()
            self.send_json(200, {"tasks": [serialize_task(row) for row in rows]})
            return

        if path.startswith("/api/tasks/"):
            task_path = path.removeprefix("/api/tasks/")
            task_id, separator, resource = task_path.partition("/")
            with closing(connect_db()) as connection:
                task = connection.execute(
                    "SELECT id, status, intent, configuration_json, created_at FROM tasks WHERE id = ?",
                    (task_id,),
                ).fetchone()
                events = connection.execute(
                    "SELECT event_type, payload_json, created_at FROM task_events WHERE task_id = ? ORDER BY id",
                    (task_id,),
                ).fetchall()
            if not task:
                self.send_json(404, {"error": "Task not found"})
                return
            if separator:
                if resource not in {"artifact", "diff", "checks"}:
                    self.send_json(404, {"error": "Task resource not found"})
                    return
                extension = {"artifact": "log", "diff": "diff", "checks": "checks.json"}[resource]
                artifact_path = ROOT / "data" / "task-artifacts" / f"{task_id}.{extension}"
                if not artifact_path.is_file():
                    self.send_json(404, {"error": "Task artifact not ready"})
                    return
                artifact = artifact_path.read_text(encoding="utf-8")
                self.send_json(200, {"artifact": artifact})
                return
            self.send_json(200, {
                "task": serialize_task(task),
                "events": [{"type": event["event_type"], "payload": json.loads(event["payload_json"]), "created_at": event["created_at"]} for event in events],
            })
            return

        if path.startswith("/api/"):
            self.send_json(404, {"error": "API endpoint not found"})
            return

        super().do_GET()

    def do_PUT(self):
        if self.path != "/api/settings/github":
            self.send_json(404, {"error": "Settings endpoint not found"})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.send_json(400, {"error": "Invalid Content-Length"})
            return
        if length <= 0 or length > MAX_BODY_BYTES:
            self.send_json(413 if length > MAX_BODY_BYTES else 400,
                           {"error": "Request body is empty or too large"})
            return
        try:
            body = json.loads(self.rfile.read(length))
        except (json.JSONDecodeError, UnicodeDecodeError):
            self.send_json(400, {"error": "Request body must be valid JSON"})
            return
        if not isinstance(body, dict):
            self.send_json(400, {"error": "Request body must be a JSON object"})
            return

        slug = body.get("app_slug", "").strip() if isinstance(body.get("app_slug", ""), str) else ""
        app_id = body.get("app_id", "").strip() if isinstance(body.get("app_id", ""), str) else ""
        key_path = body.get("private_key_path", "").strip() if isinstance(body.get("private_key_path", ""), str) else ""
        if not re.fullmatch(r"[A-Za-z0-9-]{1,100}", slug):
            self.send_json(422, {"error": "Enter the GitHub App URL slug using letters, numbers, or hyphens."})
            return
        if not re.fullmatch(r"[0-9]{1,20}", app_id):
            self.send_json(422, {"error": "Enter the numeric GitHub App ID."})
            return
        if not key_path:
            self.send_json(422, {"error": "Enter the local path to the GitHub App private key PEM file."})
            return

        resolved_key_path = Path(key_path).expanduser().resolve()
        if not resolved_key_path.is_file():
            self.send_json(422, {"error": "The private-key file was not found on the machine running this server."})
            return
        if os.name == "posix" and stat.S_IMODE(resolved_key_path.stat().st_mode) & 0o077:
            self.send_json(422, {"error": "Restrict the private-key file to your user first (chmod 600)."})
            return

        settings = {
            "GITHUB_APP_SLUG": slug,
            "GITHUB_APP_ID": app_id,
            "GITHUB_APP_PRIVATE_KEY_PATH": str(resolved_key_path),
        }
        with closing(connect_db()) as connection, connection:
            connection.executemany(
                "INSERT INTO app_settings (setting_key, setting_value) VALUES (?, ?) "
                "ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value",
                settings.items(),
            )
        self.send_json(200, {
            "settings": github_settings(),
            "authorization_ready": github_app_ready(),
            "message": "GitHub App settings saved locally. The private-key contents were not uploaded or stored.",
        })

    def do_POST(self):
        parsed_path = urlsplit(self.path).path
        if parsed_path == "/api/integrations/github/refresh":
            try:
                repositories = refresh_github_connection()
            except Exception as error:
                self.send_json(502, {"error": str(error)[:300]})
                return
            self.send_json(200, {
                "repositories": repositories,
                "message": f"GitHub access refreshed. {len(repositories)} repositories available.",
            })
            return
        if parsed_path.startswith("/api/tasks/"):
            parts = parsed_path.strip("/").split("/")
            if len(parts) == 4 and parts[0:2] == ["api", "tasks"] and parts[3] in {"approve-plan", "approve-patch", "create-pr"}:
                self.handle_task_approval(parts[2], parts[3])
                return
        if parsed_path != "/api/tasks":
            self.send_json(404, {"error": "API endpoint not found"})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.send_json(400, {"error": "Invalid Content-Length"})
            return
        if length <= 0 or length > MAX_BODY_BYTES:
            self.send_json(413 if length > MAX_BODY_BYTES else 400,
                           {"error": "Request body is empty or too large"})
            return

        try:
            body = json.loads(self.rfile.read(length))
        except (json.JSONDecodeError, UnicodeDecodeError):
            self.send_json(400, {"error": "Request body must be valid JSON"})
            return
        if not isinstance(body, dict):
            self.send_json(400, {"error": "Request body must be a JSON object"})
            return

        require_plan_approval = body.get("require_plan_approval", False)
        if not isinstance(require_plan_approval, bool):
            self.send_json(422, {"error": "require_plan_approval must be true or false"})
            return

        intent = body.get("intent")
        if not isinstance(intent, str) or not intent.strip():
            self.send_json(422, {"error": "Describe the task before submitting it"})
            return
        intent = intent.strip()
        if len(intent) > 20_000:
            self.send_json(422, {"error": "Task description must be 20,000 characters or fewer"})
            return

        configuration = body.get("configuration", {})
        if not isinstance(configuration, dict):
            self.send_json(422, {"error": "Task configuration must be an object"})
            return
        configuration["require_plan_approval"] = require_plan_approval

        repository = body.get("repository", "")
        if repository and not isinstance(repository, str):
            self.send_json(422, {"error": "Repository must be a repository name"})
            return
        if repository:
            github_connection = load_github_connection()
            if not github_connection:
                self.send_json(403, {"error": "Connect GitHub before assigning a repository to this task"})
                return
            allowed = {repo["full_name"] for repo in github_connection["repositories"]}
            if repository not in allowed:
                self.send_json(403, {"error": "This repository is not available to the connected GitHub App installation"})
                return
            configuration["repository"] = repository

        task_id = str(uuid.uuid4())
        created_at = datetime.now(timezone.utc).isoformat(timespec="milliseconds")
        configuration_json = json.dumps(configuration, ensure_ascii=False, sort_keys=True)
        event_payload = json.dumps(
            {"status": "queued", "source": "local_dashboard"}, sort_keys=True
        )

        with closing(connect_db()) as connection, connection:
            connection.execute(
                "INSERT INTO tasks (id, status, intent, configuration_json, created_at) "
                "VALUES (?, 'queued', ?, ?, ?)",
                (task_id, intent, configuration_json, created_at),
            )
            connection.execute(
                "INSERT INTO task_events (task_id, event_type, payload_json, created_at) "
                "VALUES (?, 'task.created', ?, ?)",
                (task_id, event_payload, created_at),
            )

        initial_status = "awaiting_approval" if require_plan_approval else "queued"
        if require_plan_approval:
            with closing(connect_db()) as connection, connection:
                connection.execute("UPDATE tasks SET status = ? WHERE id = ?", (initial_status, task_id))
            prepare_plan_approval(task_id, intent)

        self.send_json(201, {
            "task": {
                "id": task_id,
                "status": initial_status,
                "intent": intent,
                "configuration": configuration,
                "created_at": created_at,
            },
            "message": "Plan is awaiting your approval." if require_plan_approval else "Saved locally. The local worker has started.",
        })
        if not require_plan_approval:
            threading.Thread(target=run_local_task, args=(task_id, intent), daemon=True).start()

    def handle_task_approval(self, task_id, action):
        with closing(connect_db()) as connection, connection:
            task = connection.execute("SELECT intent FROM tasks WHERE id = ?", (task_id,)).fetchone()
            events = connection.execute(
                "SELECT event_type, payload_json FROM task_events WHERE task_id = ? ORDER BY id",
                (task_id,),
            ).fetchall()
        if not task:
            self.send_json(404, {"error": "Task not found"})
            return
        event_types = [event["event_type"] for event in events]
        event_map = {event["event_type"]: json.loads(event["payload_json"]) for event in events}
        if action == "create-pr":
            if "task.patch_approved" not in event_types:
                self.send_json(409, {"error": "Approve the current patch before creating a PR"})
                return
            if "task.pr_created" in event_types:
                previous = next(event for event in reversed(events) if event["event_type"] == "task.pr_created")
                self.send_json(200, json.loads(previous["payload_json"]))
                return
            try:
                pull_request = create_pull_request(task_id)
            except RuntimeError as error:
                self.send_json(409, {"error": str(error)})
                return
            except Exception as error:
                self.send_json(502, {"error": f"GitHub PR creation failed: {str(error)[:400]}"})
                return
            payload = {"action": "pr_creation", "patch_sha256": event_map["task.patch_approved"]["patch_sha256"], **pull_request}
            payload["message"] = f"Pull request #{payload['number']} created. Review it in GitHub; merging remains manual."
            update_task(task_id, "ready_for_review", "task.pr_created", payload)
            self.send_json(201, payload)
            return
        if action == "approve-plan":
            plan_event = next((event for event in reversed(events) if event["event_type"] == "task.plan_awaiting_approval"), None)
            if not plan_event:
                self.send_json(409, {"error": "This task has no plan awaiting approval"})
                return
            payload = json.loads(plan_event["payload_json"])
            plan_hash = payload["plan_sha256"]
            if "task.plan_approved" in event_types:
                self.send_json(409, {"error": "Plan was already approved"})
                return
            update_task(task_id, "queued", "task.plan_approved", {"plan_sha256": plan_hash, "actor": "local_demo_user"})
            self.send_json(202, {"status": "queued", "plan_sha256": plan_hash, "message": "Plan approval recorded; local worker started."})
            threading.Thread(target=run_local_task, args=(task_id, task["intent"]), daemon=True).start()
            return

        if "task.patch_ready" not in event_types:
            self.send_json(409, {"error": "Patch is not ready for approval"})
            return
        if "task.patch_approved" in event_types:
            self.send_json(409, {"error": "Patch was already approved"})
            return
        diff_path = ROOT / "data" / "task-artifacts" / f"{task_id}.diff"
        if not diff_path.is_file():
            self.send_json(409, {"error": "Generated diff is unavailable"})
            return
        patch_hash = hashlib.sha256(diff_path.read_bytes()).hexdigest()
        update_task(task_id, "ready_for_review", "task.patch_approved", {"patch_sha256": patch_hash, "actor": "local_demo_user", "action": "pr_creation"})
        self.send_json(200, {"status": "ready_for_review", "patch_sha256": patch_hash, "message": "Patch approval recorded against this exact diff. Create a PR when GitHub repository access is configured."})


if __name__ == "__main__":
    address = ("127.0.0.1", 8000)
    server = ThreadingHTTPServer(address, Handler)
    print(f"AI Native SDLC local server: http://{address[0]}:{address[1]}")
    print("Task requests are stored in data/tasks.sqlite3. Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping local server.")
    finally:
        server.server_close()
