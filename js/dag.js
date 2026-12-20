/**
 * Module 3: Parallel Execution DAG Engine
 * Canvas-rendered concurrent Track A / B / C / D validation graph
 * with animated flow particles, sub-minute WebSocket SLA counter, and rolling log stream.
 */
(function (global) {
  'use strict';

  const SDLC = (global.SDLC = global.SDLC || {});

  const TRACKS = [
    { id: 'A', name: 'Track A: AST Unit + Fuzzing', color: '#3B82F6', progress: 100, status: 'PASS', duration: '11.2s', tool: 'Hypothesis + fast-check' },
    { id: 'B', name: 'Track B: OpenAPI/gRPC Contracts', color: '#8B5CF6', progress: 100, status: 'PASS', duration: '8.7s',  tool: 'Buf + Spectral' },
    { id: 'C', name: 'Track C: OPA Policy-as-Code', color: '#F59E0B', progress: 100, status: 'PASS', duration: '2.4s',  tool: 'OPA Rego v0.68' },
    { id: 'D', name: 'Track D: Firecracker MicroVMs', color: '#10B981', progress: 100, status: 'PASS', duration: '24.8s', tool: 'MicroVM Mock Snapshot' }
  ];

  let dagCanvas = null;
  let dagCtx = null;
  let isRunning = false;
  let elapsedSec = 26.4;
  let dashOffset = 0;

  function renderTrackBars() {
    const container = document.getElementById('dag-track-bars');
    if (!container) return;

    container.innerHTML = TRACKS.map((t) => {
      const badgeCls = t.status === 'PASS' ? 'badge--green' : t.status === 'RUNNING' ? 'badge--blue' : 'badge--red';
      return `
        <div class="card" style="padding:14px;">
          <div class="gauge-wrap">
            <div class="gauge-label-row">
              <span class="gauge-label" style="font-weight:600;color:var(--text-primary);">${t.name}</span>
              <span class="badge ${badgeCls}">${t.status} · ${t.duration}</span>
            </div>
            <div class="gauge-track">
              <div class="gauge-fill ${t.status === 'RUNNING' ? 'running' : ''}" style="width:${t.progress}%; background:${t.color};"></div>
            </div>
            <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--text-muted);font-family:var(--font-mono);">
              <span>Engine: ${t.tool}</span>
              <span>${Math.round(t.progress)}%</span>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  function appendDagLog(track, msg, level = 'info') {
    const stream = document.getElementById('dag-log-stream');
    if (!stream) return;
    const t = new Date().toTimeString().slice(0, 8);
    const colors = { A: '#3B82F6', B: '#8B5CF6', C: '#F59E0B', D: '#10B981', SYS: '#06B6D4' };
    const line = document.createElement('div');
    line.className = 'log-line';
    line.innerHTML = `
      <span class="log-line__time">${t}</span>
      <span class="log-line__agent" style="background:${colors[track] || '#3B82F6'}22;color:${colors[track] || '#3B82F6'};">TRK-${track}</span>
      <span class="log-line__msg ${level}">${msg}</span>
    `;
    stream.appendChild(line);
    while (stream.children.length > 18) stream.removeChild(stream.firstChild);
    stream.scrollTop = stream.scrollHeight;
  }

  function updateLatencyHUD() {
    const slaVal = document.getElementById('dag-latency-val');
    const slaBar = document.getElementById('dag-latency-bar');
    const wsBadge = document.getElementById('dag-ws-latency');
    if (slaVal) slaVal.textContent = `${elapsedSec.toFixed(1)}s / ${SDLC.state.theta.latencyBudgetSec}s SLA`;
    if (slaBar) {
      const pct = Math.min(100, (elapsedSec / SDLC.state.theta.latencyBudgetSec) * 100);
      slaBar.style.width = `${pct}%`;
    }
    if (wsBadge) {
      const ws = SDLC.stubs.notifications.streamToIDE({ elapsedSec });
      wsBadge.textContent = `WebSocket/SSE · ${ws.latencyMs}ms`;
    }
  }

  function runDagPipeline() {
    if (isRunning) return;
    isRunning = true;
    elapsedSec = 0.0;
    TRACKS.forEach((t) => {
      t.progress = 4;
      t.status = 'RUNNING';
      t.duration = '0.0s';
    });
    renderTrackBars();
    appendDagLog('SYS', 'Triggered parallel DAG execution for commit a94f21c across 4 tracks', 'system');

    const rates = { A: 5.8, B: 7.4, C: 13.5, D: 3.9 };
    const start = performance.now();
    const policyOk = !SDLC.policy || !SDLC.policy.getLastResult() || SDLC.policy.getLastResult().allow;

    const timer = setInterval(() => {
      elapsedSec = (performance.now() - start) / 1000 * 3.2; // accelerated sim clock
      let allDone = true;

      TRACKS.forEach((t) => {
        if (t.progress < 100) {
          allDone = false;
          t.progress = Math.min(100, t.progress + rates[t.id] + Math.random() * 4);
          t.duration = `${elapsedSec.toFixed(1)}s`;
          if (t.progress >= 100) {
            if (t.id === 'C' && !policyOk) {
              t.status = 'FAIL';
              appendDagLog(t.id, `${t.name} DENIED by OPA Policy-as-Code (${t.duration})`, 'error');
            } else {
              t.status = 'PASS';
              appendDagLog(t.id, `${t.name} completed (${t.duration}) — 0 failures`, 'success');
            }
          }
        }
      });

      renderTrackBars();
      updateLatencyHUD();

      if (allDone) {
        clearInterval(timer);
        isRunning = false;
        SDLC.state.feedbackLatencySec = Number(elapsedSec.toFixed(1));
        SDLC.simulation.recompute();
        const hasFailure = TRACKS.some((t) => t.status === 'FAIL');
        if (hasFailure) {
          appendDagLog('SYS', `Outcome Function f(S) -> BLOCKED by Track C policy gate (${elapsedSec.toFixed(1)}s)`, 'error');
          SDLC.stubs.notifications.notify(`DAG Blocked by OPA Gate in ${elapsedSec.toFixed(1)}s`, 'error');
        } else {
          appendDagLog('SYS', `Outcome Function f(S) -> VALIDATED in ${elapsedSec.toFixed(1)}s (sub-minute SLA met)`, 'success');
          SDLC.stubs.notifications.notify(`DAG Run Passed in ${elapsedSec.toFixed(1)}s`, 'success');
        }
      }
    }, 180);
  }

  function drawDagCanvas() {
    if (!dagCanvas || !dagCtx) return;
    const rect = dagCanvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      requestAnimationFrame(drawDagCanvas);
      return;
    }

    const dpr = window.devicePixelRatio || 1;
    if (dagCanvas.width !== Math.round(rect.width * dpr) || dagCanvas.height !== Math.round(rect.height * dpr)) {
      dagCanvas.width = Math.round(rect.width * dpr);
      dagCanvas.height = Math.round(rect.height * dpr);
    }

    const ctx = dagCtx;
    ctx.save();
    ctx.scale(dpr, dpr);
    const w = rect.width;
    const h = rect.height;
    ctx.clearRect(0, 0, w, h);

    dashOffset = (dashOffset - 0.8) % 24;

    const anyFailed = TRACKS.some((t) => t.status === 'FAIL');
    const sinkColor = anyFailed ? '#EF4444' : '#10B981';
    const srcNode = { x: w * 0.11, y: h * 0.50, title: 'Commit S', sub: 'a94f21c', color: '#E2E8F0' };
    const sinkNode = { x: w * 0.89, y: h * 0.50, title: 'Outcome f(S)', sub: anyFailed ? 'BLOCKED' : 'IDE SSE', color: sinkColor };

    const trackNodes = TRACKS.map((t, idx) => ({
      track: t,
      x: w * 0.50,
      y: h * (0.16 + idx * 0.225),
      w: Math.min(250, w * 0.34),
      h: 44
    }));

    // Draw edges from source -> tracks -> sink
    trackNodes.forEach((tn) => {
      const leftX = tn.x - tn.w / 2;
      const rightX = tn.x + tn.w / 2;

      // Source to Track
      ctx.beginPath();
      ctx.moveTo(srcNode.x + 48, srcNode.y);
      ctx.bezierCurveTo(srcNode.x + 120, srcNode.y, leftX - 70, tn.y, leftX, tn.y);
      ctx.strokeStyle = tn.track.color + '99';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.lineDashOffset = dashOffset;
      ctx.stroke();

      // Track to Sink
      ctx.beginPath();
      ctx.moveTo(rightX, tn.y);
      ctx.bezierCurveTo(rightX + 70, tn.y, sinkNode.x - 120, sinkNode.y, sinkNode.x - 52, sinkNode.y);
      ctx.strokeStyle = tn.track.status === 'PASS' ? '#10B981aa' : tn.track.color + '88';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);
    });

    // Helper for rounded rect
    function roundRect(x, y, rw, rh, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + rw - r, y);
      ctx.quadraticCurveTo(x + rw, y, x + rw, y + r);
      ctx.lineTo(x + rw, y + rh - r);
      ctx.quadraticCurveTo(x + rw, y + rh, x + rw - r, y + rh);
      ctx.lineTo(x + r, y + rh);
      ctx.quadraticCurveTo(x, y + rh, x, y + rh - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
    }

    // Draw Source Node
    roundRect(srcNode.x - 48, srcNode.y - 26, 96, 52, 10);
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = '600 12px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(srcNode.title, srcNode.x, srcNode.y - 5);
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.fillText(srcNode.sub, srcNode.x, srcNode.y + 13);

    // Draw Track Nodes
    trackNodes.forEach((tn) => {
      const rx = tn.x - tn.w / 2;
      const ry = tn.y - tn.h / 2;
      roundRect(rx, ry, tn.w, tn.h, 10);
      ctx.fillStyle = 'rgba(10, 12, 28, 0.92)';
      ctx.fill();
      ctx.strokeStyle = tn.track.color;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Progress fill inside node
      const fillW = (tn.w - 4) * (tn.track.progress / 100);
      if (fillW > 2) {
        ctx.fillStyle = tn.track.color + '22';
        ctx.fillRect(rx + 2, ry + 2, fillW, tn.h - 4);
      }

      ctx.fillStyle = '#fff';
      ctx.font = '600 12px Inter, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(tn.track.name, rx + 12, tn.y - 4);

      ctx.fillStyle = tn.track.color;
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.fillText(`${tn.track.status} · ${Math.round(tn.track.progress)}%`, rx + 12, tn.y + 12);
    });

    // Draw Sink Node
    roundRect(sinkNode.x - 52, sinkNode.y - 26, 104, 52, 10);
    ctx.fillStyle = anyFailed ? 'rgba(239, 68, 68, 0.14)' : 'rgba(16, 185, 129, 0.14)';
    ctx.fill();
    ctx.strokeStyle = sinkNode.color;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = '600 12px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(sinkNode.title, sinkNode.x, sinkNode.y - 5);
    ctx.fillStyle = anyFailed ? '#f87171' : '#34d399';
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.fillText(sinkNode.sub, sinkNode.x, sinkNode.y + 13);

    ctx.restore();
    requestAnimationFrame(drawDagCanvas);
  }

  SDLC.dag = {
    init() {
      renderTrackBars();
      updateLatencyHUD();

      const btn = document.getElementById('btn-run-dag');
      if (btn) btn.addEventListener('click', runDagPipeline);

      dagCanvas = document.getElementById('dag-canvas');
      if (dagCanvas) {
        dagCtx = dagCanvas.getContext('2d');
        requestAnimationFrame(drawDagCanvas);
      }

      appendDagLog('A', 'AST unit + 2,500 fast-check property tests passed (11.2s)', 'success');
      appendDagLog('B', 'OpenAPI 3.1 & gRPC proto contract compatibility verified', 'success');
      appendDagLog('C', 'OPA evaluated 4 Rego guardrail bundles (2.4s)', 'success');
      appendDagLog('D', 'Firecracker MicroVM pool warmed (128ms) & integration suite passed', 'success');
    }
  };
})(window);
