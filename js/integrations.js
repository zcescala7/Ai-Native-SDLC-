/** Starts configured provider redirects and keeps connection status explicit. */
(function (global) {
  'use strict';

  async function loadStatus() {
    const response = await fetch('/api/integrations', { headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`Integration status returned HTTP ${response.status}`);
    const state = await response.json();
    const github = document.querySelector('[data-provider="github"] [data-provider-status]');
    const azure = document.querySelector('[data-provider="azure_devops"] [data-provider-status]');
    const router = document.querySelector('[data-provider="openrouter"] [data-provider-status]');
    const githubConnectButton = document.querySelector('[data-connect-provider="github"]');
    const repositoryPicker = document.getElementById('task-repository');
    const githubConnection = state.source_control.github.connection;
    const githubSettings = state.source_control.github.configuration;

    const slugField = document.getElementById('github-app-slug');
    const appIdField = document.getElementById('github-app-id');
    const keyPathField = document.getElementById('github-private-key-path');
    const callbackField = document.getElementById('github-callback-url');
    if (slugField && !slugField.value) slugField.value = githubSettings.app_slug || '';
    if (appIdField && !appIdField.value) appIdField.value = githubSettings.app_id || '';
    if (keyPathField && !keyPathField.value) keyPathField.value = githubSettings.private_key_path || '';
    if (callbackField) callbackField.value = githubSettings.callback_url;

    if (github) github.textContent = githubConnection
      ? `Connected as ${githubConnection.account_login} · ${githubConnection.repositories.length} repositories`
      : state.source_control.github.authorization_ready
        ? 'App set up · ready to connect'
        : 'Not connected · GitHub App setup required';
    if (githubConnectButton && githubConnection) githubConnectButton.textContent = 'Reconnect';
    if (repositoryPicker && githubConnection && githubConnection.repositories.length) {
      repositoryPicker.replaceChildren();
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = 'Choose a repository';
      repositoryPicker.appendChild(placeholder);
      githubConnection.repositories.forEach((repo) => {
        const option = document.createElement('option');
        option.value = repo.full_name;
        option.textContent = `${repo.full_name}${repo.private ? ' · private' : ''}`;
        repositoryPicker.appendChild(option);
      });
      repositoryPicker.disabled = false;
    }
    if (azure) azure.textContent = state.source_control.azure_devops.authorization_ready
      ? 'Entra app set up · sign-in available'
      : 'Not connected · Entra app setup required';
    if (router) router.textContent = state.model.configured
      ? 'API key present · local worker can route model requests'
      : 'No key set · model-backed work unavailable';

    const message = document.getElementById('integration-connect-message');
    if (message) message.textContent = githubConnection
      ? 'GitHub connected · choose a repository below'
      : 'Connect opens authorization when app settings are ready';
  }

  document.addEventListener('DOMContentLoaded', () => {
    loadStatus().catch((error) => {
      const message = document.getElementById('integration-connect-message');
      if (message) message.textContent = `Status unavailable: ${error.message}`;
    });

    document.querySelectorAll('[data-connect-provider]').forEach((button) => {
      button.addEventListener('click', () => {
        const provider = button.getAttribute('data-connect-provider');
        const message = document.getElementById('integration-connect-message');
        if (provider === 'openrouter') {
          if (message) message.textContent = 'OpenRouter uses the server-side API key; model selection is handled by the local task router.';
          return;
        }
        button.disabled = true;
        if (provider === 'github' && githubConnection) {
          if (message) message.textContent = 'Refreshing GitHub repository access…';
          fetch('/api/integrations/github/refresh', { method: 'POST', headers: { Accept: 'application/json' } })
            .then(async (response) => {
              const result = await response.json();
              if (!response.ok) throw new Error(result.error || `GitHub refresh failed (${response.status})`);
              await loadStatus();
              if (message) message.textContent = `GitHub connected · ${result.repositories.length} repositories available`;
            })
            .catch((error) => {
              if (message) message.textContent = error.message;
            })
            .finally(() => { button.disabled = false; });
          return;
        }
        if (message) message.textContent = 'Opening provider authorization…';
        fetch(`/api/integrations/${provider}/authorize`, { headers: { Accept: 'application/json' } })
          .then(async (response) => {
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || `Authorization setup failed (${response.status})`);
            if (!result.authorization_url) throw new Error('Provider did not return an authorization URL');
            global.location.assign(result.authorization_url);
          })
          .catch((error) => {
            if (message) message.textContent = error.message;
            button.disabled = false;
          });
      });
    });

    const setupForm = document.getElementById('github-setup-form');
    if (setupForm) setupForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const feedback = document.getElementById('github-setup-message');
      const submitButton = setupForm.querySelector('[type="submit"]');
      if (submitButton) submitButton.disabled = true;
      if (feedback) feedback.textContent = 'Saving local settings…';
      try {
        const form = new FormData(setupForm);
        const response = await fetch('/api/settings/github', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            app_slug: form.get('app_slug'),
            app_id: form.get('app_id'),
            private_key_path: form.get('private_key_path')
          })
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || `Settings request returned HTTP ${response.status}`);
        if (feedback) feedback.textContent = 'Settings saved locally. You can connect the GitHub App now.';
        await loadStatus();
      } catch (error) {
        if (feedback) feedback.textContent = error.message;
      } finally {
        if (submitButton) submitButton.disabled = false;
      }
    });
  });
})(window);
