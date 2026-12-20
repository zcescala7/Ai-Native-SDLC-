/** Local, durable task intake. An accepted task is queued; no worker is attached yet. */
(function (global) {
  'use strict';

  const SDLC = (global.SDLC = global.SDLC || {});
  const tasksById = new Map();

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
      open.append(details, status);
      open.addEventListener('click', () => showTask(task.id));
      item.appendChild(open);
      list.appendChild(item);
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
        row.textContent = `${event.created_at} · ${event.type}`;
        eventsList.appendChild(row);
      });
      const artifactResponse = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/artifact`);
      const artifactResult = await artifactResponse.json();
      artifact.textContent = artifactResponse.ok
        ? artifactResult.artifact
        : `Evidence is not available yet: ${artifactResult.error || 'artifact pending'}`;
    } catch (error) {
      status.textContent = `Could not load task: ${error.message}`;
    }
  }

  async function refresh() {
    const response = await fetch('/api/tasks', { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`Task service returned HTTP ${response.status}`);
    const data = await response.json();
    const tasks = Array.isArray(data.tasks) ? data.tasks : [];
    tasks.forEach((task) => tasksById.set(task.id, task));
    renderTasks(tasks);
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
          repository: (document.getElementById('task-repository') || {}).value || ''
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
