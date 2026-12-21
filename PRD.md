# Product Requirements Document: AI Native SDLC Control Plane

**Status:** Draft for review  
**Date:** December 14, 2026  
**Product stage:** Local end-to-end prototype; not ready for a limited pilot
**Working product name:** AI Native SDLC

## 1. Summary

AI Native SDLC is a control plane for software teams that want AI agents to perform bounded engineering work inside an existing software delivery process. A user submits a task against a repository. The product turns it into a reviewable plan, runs approved agents and tools in an isolated environment, evaluates the resulting changes against tests and policy, and presents evidence for a human to approve or reject.

The current project combines a local task workflow with a legacy browser dashboard. Task intake, worker execution in a temporary Git worktree, fixed syntax checks, patch approval, and GitHub App PR creation are implemented locally. The legacy agent activity, metrics, DAG runs, policy checks, approval identities, and infrastructure controls remain demonstrations backed by local stubs or generated values. This prototype is not production-ready: it lacks product authentication, enforced OS-level worker isolation, cancellation, and several other limited-pilot controls. Operational claims must be backed by system evidence or clearly labeled simulated or unavailable.

The first product should prove one end-to-end workflow: **a developer submits a bounded code change, an agent proposes a patch in an isolated workspace, real checks run, and a reviewer can inspect and approve the resulting pull request.** It should not initially attempt autonomous production deployment or a general multi-agent platform.

## 2. Problem and opportunity

Teams are experimenting with coding agents, but struggle to trust and govern them in day-to-day software delivery. It is difficult to know what an agent actually did, which code and tools it accessed, whether checks ran against the final patch, and who authorized consequential actions. A dashboard of agent statuses and quality percentages does not solve this unless those claims are backed by source events and evidence.

This product should make agent-assisted engineering useful and auditable by combining bounded task execution, repository-native review, policy enforcement, and a clear activity record.

## 3. Goals

1. Let an authorized developer request and track a code change against a connected repository.
2. Run agent work in an isolated, resource-limited environment with explicit permissions.
3. Show the plan, tool activity, patch, check results, policy decisions, and approvals with links to their source evidence.
4. Require human review before merging; require explicit configuration and approval for any later deployment capability.
5. Provide honest system state: distinguish live, stale, simulated, and unavailable data.
6. Make failure, cancellation, retries, and audit review first-class workflows.

## 4. Non-goals for the first release

- Autonomous merge or production deployment.
- Claims of SOC 2, HIPAA, GDPR, zero-touch delivery, Nash equilibrium, or similar outcomes without independently verifiable implementation and evidence.
- Running arbitrary agents with unrestricted access to developer machines, credentials, production networks, or cloud accounts.
- Supporting every source control host, CI provider, model provider, language, and deployment platform at launch.
- Replacing a team's issue tracker, source control, CI system, secrets manager, or policy engine.
- Presenting simulated or synthetic data as live operational telemetry.

## 5. Users and roles

| Role | Need | Product permissions (initial proposal) |
|---|---|---|
| Developer / task requester | Delegate a bounded change and inspect the patch and checks | Create tasks, cancel own tasks, view task evidence, open a PR |
| Reviewer / tech lead | Decide whether the proposed change is correct and safe | Review evidence, request changes, approve PR creation or promotion |
| Workspace administrator | Connect repositories and configure execution boundaries | Manage integrations, allowed models/tools, resource limits, policies, retention |
| Security / compliance reviewer | Verify access, policy decisions, and audit history | Read audit events, inspect policy configuration and evidence; no implicit execution access |

Role assignments and least-privilege permissions must be enforced server-side, not only hidden in the interface.

## 6. MVP user journey

1. An administrator connects one GitHub organization/repository using a narrowly scoped app installation and configures the default branch, allowed checks, task limits, and model provider.
2. A developer creates a task by selecting a repository and branch, describing the desired change, and optionally linking an issue. The UI explains that submission starts an agent run and shows the configured permission boundary.
3. The service validates access and policy, creates a task record, and starts an isolated workspace from a specific commit SHA.
4. The agent produces a plan. The developer can inspect it and either allow execution under preconfigured limits or cancel. Whether plan approval is required is configurable per workspace; elevated actions always require approval.
5. The agent edits files in its workspace. The product records tool invocations, timestamps, outcomes, and relevant artifacts. Network access, secrets, and writable paths are restricted by policy.
6. The system runs the repository's configured checks against the exact proposed commit. It stores machine-readable results and logs; a missing or skipped check is never shown as passing.
7. The service evaluates policy and generates a patch summary. If the run passes configured gates, the developer can request pull request creation. PR creation uses the connected installation and links back to the task and evidence.
8. A human reviews the PR in the source control provider and decides whether to merge. The application records PR state through provider events or API reads. The first release does not merge automatically.
9. The task page retains status, inputs, commit references, outputs, tool events, checks, policy decisions, approvals, and errors according to the configured retention policy.

### 6.1 Greenfield bootstrap journey

Greenfield work starts without an existing application repository or established CI checks. It uses the same execution, policy, evidence, and human review controls as work on an existing repository, with explicit setup steps before normal task execution begins.

1. A user creates a project brief with the product goal, intended users, preferred or prohibited technologies, deployment target, and known constraints. The product identifies unanswered decisions rather than presenting guesses as settled requirements.
2. The agent proposes a bootstrap plan: architecture outline, repository structure, initial vertical slice, baseline development commands, and checks. The user reviews and approves the plan before implementation.
3. The user selects an organization and repository name. The product either initializes an existing empty repository or requests approval to create one through the GitHub App, according to configured permissions.
4. The system creates a task branch pinned to the repository's initial commit and runs the bootstrap agent in an isolated workspace. Repository creation and branch writes are logged as distinct actions.
5. The agent creates the first reviewable slice and project setup files, including reproducible local setup instructions and baseline checks appropriate to the selected stack.
6. The worker runs those checks in the isolated environment against the exact proposed commit. Checks that cannot yet run are reported as `not configured` or `blocked`, with a reason; they are never reported as passing.
7. The user reviews the plan, files, diff, check output, dependency choices, and policy results. With approval, the system opens a PR. A human merges it through the normal source control protections.
8. After merge, the project is marked `bootstrapped` only when the configured baseline checks have run successfully and the repository contains the approved setup documentation. The user can then create ordinary development tasks against the new project.

For an MVP that does not have repository-creation permissions, step 3 can require the user to connect an empty repository created outside the product. The rest of the workflow remains the same.

## 7. Functional requirements

### 7.1 Task intake and lifecycle

- Create a task with repository, base branch/commit, description, requester, and optional issue URL.
- Validate repository access and reject unsupported repositories or policies before execution.
- Provide lifecycle states with defined transitions: `queued`, `planning`, `awaiting_approval`, `running`, `checking`, `ready_for_review`, `blocked`, `failed`, `cancelled`, `completed`.
- Show who or what caused each transition and when. State changes must come from persisted backend events, not client timers.
- Support cancellation, bounded retry, and idempotent handling of duplicate provider webhooks.
- Make failures actionable: show the failing stage, sanitized diagnostic details, and retry or remediation options.

### 7.2 Agent execution

- Execute work in a disposable isolated workspace pinned to a repository commit SHA.
- Enforce configurable CPU, memory, wall-clock, output, and retry limits.
- Restrict filesystem writes to the task workspace. Restrict outbound network access by default, with administrator-configured exceptions.
- Provide agents only task-scoped credentials and tools; never expose long-lived user tokens or production secrets to a model prompt or general shell.
- Record agent/model identity, model version where available, prompt/template version, tool name, invocation time, exit status, and artifact references. Protect sensitive prompt and output content under the workspace retention policy.
- Support streaming progress from backend events, while preserving a final durable event record if a browser disconnects.
- Allow users to inspect the agent plan, changed files, diff, and concise task summary.
- Use OpenRouter as the initial model gateway, with `openrouter/free` as the default route to avoid paid-model usage by default. A workspace administrator must explicitly enable a paid model route; the system must never fall back silently to a paid model.
- Treat the OpenRouter API key as a server-side secret supplied by the workspace owner. Never request it in chat, return it to the browser, persist it in task records, or include it in logs.
- Enforce application-side request/token limits and per-task budgets even when using a free route. Explain that free model availability and rate limits are controlled by OpenRouter and its upstream providers.

### 7.3 Checks and evidence

- Run checks from an administrator-configured, version-controlled workflow or repository configuration in the isolated workspace.
- Bind every check result to the exact commit SHA and check configuration version.
- Display `passed`, `failed`, `skipped`, `timed out`, and `not configured` distinctly. Never infer a pass from a progress animation or a missing result.
- Store logs and reports with access controls and integrity metadata; provide links and timestamps in the task record.
- Permit reruns with a new run identifier while retaining prior results.

### 7.4 Policy and approvals

- Provide initial policy gates for repository allowlist, branch/base restrictions, changed-file/path restrictions, task and resource limits, required checks, and pull request creation.
- Return an explainable allow/deny result including policy identifier/version, evaluated inputs, decision time, and remediation where possible.
- Require a human approval for pull request creation in the MVP unless the workspace explicitly enables it. Merging remains in the source control provider and under its normal protections.
- Require a fresh approval for actions outside the run's original scope, such as expanded network access or elevated credentials.
- Log approver identity, action, scope, timestamp, and the artifact/version approved. Approval must not silently carry over to a changed patch.

### 7.5 Repository integration

- Support GitHub first (subject to customer validation): ask the user to install/authorize a GitHub App, then read repository metadata and contents needed for the task, create a task branch, push the proposed commit, open a draft or normal PR, and consume relevant webhook events.
- Request the minimum GitHub App permissions necessary; document permissions at installation and provide disconnect/revocation handling. PR creation requires repository contents read/write and pull requests read/write.
- For Azure DevOps, ask the user to sign in and consent through Microsoft Entra ID, then request only the delegated Azure DevOps permissions needed for configured organizations and projects. Do not build on the retired Azure DevOps OAuth registration flow.
- Keep provider status distinct: `not configured`, `authorization required`, `connected`, `revoked`, and `error`. Merely opening a provider login page must never imply that the product is connected.
- Detect stale base branches and report whether checks need to be rerun after a rebase or update.
- Do not merge PRs in the MVP. Do not store broad personal access tokens.

### 7.6 Observability and dashboard

- Replace prototype headline numbers with values derived from recorded task and integration events, with a defined formula, timeframe, denominator, and data freshness indicator.
- Display per-integration connection state and last successful sync; show `simulated` only in an explicit demo mode.
- Show task activity from a server event stream or polling API. A UI animation may indicate loading but cannot imply work that has not occurred.
- Keep operational health metrics separate from product outcome metrics. Do not label a local UI state as a production system health or compliance certification.
- Provide searchable task history and filters for repository, requester, status, date, and outcome.

### 7.7 Administration and audit

- Configure repositories, allowed models/tools, check workflows, limits, approval rules, and artifact retention.
- Maintain append-only audit events for authentication/authorization changes, task lifecycle, tool activity metadata, policy decisions, approvals, integration changes, and PR actions.
- Support export of a task's evidence bundle in a documented machine-readable format.
- Define retention and deletion behavior for code, prompts, model outputs, logs, and derived artifacts before onboarding external customers.

### 7.8 Greenfield project bootstrap

- Allow a user to create a project brief without requiring an existing code repository or CI configuration.
- Generate a reviewable bootstrap plan before writing project code. Show assumptions and unresolved choices, and require user confirmation of the plan.
- Support either connecting an existing empty repository or creating a repository through the GitHub App, subject to explicit workspace configuration and user authorization.
- Require approval for repository creation and initial PR creation; record these as separate actions with actor, scope, and outcome.
- Generate a minimal, runnable first slice and stack-appropriate baseline checks. Avoid generating a large speculative application before the user has reviewed the plan and first slice.
- Include setup instructions that another developer can follow from a clean checkout. Execute those instructions or their equivalent in the isolated environment and retain the results.
- Report unavailable checks explicitly. Do not mark a project bootstrapped while required setup steps or baseline checks are missing or failing.
- On successful bootstrap, retain the project brief, approved plan, initial commit references, dependency/configuration files, check definitions and results, approvals, and audit events.
- Allow the user to revise the brief or plan. A material change to scope invalidates approval of the prior plan and requires review of the updated plan.

## 8. Prototype-to-product mapping

| Prototype area | Product treatment |
|---|---|
| Game-Frame / intent form | Task intake, repository/branch selection, validation, and a persisted task record |
| Agent swarm roster and feed | Real task workers and timestamped backend events; no invented agent activity or confidence scores |
| Parallel DAG | Configured check jobs with source logs, exact commit association, and real outcomes |
| Policy-as-Code | Versioned policy evaluations with explainable decisions and evidence |
| Human-in-the-loop / multi-signature | Role-based approvals tied to a specific action and patch; defer cryptographic multi-signature claims unless a real key-management design exists |
| Runtime / equilibrium charts | Real connected telemetry only where an integration exists; otherwise remove from operational view or clearly mark as demo data |
| API stubs | Replace with backend integration clients and explicit connection/error state; keep stubs only in isolated demo mode |
| Emergency override | Exclude from MVP; if later supported, define authorization, reason capture, expiry, audit, and recovery controls before implementation |

## 9. Reliability, security, and privacy requirements

- All API operations enforce authentication, workspace membership, and role-based authorization.
- Encrypt traffic in transit and sensitive persisted data at rest using the hosting platform's supported controls.
- Store integration credentials in a managed secrets service; never return secrets to the browser or include them in logs.
- Isolate concurrent task workspaces and clean them up after completion or expiry.
- Apply rate limits, quotas, timeouts, and abuse controls to task creation and execution.
- Sanitize logs and model output before rendering; defend against prompt injection in repository files and issue content by treating them as untrusted input.
- Provide clear data processing, model-provider, retention, and deletion disclosures before any real code is sent to external model services.
- Define incident response, backup, recovery, and audit access before production launch.
- Initial availability and recovery targets are TBD pending deployment architecture and customer needs; do not display an SLA until one is approved and measured.

## 10. Success measures

Instrument these from real events and report cohort/time window and denominator. Establish a baseline during a private pilot before setting hard targets.

- **Task completion rate:** tasks reaching `ready_for_review` / tasks whose execution started.
- **Check pass rate:** completed runs with all required checks passing / runs with all required checks configured and completed.
- **Human acceptance rate:** agent PRs merged by a human without a material rewrite / agent PRs opened. Track separately from merely created PRs.
- **Time to reviewable patch:** median time from task start to `ready_for_review`, with failed/cancelled tasks reported separately.
- **Rework rate:** PRs requiring substantial changes or closed without merge / agent PRs opened, using a defined methodology.
- **Safety events:** policy denials, unauthorized action attempts, credential exposure incidents, and isolation failures; target zero for severe incidents.
- **Evidence completeness:** completed tasks with required provenance and check artifacts / completed tasks.
- **User trust:** periodic reviewer/requester rating plus qualitative feedback; never substitute a synthetic “confidence” gauge.

## 11. MVP acceptance criteria

The MVP is ready for a limited pilot when all of the following are demonstrated in a configured test workspace:

1. A user can connect an authorized GitHub repository and see the installation's actual connection state and permissions.
2. A user can submit a task against a known base commit and see a persisted task ID and truthful lifecycle state after refresh or reconnect.
3. A worker runs the task in an isolated environment with enforced limits, and cancellation stops further work within a documented bound.
4. The user can inspect a real proposed diff and identify the exact source commit and resulting commit.
5. Configured checks execute against the proposed commit, and the interface reports their actual outcomes and links to logs.
6. A policy denial blocks the gated action and exposes the applicable policy/version and reason.
7. An authorized user can approve pull request creation, and an unauthorized user cannot; approval is bound to the patch/version reviewed.
8. The product can create a PR through the GitHub App, associate it with the task, and reflect provider status changes.
9. The audit record reconstructs the task's important actions, actors, timestamps, policy decisions, approvals, and artifacts.
10. No dashboard value is presented as live unless it is backed by a current source event; demo mode is unmistakably labeled.
11. Automated security review covers authentication/authorization, secret handling, workspace isolation, webhook validation, and log redaction before external pilot use.
12. A source-control connection is marked `connected` only after the actual GitHub App or Microsoft Entra ID authorization flow completes and a provider API call confirms the granted access.
13. Model requests use OpenRouter's configured free route by default, enforce application-side request limits, and never fall back to a paid model without an explicit administrator change.

### 11.1 Greenfield bootstrap acceptance criteria

The greenfield workflow is ready for a limited pilot when the following are demonstrated in a configured test workspace:

1. A user can start from a project brief without an application repository or pre-existing CI configuration.
2. The system presents an initial plan, stack choices, assumptions, and unresolved decisions for review before generating project code.
3. The user can connect an existing empty GitHub repository, or—if repository creation is enabled—authorize and approve repository creation through the GitHub App.
4. Repository creation, initial branch creation, agent execution, and PR creation appear as separate, attributable events in the task history.
5. The agent produces a runnable first slice and setup instructions from a clean checkout in the isolated worker environment.
6. Baseline checks run against the exact proposed commit; passing, failing, skipped, timed out, and unavailable checks are reported distinctly with supporting evidence.
7. The user can inspect the files, dependency changes, plan, check results, policy decisions, and exact commit before approving PR creation.
8. Changing the approved project scope invalidates the prior plan approval and requires review of the updated plan.
9. The project is not marked `bootstrapped` until required baseline checks pass and setup instructions have been verified in the isolated environment.
10. After bootstrap, the user can submit a normal development task against the new repository using the existing MVP task workflow.

## 12. Rollout plan

### Phase 0: Product and technical validation

- Interview developers, reviewers, and security administrators at target teams.
- Confirm GitHub as the first source control provider and select an execution isolation approach and model-provider strategy.
- Threat-model repository prompt injection, secret exposure, untrusted code execution, and tenant isolation.
- Convert the prototype into an explicit demo mode and remove unsupported operational claims from any product-facing presentation.

### Phase 1: Internal vertical slice

- Build authentication/workspaces, one GitHub App integration, task API and durable state, isolated worker, one model/tool path, configured checks, event log, and manual PR creation approval.
- Validate failure, cancel, retry, stale base, policy denial, and provider disconnection paths.

### Phase 2: Private pilot

- Onboard a small number of repositories with non-sensitive or approved code and explicit administrator configuration.
- Measure the success metrics, gather reviewer feedback, inspect audit completeness, and tune resource and retention policies.
- Expand tool/model options only after isolation, provenance, and policy enforcement are demonstrated.

### Phase 3: Broader productization

- Add additional repository/CI providers, organization-level analytics, richer policy authoring, and deployment workflows only from validated demand and a reviewed security design.

## 13. Dependencies and open decisions

These need owner decisions before implementation commitments:

1. **Target customer:** internal engineering teams, startups, or enterprise platform teams? Which team and workflow is the first design partner?
2. **Hosting and tenancy:** single-tenant or multi-tenant service? Cloud, customer VPC, or self-hosted execution?
3. **Agent runtime:** OpenRouter is the proposed first model gateway, defaulting to its free-model route. Confirm whether the pilot accepts free-tier rate limits and whether any paid model may be enabled by explicit administrator choice.
4. **Execution isolation:** containers, microVMs, or another sandbox; what network and filesystem policy is feasible?
5. **Git provider:** is GitHub sufficient for MVP? Which authentication/installation model is acceptable?
6. **Check configuration:** repository-owned workflow files, administrator-defined templates, or both?
7. **Approval granularity:** must a human approve every plan, only PR creation, or both? Which actions always require approval?
8. **Data handling:** what code, prompts, outputs, and logs may leave the customer's environment, and how long are they retained?
9. **Commercial goals:** intended pricing unit, support model, and expected task volume are not yet defined.
10. **Compliance posture:** which controls are required for the initial pilot, and what evidence is needed before making any compliance claims?
11. **Greenfield repository provisioning:** should the MVP create repositories through the GitHub App, or require users to provide an empty repository initially?
12. **Supported bootstrap stacks:** which language/framework combinations must have reliable templates and baseline checks for the first pilot?
13. **Project brief format:** should the first version use a guided form, an existing PRD/specification as input, or both?
14. **Source-control rollout:** should Azure DevOps be supported in the first pilot alongside GitHub, or follow GitHub after the first end-to-end workflow is proven?

## 16. Provider references

- OpenRouter free models and current rate limits: https://openrouter.ai/collections/free-models/
- GitHub App user authorization and installation: https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app
- Microsoft Entra ID authentication for Azure DevOps: https://learn.microsoft.com/en-us/azure/devops/integrate/get-started/authentication/entra

## 14. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Agents produce unsafe or incorrect code | Human PR review, required checks, scoped tasks, policy gates, and explicit provenance |
| Untrusted repository content manipulates an agent | Treat repository and issue content as untrusted; isolate execution; restrict tools, credentials, and network; test prompt-injection scenarios |
| Credentials or source code leak | Least privilege, short-lived/task-scoped access, managed secret storage, redaction, retention controls, and security review |
| Dashboard creates false confidence | Source every state and metric to an event; show freshness and unknown states; label demos; remove unsupported scores |
| CI or model costs grow unpredictably | Per-task budgets, quotas, concurrency limits, timeout controls, and cost reporting from provider data |
| Product scope expands into a generic orchestration platform | Anchor MVP on one repository-to-reviewed-PR journey and require user evidence for adjacent workflows |
| Agent output is difficult to audit | Persist task inputs, versioned policies/configuration, commit IDs, tool metadata, check artifacts, approvals, and task event history |

## 15. Definition of product truth

Every operational UI element must answer: **what system produced this value, when was it observed, and what artifact can the user inspect?** If the product cannot answer those questions, the value must be labeled as simulated, stale, estimated, or unavailable—or removed. Product success is a reviewable, policy-compliant change with real evidence, not an animated agent roster or a green status badge.

## 17. MVP demo execution plan

**Status:** Partially implemented; the demo workflow runs locally. This plan tracks the remaining work for a credible end-to-end demonstration; it does not claim the full limited-pilot acceptance criteria in Section 11 are complete.

### Scope decisions

- Repository discovery is complete: this project uses a browser JavaScript frontend and Python standard-library server/worker. `npm start` runs the server; `npm run check:js` and `npm run check:python` are the available checks. The current Git branch is `main`. GitHub App access is configured separately and must be confirmed for the target repository before a run.
- A local worker now runs in a temporary Git worktree pinned to a base commit, returns a real diff, and records task lifecycle evidence. It refuses a dirty source tree and applies a 600-second wall-clock timeout. Cancellation and OS-enforced resource isolation are not implemented.
- Plan approval is configurable per task, and patch approval is bound to the exact diff digest. Product authentication and authenticated approver identity are not implemented.
- Use OpenRouter. Build the initial bounded task plan locally to avoid spending a model request on boilerplate. Route code generation deterministically from plan/task characteristics (complexity, risk, and context needs) through an administrator-approved model capability table. Prefer `z-ai/glm-5.3:free`, with bounded free fallbacks to `google/gemma-4-31b-it:free`, `openrouter/free`, and `recursive/flint-v1.1:free`; never silently select a paid model. Enforce token/request budgets and record routing inputs, rule version, and decision. If route availability or required model metadata is unknown, stop with an actionable state rather than silently upgrading.
- Keep GitHub as the review destination; a human reviews and merges the PR in GitHub. No deployment or auto-merge.
- Clearly mark remaining simulated or unavailable UI data.

### Milestones and exit checks

1. **Repository discovery — complete:** setup and check commands are documented above. Before a target demo, confirm the connected App has required access and select the bounded task.
2. **Local task execution — partial:** pinned worktree, diff, lifecycle events, and failure/timeout reporting exist. Remaining: cancellation, result commit provenance, and enforced resource/network/filesystem boundaries.
3. **Plan and model routing — partial:** configurable plan approval and deterministic free-route selection exist. Remaining: administrator-managed route configuration and enforceable per-task request/token budgets.
4. **Checks and evidence — partial:** fixed JavaScript/Python syntax checks run and their output is retained in the worker log. Remaining: configured checks, per-check structured outcomes bound to the proposed commit, and distinct skipped/timed-out/unconfigured states.
5. **GitHub review loop — partial:** exact-diff approval and GitHub App PR creation exist, with a base-branch freshness check. Remaining: authenticated approver identity, provider event/status synchronization, and complete evidence association.
6. **Demo rehearsal — remaining:** run and record a successful end-to-end task plus representative failure and denial paths. Displayed operational claims must link to source events or be labeled simulated/unavailable.

### First implementation task — complete

The repository and commands are identified above. For any live demo task, confirm target repository permissions and select a small change before execution. The worker uses a pinned temporary worktree, but the broader isolation requirements in Section 7.2 remain unmet.

### Recommended next work, in dependency order

1. Add structured, commit-bound check results and configured check definitions; this makes the review gate and evidence truthful.
2. Add worker cancellation and bounded retry, then enforce resource and filesystem/network isolation before exposing execution beyond a trusted local demo.
3. Add product authentication and server-side roles so approvals and PR actions have attributable, authorized actors.
4. Complete event/evidence provenance and GitHub PR status synchronization; validate stale-base, denial, disconnect, and retry behavior.
5. Rehearse the end-to-end demo and record outcomes. Defer greenfield bootstrap and Azure DevOps until the existing-repository workflow is proven.
