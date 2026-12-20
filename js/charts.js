/**
 * Module 6: Runtime Observability & Closed-Loop Equilibrium
 * 4 live-updating Canvas telemetry charts, Canary traffic rollout slider,
 * Circuit Breaker state machine, and Self-Correcting Incident Feedback Loop.
 */
(function (global) {
  'use strict';

  const SDLC = (global.SDLC = global.SDLC || {});

  const CHARTS = [
    { id: 'chart-error-rate',  key: 'errorRate',  valId: 'val-error-rate',  unit: '%',    color: '#EF4444', maxScale: 4.5 },
    { id: 'chart-p99-latency', key: 'p99Latency', valId: 'val-p99-latency', unit: 'ms',   color: '#3B82F6', maxScale: 220 },
    { id: 'chart-throughput',  key: 'throughput', valId: 'val-throughput',  unit: ' rps', color: '#10B981', maxScale: 6500 },
    { id: 'chart-saturation',  key: 'saturation', valId: 'val-saturation',  unit: '%',    color: '#F59E0B', maxScale: 100 }
  ];

  function drawSparkChart(canvas, data, color, maxScale) {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.scale(dpr, dpr);
    const w = rect.width;
    const h = rect.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle horizontal guide lines
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 1;
    [0.25, 0.5, 0.75].forEach((p) => {
      ctx.beginPath();
      ctx.moveTo(0, h * p);
      ctx.lineTo(w, h * p);
      ctx.stroke();
    });

    if (!data || data.length < 2) {
      ctx.restore();
      return;
    }

    const maxVal = Math.max(maxScale, ...data) * 1.05;
    const stepX = w / (data.length - 1);

    // Area fill
    ctx.beginPath();
    data.forEach((v, i) => {
      const x = i * stepX;
      const y = h - Math.max(4, Math.min(h - 4, (v / maxVal) * (h - 10)));
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, color + '44');
    grad.addColorStop(1, color + '00');
    ctx.fillStyle = grad;
    ctx.fill();

    // Line stroke
    ctx.beginPath();
    data.forEach((v, i) => {
      const x = i * stepX;
      const y = h - Math.max(4, Math.min(h - 4, (v / maxVal) * (h - 10)));
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();

    // Latest dot
    const lastV = data[data.length - 1];
    const lastY = h - Math.max(4, Math.min(h - 4, (lastV / maxVal) * (h - 10)));
    ctx.beginPath();
    ctx.arc(w - 2, lastY, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();

    ctx.restore();
  }

  function renderTelemetry(sample) {
    CHARTS.forEach((c) => {
      const canvas = document.getElementById(c.id);
      const valEl = document.getElementById(c.valId);
      const latest = sample.latest[c.key];
      if (valEl) valEl.textContent = `${latest}${c.unit}`;
      drawSparkChart(canvas, sample.series[c.key], c.color, c.maxScale);
    });

    const nashEl = document.getElementById('obs-nash-score');
    if (nashEl) nashEl.textContent = `${SDLC.state.nashScore}%`;
  }

  function renderCircuitBreaker() {
    const state = SDLC.stubs.k8s.circuitState;
    const badge = document.getElementById('cb-state-badge');
    const closedOrb = document.getElementById('cb-closed-orb');
    const halfOrb = document.getElementById('cb-halfopen-orb');
    const openOrb = document.getElementById('cb-open-orb');

    if (closedOrb) closedOrb.style.opacity = state === 'CLOSED' ? '1' : '0.28';
    if (halfOrb) halfOrb.style.opacity = state === 'HALF_OPEN' ? '1' : '0.28';
    if (openOrb) openOrb.style.opacity = state === 'OPEN' ? '1' : '0.28';

    if (badge) {
      badge.textContent = state;
      badge.className = `badge ${state === 'CLOSED' ? 'badge--green' : state === 'HALF_OPEN' ? 'badge--amber' : 'badge--red'}`;
    }
  }

  function updateCanaryUI(pct) {
    const slider = document.getElementById('canary-slider');
    const cLabel = document.getElementById('canary-weight-label');
    const sLabel = document.getElementById('stable-weight-label');
    if (slider) {
      slider.value = pct;
      slider.style.setProperty('--canary-pct', `${pct}%`);
    }
    if (cLabel) cLabel.textContent = `${pct}%`;
    if (sLabel) sLabel.textContent = `${100 - pct}%`;
  }

  function triggerSelfCorrectingIncident() {
    const statusBadge = document.getElementById('loop-status-badge');
    const logEl = document.getElementById('loop-incident-log');
    const simBtn = document.getElementById('btn-simulate-incident');
    if (SDLC.state.faultInjected) return;

    SDLC.state.faultInjected = true;
    if (simBtn) simBtn.disabled = true;
    SDLC.stubs.k8s.setCircuitBreakerState('OPEN');
    renderCircuitBreaker();
    SDLC.simulation.recompute();

    if (statusBadge) {
      statusBadge.className = 'badge badge--red';
      statusBadge.textContent = 'ANOMALY → AUTO-REMEDIATING';
    }

    const pushLoopLog = (msg, type) => {
      if (!logEl) return;
      const line = document.createElement('div');
      line.className = 'log-line';
      line.innerHTML = `<span class="log-line__time">${new Date().toTimeString().slice(0, 8)}</span><span class="log-line__msg ${type}">${msg}</span>`;
      logEl.appendChild(line);
      logEl.scrollTop = logEl.scrollHeight;
    };

    pushLoopLog('Production anomaly: unbounded fanout detected on /v4/ledger/batch', 'error');
    SDLC.stubs.notifications.notify('Anomaly detected! Circuit Breaker OPENED by i5 (SRE)', 'error');

    setTimeout(() => {
      const rb = SDLC.stubs.k8s.triggerZeroDowntimeRollback();
      updateCanaryUI(rb.canaryWeight);
      pushLoopLog(`i5 (SRE): Zero-downtime rollback complete (0ms downtime, canary → 0%)`, 'warn');
    }, 1100);

    setTimeout(() => {
      const ruleName = `fanout_guard_${Math.floor(100 + Math.random() * 899)}`;
      const newPolicy = SDLC.stubs.opa.pushGeneratedRule('Unbounded Batch Fanout', ruleName);
      pushLoopLog(`i4 (SecOps): Synthesized Rego rule ${newPolicy.filename} & pushed to OPA`, 'system');

      setTimeout(() => {
        SDLC.state.faultInjected = false;
        SDLC.stubs.k8s.setCircuitBreakerState('CLOSED');
        SDLC.stubs.k8s.setCanaryTrafficWeight(10);
        updateCanaryUI(10);
        renderCircuitBreaker();
        SDLC.simulation.recompute();

        if (statusBadge) {
          statusBadge.className = 'badge badge--green';
          statusBadge.textContent = 'EQUILIBRIUM RESTORED';
        }
        if (simBtn) simBtn.disabled = false;
        pushLoopLog('i3 (QA): Permanent regression fuzz test merged; Nash Equilibrium restored', 'success');
        SDLC.bus.emit('incident:synthesized', { ruleName, newPolicy });
        SDLC.auth.addAuditEntry(
          `Closed-loop remediation: ${newPolicy.filename} synthesized from telemetry`,
          ['i5 rollback (0ms)', 'i4 Rego rule', 'i3 regression test'],
          '#10B981'
        );
        SDLC.stubs.notifications.notify('Self-correcting loop complete: new Rego rule + test merged', 'success');
      }, 1400);
    }, 2200);
  }

  function bindControls() {
    const slider = document.getElementById('canary-slider');
    if (slider) {
      updateCanaryUI(SDLC.stubs.k8s.canaryWeight);
      slider.addEventListener('input', (e) => {
        const res = SDLC.stubs.k8s.setCanaryTrafficWeight(e.target.value);
        updateCanaryUI(res.canaryWeight);
      });
    }

    const rbBtn = document.getElementById('btn-canary-rollback');
    if (rbBtn) {
      rbBtn.addEventListener('click', () => {
        SDLC.stubs.k8s.triggerZeroDowntimeRollback();
        updateCanaryUI(0);
        renderCircuitBreaker();
        SDLC.stubs.notifications.notify('i5 (SRE): Zero-downtime rollback to 0% canary executed', 'warn');
      });
    }

    const bindCbBtn = (id, state) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.addEventListener('click', () => {
        SDLC.stubs.k8s.setCircuitBreakerState(state);
        renderCircuitBreaker();
        SDLC.simulation.recompute();
      });
    };
    bindCbBtn('btn-cb-closed', 'CLOSED');
    bindCbBtn('btn-cb-halfopen', 'HALF_OPEN');
    bindCbBtn('btn-cb-open', 'OPEN');

    const simBtn = document.getElementById('btn-simulate-incident');
    if (simBtn) {
      simBtn.addEventListener('click', triggerSelfCorrectingIncident);
    }
  }

  SDLC.charts = {
    init() {
      bindControls();
      renderCircuitBreaker();
      const initial = SDLC.stubs.prometheus.sampleTick({
        canaryPct: SDLC.stubs.k8s.canaryWeight,
        circuitState: SDLC.stubs.k8s.circuitState,
        faultInjected: SDLC.state.faultInjected
      });
      renderTelemetry(initial);

      setInterval(() => {
        const sample = SDLC.stubs.prometheus.sampleTick({
          canaryPct: SDLC.stubs.k8s.canaryWeight,
          circuitState: SDLC.stubs.k8s.circuitState,
          faultInjected: SDLC.state.faultInjected
        });
        renderTelemetry(sample);
      }, 1500);

      window.addEventListener('resize', () => {
        if (SDLC.state.activeTab === 'observability') {
          requestAnimationFrame(() => SDLC.charts.redraw());
        }
      });
    },
    redraw() {
      const sample = {
        latest: {
          errorRate:  SDLC.stubs.prometheus.series.errorRate.slice(-1)[0],
          p99Latency: SDLC.stubs.prometheus.series.p99Latency.slice(-1)[0],
          throughput: SDLC.stubs.prometheus.series.throughput.slice(-1)[0],
          saturation: SDLC.stubs.prometheus.series.saturation.slice(-1)[0]
        },
        series: SDLC.stubs.prometheus.series
      };
      renderTelemetry(sample);
    }
  };
})(window);
