/**
 * Module 2: Multi-Agent AI Swarm (i1 - i5) & Human Oversight (i6)
 * Manages agent state machines, streaming typewriter logs, sidebar roster,
 * and live canvas collaboration graph.
 */
(function (global) {
  'use strict';

  const SDLC = (global.SDLC = global.SDLC || {});

  const AGENTS = [
    {
      id: 'i1',
      name: 'Architect Agent',
      short: 'i1',
      role: 'AST & Anti-Corruption Blueprints',
      color: '#3B82F6',
      bg: 'linear-gradient(135deg, #2563EB, #1D4ED8)',
      status: 'active',
      confidence: 96,
      task: 'Generating anti-corruption adapter for legacy billing SOAP bridge',
      logs: [
        { type: 'system', msg: 'Ingested θ compliance vector (SOC2+HIPAA+GDPR)' },
        { type: 'info',   msg: 'Parsed 412 AST nodes in monolith/billing-core' },
        { type: 'success', msg: 'Emitted ACL interface contract v3.2 -> i2' }
      ],
      sampleFeed: [
        { type: 'info', msg: 'Scanning dependency graph for cyclic module imports...' },
        { type: 'success', msg: 'Boundary adapter validated: 0 leaking domain entities' },
        { type: 'system', msg: 'Dispatched schema blueprint to Coder Agent (i2)' }
      ]
    },
    {
      id: 'i2',
      name: 'Coder Agent',
      short: 'i2',
      role: 'Production Code & Expand-Contract',
      color: '#8B5CF6',
      bg: 'linear-gradient(135deg, #7C3AED, #6D28D9)',
      status: 'busy',
      confidence: 94,
      task: 'Synthesizing expand-and-contract migration V42__tenant_ledger.sql',
      logs: [
        { type: 'info', msg: 'Received ACL spec v3.2 from Architect (i1)' },
        { type: 'info', msg: 'Writing dual-write trigger for zero-downtime column backfill' },
        { type: 'success', msg: 'Pushed strategy commit a94f21c to DAG runner' }
      ],
      sampleFeed: [
        { type: 'info', msg: 'Collaborating with IDE LSP session #884 (diff +64/-18 LOC)' },
        { type: 'success', msg: 'Expand-contract phase 1 migration verified idempotent' },
        { type: 'info', msg: 'Streaming TypeScript repository bindings to i3' }
      ]
    },
    {
      id: 'i3',
      name: 'QA / Testing Agent',
      short: 'i3',
      role: 'Property-Based & Contract Suites',
      color: '#06B6D4',
      bg: 'linear-gradient(135deg, #0891B2, #0E7490)',
      status: 'active',
      confidence: 98,
      task: 'Running 2,500 Hypothesis/fast-check fuzz permutations on Track A',
      logs: [
        { type: 'info', msg: 'Generated 48 unit + 12 property invariants for commit a94f21c' },
        { type: 'success', msg: 'Self-healed 3 brittle mock fixtures after DTO refactor' },
        { type: 'success', msg: 'Diff line coverage: 91.4% (exceeds 85% gate)' }
      ],
      sampleFeed: [
        { type: 'info', msg: 'Fuzzing currency rounding invariants (fast-check seed 0x91e)...' },
        { type: 'success', msg: 'OpenAPI 3.1 + gRPC proto contract compatibility: 100%' },
        { type: 'system', msg: 'Signaled Track A/B PASS to Outcome Function f(S)' }
      ]
    },
    {
      id: 'i4',
      name: 'SecOps & Compliance',
      short: 'i4',
      role: 'SAST/DAST & OPA Rego Enforcement',
      color: '#F59E0B',
      bg: 'linear-gradient(135deg, #D97706, #B45309)',
      status: 'active',
      confidence: 99,
      task: 'Evaluating tenant_id AST predicates & zero-secret regex gates',
      logs: [
        { type: 'info', msg: 'Evaluated 14 query ASTs against tenant_isolation.rego' },
        { type: 'success', msg: 'Zero secrets matched in diff a94f21c' },
        { type: 'warn', msg: 'Monitoring brownfield waiver WVR-104 (expires 14d)' }
      ],
      sampleFeed: [
        { type: 'info', msg: 'Running SAST taint trace on GraphQL resolver inputs...' },
        { type: 'success', msg: 'OPA decision ALLOW (2.3ms) across 4 guardrail packages' },
        { type: 'system', msg: 'Verifying HIPAA encryption-at-rest annotations' }
      ]
    },
    {
      id: 'i5',
      name: 'SRE Agent',
      short: 'i5',
      role: 'MicroVMs, Canaries & Circuit Breakers',
      color: '#10B981',
      bg: 'linear-gradient(135deg, #059669, #047857)',
      status: 'active',
      confidence: 97,
      task: 'Supervising 20% canary rollout on prod/core-api-v4',
      logs: [
        { type: 'system', msg: 'Provisioned 12 Firecracker MicroVMs in 128ms' },
        { type: 'info', msg: 'Canary p99 latency 41ms vs 39ms baseline (within budget)' },
        { type: 'success', msg: 'Circuit breaker CLOSED — zero-downtime SLA healthy' }
      ],
      sampleFeed: [
        { type: 'info', msg: 'Scraping Prometheus canary telemetry (error rate 0.07%)...' },
        { type: 'success', msg: 'Ephemeral Track D sandbox torn down cleanly' },
        { type: 'system', msg: 'Confirming automated rollback readiness (<50ms)' }
      ]
    }
  ];

  const COLLAB_LINKS = [
    ['i1', 'i2'],
    ['i2', 'i3'],
    ['i2', 'i4'],
    ['i3', 'i5'],
    ['i4', 'i5'],
    ['i4', 'i6'],
    ['i5', 'i6']
  ];

  let selectedAgentId = 'i1';
  let activePackets = [];
  let collabCtx = null;
  let collabCanvas = null;

  function timeNow() {
    return new Date().toTimeString().slice(0, 8);
  }

  function renderSidebar() {
    const container = document.getElementById('sidebar-agent-roster');
    if (!container) return;

    container.innerHTML = AGENTS.map((a) => `
      <div class="agent-card ${a.id === selectedAgentId ? 'selected active-agent' : ''}" data-agent-id="${a.id}">
        <div class="agent-card__top">
          <div class="agent-avatar">
            <div class="agent-avatar__ring ${a.status}"></div>
            <div class="agent-avatar__inner" style="background: ${a.bg};">${a.short}</div>
          </div>
          <div class="agent-info">
            <div class="agent-info__name">${a.name}</div>
            <div class="agent-info__role">${a.role}</div>
          </div>
          <span class="agent-status-badge ${a.status}">${a.status}</span>
        </div>
        <div class="agent-card__task" title="${a.task}">${a.task}</div>
        <div class="confidence-bar">
          <div class="confidence-bar__track">
            <div class="confidence-bar__fill" style="width: ${a.confidence}%; background: ${a.color};"></div>
          </div>
        </div>
      </div>
    `).join('');

    container.querySelectorAll('.agent-card').forEach((card) => {
      card.addEventListener('click', () => {
        selectedAgentId = card.getAttribute('data-agent-id');
        renderSidebar();
        highlightSwarmCard(selectedAgentId);
      });
    });
  }

  function highlightSwarmCard(id) {
    document.querySelectorAll('#swarm-cards-grid .card').forEach((el) => {
      el.classList.toggle('card--glow-blue', el.getAttribute('data-swarm-card') === id);
    });
  }

  function renderSwarmGrid() {
    const grid = document.getElementById('swarm-cards-grid');
    if (!grid) return;

    grid.innerHTML = AGENTS.map((a) => `
      <div class="card hover-lift" data-swarm-card="${a.id}" style="border-color: ${a.color}33;">
        <div class="card__header">
          <div style="display:flex;align-items:center;gap:12px;">
            <div class="agent-avatar">
              <div class="agent-avatar__ring ${a.status}"></div>
              <div class="agent-avatar__inner" style="background:${a.bg};">${a.short}</div>
            </div>
            <div>
              <div class="card__title">${a.name} <span class="badge badge--muted">${a.id}</span></div>
              <div class="card__subtitle">${a.role}</div>
            </div>
          </div>
          <span class="agent-status-badge ${a.status}">${a.status}</span>
        </div>

        <div class="gauge-wrap" style="margin-bottom:12px;">
          <div class="gauge-label-row">
            <span class="gauge-label">Strategic Confidence &amp; Utilization</span>
            <span class="gauge-value" id="swarm-conf-val-${a.id}" style="color:${a.color};">${a.confidence}%</span>
          </div>
          <div class="gauge-track">
            <div class="gauge-fill" id="swarm-conf-bar-${a.id}" style="width:${a.confidence}%; background:${a.color};"></div>
          </div>
        </div>

        <div style="font-size:11px;color:var(--text-secondary);margin-bottom:10px;font-family:var(--font-mono);">
          ▸ ${a.task}
        </div>

        <div class="log-stream eng-only" id="agent-log-${a.id}">
          ${a.logs.map((l) => `
            <div class="log-line">
              <span class="log-line__time">${l.time || '12:30:00'}</span>
              <span class="log-line__msg ${l.type}">${l.msg}</span>
            </div>
          `).join('')}
        </div>
      </div>
    `).join('');
  }

  function appendAgentLog(agentId, type, msg) {
    const agent = AGENTS.find((a) => a.id === agentId);
    if (!agent) return;
    const t = timeNow();
    agent.logs.push({ time: t, type, msg });
    if (agent.logs.length > 8) agent.logs.shift();

    const logEl = document.getElementById(`agent-log-${agentId}`);
    if (!logEl) return;
    const line = document.createElement('div');
    line.className = 'log-line';
    line.innerHTML = `<span class="log-line__time">${t}</span><span class="log-line__msg ${type}">${msg}</span>`;
    logEl.appendChild(line);
    while (logEl.children.length > 8) {
      logEl.removeChild(logEl.firstChild);
    }
    logEl.scrollTop = logEl.scrollHeight;
  }

  function spawnCollabPacket() {
    const link = COLLAB_LINKS[Math.floor(Math.random() * COLLAB_LINKS.length)];
    activePackets.push({
      from: link[0],
      to: link[1],
      progress: 0,
      speed: 0.016 + Math.random() * 0.012
    });
    if (activePackets.length > 7) activePackets.shift();
  }

  function drawCollabGraph() {
    if (!collabCanvas || !collabCtx) return;
    const rect = collabCanvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      requestAnimationFrame(drawCollabGraph);
      return;
    }
    const dpr = window.devicePixelRatio || 1;
    if (collabCanvas.width !== Math.round(rect.width * dpr) || collabCanvas.height !== Math.round(rect.height * dpr)) {
      collabCanvas.width = Math.round(rect.width * dpr);
      collabCanvas.height = Math.round(rect.height * dpr);
    }

    const ctx = collabCtx;
    ctx.save();
    ctx.scale(dpr, dpr);
    const w = rect.width;
    const h = rect.height;
    ctx.clearRect(0, 0, w, h);

    const nodes = {
      i1: { x: w * 0.14, y: h * 0.30, label: 'i1 Architect', color: '#3B82F6' },
      i2: { x: w * 0.36, y: h * 0.28, label: 'i2 Coder',     color: '#8B5CF6' },
      i3: { x: w * 0.58, y: h * 0.24, label: 'i3 QA/Test',   color: '#06B6D4' },
      i4: { x: w * 0.50, y: h * 0.72, label: 'i4 SecOps',    color: '#F59E0B' },
      i5: { x: w * 0.76, y: h * 0.52, label: 'i5 SRE',       color: '#10B981' },
      i6: { x: w * 0.90, y: h * 0.78, label: 'i6 Human',     color: '#F43F5E' }
    };

    // Draw edges
    COLLAB_LINKS.forEach(([a, b]) => {
      const n1 = nodes[a];
      const n2 = nodes[b];
      ctx.beginPath();
      ctx.moveTo(n1.x, n1.y);
      ctx.lineTo(n2.x, n2.y);
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    });

    // Update & draw animated packets
    for (let i = activePackets.length - 1; i >= 0; i--) {
      const p = activePackets[i];
      p.progress += p.speed;
      if (p.progress >= 1) {
        activePackets.splice(i, 1);
        continue;
      }
      const n1 = nodes[p.from];
      const n2 = nodes[p.to];
      const px = n1.x + (n2.x - n1.x) * p.progress;
      const py = n1.y + (n2.y - n1.y) * p.progress;
      ctx.beginPath();
      ctx.arc(px, py, 4, 0, Math.PI * 2);
      ctx.fillStyle = n1.color;
      ctx.shadowColor = n1.color;
      ctx.shadowBlur = 10;
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    // Draw nodes
    Object.entries(nodes).forEach(([id, n]) => {
      ctx.beginPath();
      ctx.arc(n.x, n.y, 18, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(10, 12, 28, 0.9)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = n.color;
      ctx.stroke();

      ctx.fillStyle = '#fff';
      ctx.font = '700 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(id, n.x, n.y);

      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.font = '500 11px Inter, sans-serif';
      ctx.fillText(n.label.split(' ')[1], n.x, n.y + 28);
    });

    ctx.restore();
    requestAnimationFrame(drawCollabGraph);
  }

  SDLC.agents = {
    list: AGENTS,
    init() {
      renderSidebar();
      renderSwarmGrid();

      collabCanvas = document.getElementById('agent-collab-canvas');
      if (collabCanvas) {
        collabCtx = collabCanvas.getContext('2d');
        spawnCollabPacket();
        requestAnimationFrame(drawCollabGraph);
      }

      // Periodically emit realistic swarm log updates and collab packets
      setInterval(() => {
        const agent = AGENTS[Math.floor(Math.random() * AGENTS.length)];
        const entry = agent.sampleFeed[Math.floor(Math.random() * agent.sampleFeed.length)];
        appendAgentLog(agent.id, entry.type, entry.msg);
        agent.confidence = Math.min(99, Math.max(91, agent.confidence + (Math.random() > 0.5 ? 1 : -1)));
        const valEl = document.getElementById(`swarm-conf-val-${agent.id}`);
        const barEl = document.getElementById(`swarm-conf-bar-${agent.id}`);
        if (valEl) valEl.textContent = `${agent.confidence}%`;
        if (barEl) barEl.style.width = `${agent.confidence}%`;
        spawnCollabPacket();
      }, 2600);

      SDLC.bus.on('player:focused', (pid) => {
        if (AGENTS.some((a) => a.id === pid)) {
          selectedAgentId = pid;
          renderSidebar();
          highlightSwarmCard(pid);
        }
      });

      SDLC.bus.on('theta:committed', (theta) => {
        const snippet = (theta && theta.intent ? theta.intent.trim() : 'default intent').slice(0, 64);
        const architect = AGENTS.find((a) => a.id === 'i1');
        if (architect) {
          architect.task = `Parsing θ: "${snippet}"`;
          renderSidebar();
          if (document.getElementById('swarm-cards-grid')) {
            renderSwarmGrid();
            highlightSwarmCard(selectedAgentId);
          }
        }
        appendAgentLog('i1', 'system', `Re-compiling AST blueprints for θ: "${snippet}"`);
        appendAgentLog('i4', 'system', 'Synced OPA Rego boundary parameters');
        spawnCollabPacket();
        spawnCollabPacket();
      });

      SDLC.bus.on('incident:synthesized', ({ ruleName }) => {
        appendAgentLog('i4', 'warn', `Synthesized new Rego guardrail: ${ruleName}`);
        appendAgentLog('i3', 'success', 'Generated permanent regression fuzz test suite');
        appendAgentLog('i5', 'success', 'Canary traffic stabilized; Nash Equilibrium restored');
      });
    },
    appendLog: appendAgentLog
  };
})(window);
