/**
 * Central Event Bus & Game-Theoretic Simulation Engine
 * Models G_frame = (I, S, O, f) and drives live platform telemetry.
 */
(function (global) {
  'use strict';

  const SDLC = (global.SDLC = global.SDLC || {});

  class EventBus {
    constructor() {
      this.listeners = {};
    }
    on(event, fn) {
      (this.listeners[event] = this.listeners[event] || []).push(fn);
      return () => {
        this.listeners[event] = (this.listeners[event] || []).filter((f) => f !== fn);
      };
    }
    emit(event, payload) {
      (this.listeners[event] || []).forEach((fn) => {
        try {
          fn(payload);
        } catch (err) {
          console.error(`[EventBus:${event}]`, err);
        }
      });
    }
  }

  SDLC.bus = new EventBus();

  SDLC.state = {
    viewMode: 'engineer', // 'engineer' | 'executive'
    activeTab: 'gameframe',
    nashScore: 96.4,
    activePipelines: 4,
    feedbackLatencySec: 28.4,
    autonomousRatePct: 87.2,
    theta: {
      intent: 'Zero-downtime multi-region ledger settlement with strict tenant isolation',
      compliance: { soc2: true, hipaa: true, gdpr: true },
      stack: 'TypeScript + Go + PostgreSQL + k8s',
      latencyBudgetSec: 45,
      minCoveragePct: 85,
      riskSensitivity: 'Balanced'
    },
    outcomeStatus: 'VALIDATED', // VALIDATED | GATED | BLOCKED
    strategySpaceCount: 14820,
    faultInjected: false
  };

  function computeGameFrameMetrics() {
    const t = SDLC.state.theta;
    const complianceCount = [t.compliance.soc2, t.compliance.hipaa, t.compliance.gdpr].filter(Boolean).length;
    const stackFactor = t.stack.includes('Rust') ? 1.35 : t.stack.includes('Go') ? 1.15 : 1.0;
    const intentTokens = t.intent.trim() ? t.intent.trim().split(/\s+/).length : 0;
    const space = Math.round((7200 + intentTokens * 135 + complianceCount * 2200 + (t.minCoveragePct - 70) * 95) * stackFactor);
    SDLC.state.strategySpaceCount = space;

    const k8s = SDLC.stubs.k8s;
    let score = 92.0 + complianceCount * 1.4;
    if (t.minCoveragePct >= 85) score += 1.2;
    if (t.latencyBudgetSec <= 45) score += 0.6;
    if (SDLC.state.faultInjected) score -= 9.5;
    if (k8s && k8s.circuitState === 'OPEN') score -= 4.2;

    SDLC.state.nashScore = Number(Math.max(60, Math.min(99.8, score)).toFixed(1));
  }

  function renderGameFrame() {
    const s = SDLC.state;
    const t = s.theta;

    const spaceEl = document.getElementById('gf-strategy-space');
    if (spaceEl) spaceEl.textContent = s.strategySpaceCount.toLocaleString();

    const parsedEl = document.getElementById('theta-parsed-summary');
    if (parsedEl) {
      const len = t.intent.trim().length;
      const words = len ? t.intent.trim().split(/\s+/).length : 0;
      parsedEl.textContent = len
        ? `${len} characters (${words} words) · Create task saves this request to the local queue`
        : 'Task description is empty — enter a request above';
    }

    const outcomeEl = document.getElementById('gf-outcome-badge');
    const outcomeDesc = document.getElementById('gf-outcome-desc');
    if (outcomeEl) {
      if (s.faultInjected) {
        s.outcomeStatus = 'GATED';
        outcomeEl.className = 'badge badge--amber';
        outcomeEl.textContent = 'f(S) → CIRCUIT GUARDED';
        if (outcomeDesc) outcomeDesc.textContent = 'Fault detected in canary stream; SRE (i5) & SecOps (i4) converging equilibrium.';
      } else {
        s.outcomeStatus = 'VALIDATED';
        outcomeEl.className = 'badge badge--green';
        outcomeEl.textContent = 'f(S) → NASH EQUILIBRIUM';
        if (outcomeDesc) outcomeDesc.textContent = 'All proposed strategy profiles satisfy θ constraints with minimum friction.';
      }
    }

    const eqScoreEl = document.getElementById('gf-nash-kpi');
    if (eqScoreEl) eqScoreEl.textContent = `${s.nashScore}%`;

    const autoEl = document.getElementById('gf-auto-kpi');
    if (autoEl) autoEl.textContent = `${s.autonomousRatePct.toFixed(1)}%`;

    const gfLatKpi = document.getElementById('gf-lat-kpi');
    if (gfLatKpi) gfLatKpi.textContent = `${s.feedbackLatencySec.toFixed(1)}s`;

    const latEl = document.getElementById('gf-sla-display');
    if (latEl) latEl.textContent = `${t.latencyBudgetSec}s SLA`;

    const covEl = document.getElementById('gf-cov-display');
    if (covEl) covEl.textContent = `${t.minCoveragePct}% min`;

    // Keep Module 5 tiered autonomy synced with autonomousRatePct
    const gatedPct = Number((100 - s.autonomousRatePct).toFixed(1));
    const hitlAutoVal = document.getElementById('autonomy-auto-pct');
    const hitlGatedVal = document.getElementById('autonomy-gated-pct');
    const hitlAutoBar = document.getElementById('autonomy-auto-bar');
    const hitlGatedBar = document.getElementById('autonomy-gated-bar');
    const hitlAutoBadge = document.getElementById('autonomy-auto-badge');
    if (hitlAutoVal) hitlAutoVal.textContent = `${s.autonomousRatePct.toFixed(1)}%`;
    if (hitlGatedVal) hitlGatedVal.textContent = `${gatedPct}%`;
    if (hitlAutoBar) hitlAutoBar.style.width = `${s.autonomousRatePct}%`;
    if (hitlGatedBar) hitlGatedBar.style.width = `${gatedPct}%`;
    if (hitlAutoBadge) hitlAutoBadge.textContent = `${s.autonomousRatePct.toFixed(1)}% ZERO-TOUCH`;

    const formulaEl = document.getElementById('gf-theta-json');
    if (formulaEl) {
      const rules = Object.entries(t.compliance)
        .filter(([, v]) => v)
        .map(([k]) => k.toUpperCase());
      formulaEl.textContent = JSON.stringify({
        theta_intent: t.intent,
        compliance_constraints: rules,
        tech_stack: t.stack,
        budgets: {
          max_feedback_latency_s: t.latencyBudgetSec,
          min_diff_coverage_pct: t.minCoveragePct
        },
        payoff_equilibrium: `${s.nashScore}%`
      }, null, 2);
    }

    // Sync topbar metrics
    const topNash = document.getElementById('topbar-nash');
    if (topNash) topNash.textContent = `${s.nashScore}%`;
    const topLat = document.getElementById('topbar-latency');
    if (topLat) topLat.textContent = `${s.feedbackLatencySec.toFixed(1)}s`;
    const topPipes = document.getElementById('topbar-pipelines');
    if (topPipes) topPipes.textContent = `${s.activePipelines} RUNNING`;
    const topAuto = document.getElementById('topbar-auto');
    if (topAuto) topAuto.textContent = `${s.autonomousRatePct.toFixed(1)}%`;
  }

  function commitTheta() {
    computeGameFrameMetrics();
    renderGameFrame();
    if (SDLC.tasks) SDLC.tasks.createFromIntent(SDLC.state.theta);
  }

  function bindGameFrameControls() {
    const intentInput = document.getElementById('theta-intent-input');
    if (intentInput) {
      intentInput.value = SDLC.state.theta.intent;
      intentInput.addEventListener('input', (e) => {
        SDLC.state.theta.intent = e.target.value;
        computeGameFrameMetrics();
        renderGameFrame();
      });
      intentInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          commitTheta();
        }
      });
    }

    const clearBtn = document.getElementById('btn-clear-theta');
    if (clearBtn && intentInput) {
      clearBtn.addEventListener('click', () => {
        intentInput.value = '';
        SDLC.state.theta.intent = '';
        computeGameFrameMetrics();
        renderGameFrame();
        intentInput.focus();
      });
    }

    ['soc2', 'hipaa', 'gdpr'].forEach((key) => {
      const btn = document.getElementById(`toggle-${key}`);
      if (!btn) return;
      btn.classList.toggle('on', SDLC.state.theta.compliance[key]);
      btn.addEventListener('click', () => {
        SDLC.state.theta.compliance[key] = !SDLC.state.theta.compliance[key];
        btn.classList.toggle('on', SDLC.state.theta.compliance[key]);
        computeGameFrameMetrics();
        renderGameFrame();
        SDLC.bus.emit('theta:changed', SDLC.state.theta);
      });
    });

    const stackSelect = document.getElementById('theta-stack-select');
    if (stackSelect) {
      stackSelect.addEventListener('change', (e) => {
        SDLC.state.theta.stack = e.target.value;
        computeGameFrameMetrics();
        renderGameFrame();
        SDLC.bus.emit('theta:changed', SDLC.state.theta);
      });
    }

    const latSlider = document.getElementById('theta-latency-slider');
    if (latSlider) {
      latSlider.addEventListener('input', (e) => {
        SDLC.state.theta.latencyBudgetSec = Number(e.target.value);
        computeGameFrameMetrics();
        renderGameFrame();
      });
    }

    const covSlider = document.getElementById('theta-coverage-slider');
    if (covSlider) {
      covSlider.addEventListener('input', (e) => {
        SDLC.state.theta.minCoveragePct = Number(e.target.value);
        computeGameFrameMetrics();
        renderGameFrame();
        SDLC.bus.emit('theta:changed', SDLC.state.theta);
      });
    }

    const applyBtn = document.getElementById('btn-apply-theta');
    if (applyBtn) {
      applyBtn.addEventListener('click', commitTheta);
    }

    // Hex grid click interaction
    document.querySelectorAll('.hex-node[data-player]').forEach((node) => {
      node.addEventListener('click', () => {
        document.querySelectorAll('.hex-node').forEach((n) => n.classList.remove('active-hex'));
        node.classList.add('active-hex');
        const pid = node.getAttribute('data-player');
        SDLC.bus.emit('player:focused', pid);
      });
    });
  }

  SDLC.simulation = {
    init() {
      computeGameFrameMetrics();
      bindGameFrameControls();
      renderGameFrame();

      // Periodic metric drift to keep UI alive
      setInterval(() => {
        const latDelta = (Math.random() - 0.5) * 2.4;
        SDLC.state.feedbackLatencySec = Number(
          Math.max(18.0, Math.min(42.0, SDLC.state.feedbackLatencySec + latDelta)).toFixed(1)
        );
        const autoDelta = (Math.random() - 0.5) * 0.4;
        SDLC.state.autonomousRatePct = Number(
          Math.max(82.0, Math.min(94.5, SDLC.state.autonomousRatePct + autoDelta)).toFixed(1)
        );
        computeGameFrameMetrics();
        renderGameFrame();
        SDLC.bus.emit('sim:tick', SDLC.state);
      }, 2400);
    },
    recompute: () => {
      computeGameFrameMetrics();
      renderGameFrame();
    }
  };
})(window);
