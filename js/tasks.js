/** Local, durable task intake and task evidence controls. */
(function (global) {
  'use strict';

  const SDLC = (global.SDLC = global.SDLC || {});
  const tasksById = new Map();
  let hasLoadedTasks = false;

  function setMessage(message, kind = 'info') {
    const target = document.getElementById('task-queue-message');
    if (!target) return;
    target.textContent = message;
    target.dataset.kind = kind;
  }

  function renderTasks(tasks) {
    const list = document.getElementById('task-queue-list');
    if (!list) return;
    list.replaceChildren();

    if (!tasks.length) {
      const empty = document.createElement('li');
      empty.className = 'task-queue__empty';
      empty.textContent = 'No task requests saved yet.';
      list.appendChild(empty);
      return;
    }

    tasks.slice(0, 5).forEach((task) => {
      const item = document.createElement('li');
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'task-queue__open';
      open.setAttribute('aria-label', `Inspect task ${task.id}`);

      const details = document.createElement('div');
      details.className = 'task-queue__details';
      const description = document.createElement('span');
      description.className = 'task-queue__intent';
      description.textContent = task.configuration && task.configuration.repository
        ? `${task.configuration.repository} · ${task.intent}`
        : task.intent;
      const id = document.createElement('span');
      id.className = 'task-queue__id';
      id.textContent = task.id;
      details.append(description, id);

      const status = document.createElement('span');
      status.className = 'task-queue__status';
      status.textContent = task.status;
      const actionHint = document.createElement('span');
      actionHint.className = 'task-queue__action-hint';
      actionHint.textContent = task.status === 'ready_for_review' ? 'Review patch →' : 'Open details →';
      open.title = task.status === 'ready_for_review'
        ? 'Open this task to review its patch and approval controls'
        : 'Open task details';
      open.append(details, status, actionHint);
      open.addEventListener('click', () => showTask(task.id));
      item.appendChild(open);
      list.appendChild(item);
    });
  }

  function renderArtifact(container, content) {
    container.replaceChildren();
    const text = String(content || '');
    const sections = text.split(/(?=^diff --git )/m).filter(Boolean);
    const isPatch = sections.length > 0 && sections.every((section) => section.startsWith('diff --git '));
    if (!isPatch) {
      const pre = document.createElement('pre');
      pre.textContent = text || 'No task evidence has been recorded yet.';
      container.appendChild(pre);
      return;
    }
    const summary = document.createElement('p');
    summary.className = 'task-detail__diff-summary';
    summary.textContent = `${sections.length} changed ${sections.length === 1 ? 'file' : 'files'} · open a file to review its patch`;
    container.appendChild(summary);
    sections.forEach((section) => {
      const firstLine = section.split('\n', 1)[0];
      const match = firstLine.match(/^diff --git a\/(.*?) b\/(.*)$/);
      const file = document.createElement('details');
      file.className = 'task-detail__file';
      const heading = document.createElement('summary');
      heading.textContent = match ? match[2] : firstLine;
      const pre = document.createElement('pre');
      pre.textContent = section.trimEnd();
      file.append(heading, pre);
      container.appendChild(file);
    });
  }

  async function showTask(taskId) {
    const panel = document.getElementById('task-detail');
    const status = document.getElementById('task-detail-status');
    const artifact = document.getElementById('task-detail-artifact');
    const eventsList = document.getElementById('task-detail-events');
    if (!panel || !status || !artifact || !eventsList) return;
    panel.hidden = false;
    status.textContent = 'Loading task evidence…';
    artifact.textContent = '';
    eventsList.replaceChildren();
    try {
      const response = await fetch(`/api/tasks/${encodeURIComponent(taskId)}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `Task request returned HTTP ${response.status}`);
      status.textContent = `${result.task.status} · ${result.task.intent}`;
      (result.events || []).forEach((event) => {
        const row = document.createElement('li');
        const hash = event.payload && (event.payload.patch_sha256 || event.payload.plan_sha256);
        const checkSummary = event.type === 'task.checks_completed' && event.payload && Array.isArray(event.payload.checks)
          ? ` · ${event.payload.checks.map((check) => `${check.id}: ${check.status}`).join(', ')} · tree:${event.payload.commit_tree || 'unknown'}`
          : '';
        row.textContent = `${event.created_at} · ${event.type}${hash ? ` · sha256:${hash}` : ''}${checkSummary}${event.payload && event.payload.url ? ` · ${event.payload.url}` : ''}`;
        eventsList.appendChild(row);
      });
      const planApproval = result.events.find((event) => event.type === 'task.plan_awaiting_approval');
      const planApproved = result.events.some((event) => event.type === 'task.plan_approved');
      const patchApproved = result.events.some((event) => event.type === 'task.patch_approved');
      const prCreated = result.events.some((event) => event.type === 'task.pr_created');
      const approvePlan = document.getElementById('task-approve-plan');
      const approvePatch = document.getElementById('task-approve-patch');
      const approvalNote = document.getElementById('task-approval-note');
      if (approvePlan) {
        approvePlan.hidden = result.task.status !== 'awaiting_approval' || !planApproval || planApproved;
        approvePlan.onclick = () => approveTask(taskId, 'approve-plan');
      }
      if (approvePatch) {
        approvePatch.hidden = result.task.status !== 'ready_for_review' || patchApproved;
        approvePatch.onclick = () => approveTask(taskId, 'approve-patch');
      }
      const createPr = document.getElementById('task-create-pr');
      if (createPr) {
        createPr.hidden = !patchApproved || prCreated;
        createPr.onclick = () => approveTask(taskId, 'create-pr');
      }
      if (approvalNote) {
        if (result.task.status === 'awaiting_approval' && planApproval && !planApproved) {
          approvalNote.textContent = 'Step 1 of 3: review and approve the plan to start the worker. Patch approval and PR creation are unavailable until a patch is ready.';
        } else if (result.task.status === 'queued' || result.task.status === 'running') {
          approvalNote.textContent = 'Worker is running. Approval actions appear after the patch and checks are ready.';
        } else if (result.task.status === 'ready_for_review' && !patchApproved) {
          approvalNote.textContent = 'Step 2 of 3: review the diff and checks, then approve this exact patch. PR creation is unavailable until you approve it.';
        } else if (patchApproved && !prCreated) {
          approvalNote.textContent = 'Step 3 of 3: patch approved. Create the GitHub PR; merging stays manual.';
        } else if (prCreated) {
          approvalNote.textContent = 'PR created. Review it on GitHub; merging stays manual.';
        } else if (result.task.status === 'failed') {
          approvalNote.textContent = 'Worker failed. Review the task evidence and correct the reported issue before retrying.';
        }
      }
      const artifactResponse = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/artifact`);
      const artifactResult = await artifactResponse.json();
      let evidence = artifactResponse.ok ? artifactResult.artifact : `Evidence is not available yet: ${artifactResult.error || 'artifact pending'}`;
      const diffResponse = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/diff`);
      if (diffResponse.ok) {
        const diffResult = await diffResponse.json();
        evidence = diffResult.artifact;
      }
      renderArtifact(artifact, evidence);
      const checksResponse = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/checks`);
      if (checksResponse.ok) {
        const checksResult = await checksResponse.json();
        const heading = document.createElement('h4');
        heading.className = 'task-detail__checks-heading';
        heading.textContent = `Checks · proposed tree ${checksResult.artifact.commit_tree || 'unknown'}`;
        artifact.appendChild(heading);
        checksResult.artifact.checks.forEach((check) => {
          const section = document.createElement('details');
          section.className = 'task-detail__file';
          const label = document.createElement('summary');
          label.textContent = `${check.id} · ${check.status}`;
          const output = document.createElement('pre');
          output.textContent = check.output || `Exit code: ${check.exit_code}`;
          section.append(label, output);
          artifact.appendChild(section);
        });
      }
      panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (error) {
      status.textContent = `Could not load task: ${error.message}`;
    }
  }

  async function approveTask(taskId, action) {
    const buttonId = {
      'approve-plan': 'task-approve-plan',
      'approve-patch': 'task-approve-patch',
      'create-pr': 'task-create-pr'
    }[action];
    const button = buttonId && document.getElementById(buttonId);
    if (button) button.disabled = true;
    try {
      const response = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/${action}`, { method: 'POST' });
      const result = await response.json();
      if (!response.ok) {
        setMessage(result.error || `Action failed (${response.status})`, 'error');
        await showTask(taskId);
        return;
      }
      setMessage(result.message, 'success');
      await refresh();
      await showTask(taskId);
    } catch (error) {
      setMessage(`${action} failed: ${error.message}`, 'error');
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function refresh() {
    const response = await fetch('/api/tasks', { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`Task service returned HTTP ${response.status}`);
    const data = await response.json();
    const tasks = Array.isArray(data.tasks) ? data.tasks : [];
    tasks.forEach((task) => tasksById.set(task.id, task));
    renderTasks(tasks);
    if (!hasLoadedTasks) {
      setMessage(`${tasks.length} saved ${tasks.length === 1 ? 'request' : 'requests'} loaded.`, 'info');
      const message = document.getElementById('task-queue-message');
      if (message) message.dataset.state = 'loaded';
      hasLoadedTasks = true;
    }
    return tasks;
  }

  async function createFromIntent(theta) {
    const intent = (theta.intent || '').trim();
    if (!intent) {
      setMessage('Enter a task description before submitting.', 'error');
      return;
    }

    const button = document.getElementById('btn-apply-theta');
    if (button) button.disabled = true;
    setMessage('Saving task request…');

    try {
      const response = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          intent,
          repository: (document.getElementById('task-repository') || {}).value || '',
          require_plan_approval: Boolean((document.getElementById('task-require-plan-approval') || {}).checked)
        })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || `Task service returned HTTP ${response.status}`);

      tasksById.set(result.task.id, result.task);
      await refresh();
      setMessage(`Task ${result.task.id} accepted. Local worker started; status updates appear here.`, 'success');
    } catch (error) {
      setMessage(`Could not save task: ${error.message}. Start the app with python3 server.py.`, 'error');
    } finally {
      if (button) button.disabled = false;
    }
  }

  SDLC.tasks = { createFromIntent, refresh };

  document.addEventListener('DOMContentLoaded', () => {
    refresh().catch((error) => {
      renderTasks([]);
      setMessage(`Task service unavailable: ${error.message}. Start the app with python3 server.py.`, 'error');
    });
    window.setInterval(() => refresh().catch(() => {}), 3000);
    const close = document.getElementById('task-detail-close');
    if (close) close.addEventListener('click', () => {
      const panel = document.getElementById('task-detail');
      if (panel) panel.hidden = true;
    });
  });
})(window);
