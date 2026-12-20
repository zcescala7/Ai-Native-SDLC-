/**
 * Application Bootstrapper, Router, View-Mode Switcher & Ambient Particle Field
 */
(function (global) {
  'use strict';

  const SDLC = (global.SDLC = global.SDLC || {});

  // ─── Toast Notification Utility ───────────────────────────────────────────
  SDLC.ui = {
    toast(message, type = 'info') {
      const container = document.getElementById('toast-container');
      if (!container) return;

      const el = document.createElement('div');
      el.className = `toast toast--${type}`;
      const icons = { success: '✓', error: '✕', warn: '⚠', info: 'ℹ' };
      el.innerHTML = `<span style="font-weight:700;">${icons[type] || 'ℹ'}</span><span>${message}</span>`;
      container.appendChild(el);

      setTimeout(() => {
        el.style.animation = 'toast-out 0.25s ease forwards';
        setTimeout(() => el.remove(), 260);
      }, 3600);
    }
  };

  // ─── Ambient Background Particle Canvas ───────────────────────────────────
  function initParticles() {
    const canvas = document.getElementById('particle-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const particles = [];
    const COUNT = 42;

    function resize() {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    }
    resize();
    window.addEventListener('resize', resize);

    for (let i = 0; i < COUNT; i++) {
      particles.push({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        vx: (Math.random() - 0.5) * 0.25,
        vy: (Math.random() - 0.5) * 0.25,
        r: 1 + Math.random() * 1.5,
        alpha: 0.15 + Math.random() * 0.35
      });
    }

    function loop() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < 0) p.x = canvas.width;
        if (p.x > canvas.width) p.x = 0;
        if (p.y < 0) p.y = canvas.height;
        if (p.y > canvas.height) p.y = 0;

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(139, 92, 246, ${p.alpha})`;
        ctx.fill();
      }
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
  }

  // ─── Module Tab Routing ───────────────────────────────────────────────────
  function initTabs() {
    const tabBtns = document.querySelectorAll('.tab-btn[data-tab]');
    const panels = document.querySelectorAll('.module-panel[data-panel]');

    function switchTab(tabId) {
      SDLC.state.activeTab = tabId;
      tabBtns.forEach((b) => b.classList.toggle('active', b.getAttribute('data-tab') === tabId));
      panels.forEach((p) => p.classList.toggle('active', p.getAttribute('data-panel') === tabId));

      if (tabId === 'observability' && SDLC.charts) {
        requestAnimationFrame(() => SDLC.charts.redraw());
      }
    }

    SDLC.ui.switchTab = switchTab;

    tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab')));
    });
  }

  // ─── Executive vs. Engineer View Mode Switcher ────────────────────────────
  function initViewToggle() {
    const engBtn = document.getElementById('btn-view-eng');
    const execBtn = document.getElementById('btn-view-exec');
    if (!engBtn || !execBtn) return;

    function setMode(mode) {
      SDLC.state.viewMode = mode;
      document.body.classList.toggle('exec-view', mode === 'executive');
      engBtn.classList.toggle('active', mode === 'engineer');
      execBtn.classList.toggle('active', mode === 'executive');
      SDLC.ui.toast(
        mode === 'executive' ? 'Switched to Executive KPI View' : 'Switched to Engineering Deep-Dive View',
        'info'
      );
      if (SDLC.state.activeTab === 'observability' && SDLC.charts) {
        requestAnimationFrame(() => SDLC.charts.redraw());
      }
    }

    engBtn.addEventListener('click', () => setMode('engineer'));
    execBtn.addEventListener('click', () => setMode('executive'));
  }

  function initPrototypeToggle() {
    const button = document.getElementById('btn-prototype-toggle');
    if (!button) return;
    button.addEventListener('click', () => {
      const enteringDemo = document.body.classList.contains('clean-workspace');
      document.body.classList.toggle('clean-workspace', !enteringDemo);
      button.textContent = enteringDemo ? 'Back to task workspace' : 'Show prototype dashboard';
      if (!enteringDemo && SDLC.ui.switchTab) SDLC.ui.switchTab('gameframe');
    });
  }

  // ─── Boot ─────────────────────────────────────────────────────────────────
  document.addEventListener('DOMContentLoaded', () => {
    initParticles();
    initTabs();
    initViewToggle();
    initPrototypeToggle();

    SDLC.simulation.init();
    SDLC.agents.init();
    SDLC.dag.init();
    SDLC.policy.init();
    SDLC.auth.init();
    SDLC.charts.init();
  });
})(window);
