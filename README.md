# AI Native SDLC prototype

## Run locally

Node.js and npm are used for JavaScript checks and as a convenient command to start the existing Python server. No npm packages are required.

```sh
python3 -m pip install -r requirements.txt
npm start
```

Run the browser JavaScript syntax checks with `npm run check:js` and the Python syntax checks with `npm run check:python`.

The local worker reads the version 1 `.sdlc-checks.json` file and runs its listed npm script names in the proposed worktree. Each result is recorded with the proposed Git tree hash, status, exit code, and output. A failed or timed-out check prevents patch review approval. Keep this file limited to script names defined in `package.json`; task workers do not accept arbitrary shell commands from task input.

### Deterministic model routing prototype

The local router classifies a JSON plan with fixed rules and emits a route decision without making a model call:

```sh
npm run route:model -- plan.json [router-config.json]
```

The router prefers `z-ai/glm-5.3:free` and has `google/gemma-4-31b-it:free`, `openrouter/free`, and `recursive/flint-v1.1:free` as free fallbacks. Paid routes are excluded unless `allowPaid` is explicitly `true` in the config. The config supplies route IDs, a declared `standard` or `strong` capability tier, and a relative cost used for deterministic sorting. This first ruleset is a prototype heuristic, not a measured model-accuracy benchmark; routes must be reviewed and approved by an administrator.

### Local worker prototype

Set `OPENROUTER_API_KEY` in the server environment (never in chat or a committed file), then run:

```sh
npm run worker:local -- . "Describe one bounded code change"
```

The worker refuses a dirty source tree, pins its starting commit, creates a temporary Git worktree, and builds a small deterministic plan from the task. The local router prefers `z-ai/glm-5.3:free`, with `google/gemma-4-31b-it:free`, `openrouter/free`, and `recursive/flint-v1.1:free` as bounded free fallbacks. The worker sends a bounded set of task-relevant files. The model returns structured exact-text replacements instead of a unified diff; the worker validates each target and match, then generates the Git diff locally. It runs the current JavaScript and Python syntax checks and prints the proposed diff. The app task endpoint persists lifecycle events and evidence. After explicit patch approval, it can create a branch and PR through the GitHub App when that app has repository write and pull-request permissions. It never merges a PR or runs model-provided shell commands. It is a local prototype and does not provide OS-level sandboxing; only use it with a repository and checks you trust.

The local server loads simple `KEY=VALUE` entries from `.env` at startup, without overriding variables already set in the process environment. Add `OPENROUTER_API_KEY=...` to `.env` and restart the server to enable model calls. `.env` is Git-ignored and its permissions are restricted to the current user on POSIX systems.

Open <http://localhost:8000>. Local task requests are stored in `data/tasks.sqlite3`.

## Provider authorization redirects

Open **Source control & model providers → Set up GitHub App** in the task workspace to enter the GitHub App slug, App ID, and path to the local private-key file. The app registration itself is created in GitHub; the setup section includes the callback URL to enter there. These non-secret settings are stored in the local SQLite database. The private-key file contents are not uploaded or stored by the app.

Alternatively, provide `GITHUB_APP_SLUG`, `GITHUB_APP_ID`, and `GITHUB_APP_PRIVATE_KEY_PATH` in the server environment. Environment values are used when no value has been saved through the UI.

### GitHub

- Register a GitHub App and set `GITHUB_APP_SLUG` to its URL slug, `GITHUB_APP_ID` to its numeric App ID, and `GITHUB_APP_PRIVATE_KEY_PATH` to the downloaded private key file.
- For PR creation, grant repository permissions **Contents: Read and write** and **Pull requests: Read and write**, then install/update the App for the target repository. The current App installation has `Contents: read` only, which is insufficient to push a branch or create a PR.
- Set the App's **Setup URL** to `http://localhost:8000/auth/github/callback` so GitHub can return the installation selection and state.
- Configure only the repository permissions and webhook events the product needs.
- Restrict the private key file to the current user (`chmod 600 /path/to/private-key.pem`).

The server validates the returned, short-lived state, exchanges the installation for a short-lived API token, verifies the installation, and lists its accessible repositories. If the App's permissions or installed repository access change later, open **Source control & model providers → Set up GitHub App** and click **Reconnect** to refresh the installation's repository list without repeating setup. The short-lived token is held in memory only; the local database stores the installation ID and repository metadata. The current prototype supports one local workspace/installation.

### Azure DevOps

- Register an application in Microsoft Entra ID and configure the Azure DevOps API permissions needed by the product.
- Set `AZURE_ENTRA_CLIENT_ID` and `AZURE_ENTRA_TENANT_ID` (use `organizations` for a multitenant organization sign-in).
- Register `http://localhost:8000/auth/azure-devops/callback` as a redirect URI and set `AZURE_ENTRA_REDIRECT_URI` to that exact value.

The prototype redirects through Microsoft Entra ID using authorization code flow and PKCE, and validates the returned, short-lived state. It does not yet exchange the authorization code for tokens, so Azure DevOps is not connected.

### OpenRouter

The local worker uses free routes only. Set `OPENROUTER_API_KEY` in `.env` to enable model requests. Free model access is rate limited and depends on provider availability; there is no paid fallback.

## Current implementation boundary

Task intake and GitHub installation metadata are persisted locally. The local worker can route requests through OpenRouter, create a reviewable patch in a worktree, and run configured checks. GitHub App authorization can connect one installation and list its accessible repositories when the App settings, private key, and repository permissions are configured. Azure DevOps token exchange and product user/workspace authentication are not implemented. Dashboard agent and runtime metrics remain demo data.

### Approval behavior

Plan approval can be required per task. When enabled, the app records a plan hash and pauses before starting the worker; approval resumes execution. After a diff is ready, approval records the exact diff SHA-256. PR creation then uses the GitHub App and is gated on the current repository connection and unchanged base branch. Approval identity is currently a local demo actor; application authentication is not implemented.
