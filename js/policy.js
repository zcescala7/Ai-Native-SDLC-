/**
 * Module 4: Policy-as-Code (PaC) & OPA Governance Layer
 * Syntax-highlighted Rego viewer, interactive evaluator, 4 policy gates,
 * ratcheting brownfield technical debt ledger, and live decision log.
 */
(function (global) {
  'use strict';

  const SDLC = (global.SDLC = global.SDLC || {});

  let activePolicyId = 'tenant_isolation';
  let evalState = {
    coveragePct: 91.4,
    tenantScoped: true,
    secretString: '',
    netDebtDelta: -6
  };

  function escapeHtml(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function highlightRego(code) {
    const tokenRe = /(#[^\n]*)|("[^"\n]*")|\b(package|import|default|some|in|not|true|false)\b|\b(count|sprintf|regex\.match|time\.now_ns)\b|\b(\d+(?:\.\d+)?)\b/g;
    return escapeHtml(code).replace(tokenRe, (match, cmt, str, kw, fn, num) => {
      if (cmt) return `<span class="cmt">${cmt}</span>`;
      if (str) return `<span class="str">${str}</span>`;
      if (kw)  return `<span class="kw">${kw}</span>`;
      if (fn)  return `<span class="fn">${fn}</span>`;
      if (num) return `<span class="num">${num}</span>`;
      return match;
    });
  }

  function renderPolicyTabs() {
    const container = document.getElementById('opa-rule-tabs');
    if (!container) return;
    const policies = SDLC.stubs.opa.getPolicies();

    container.innerHTML = policies
      .map((p) => `
        <button class="pill-tab ${p.id === activePolicyId ? 'active' : ''}" data-policy-id="${p.id}">
          ${p.filename}
        </button>
      `)
      .join('');

    container.querySelectorAll('.pill-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        activePolicyId = btn.getAttribute('data-policy-id');
        renderPolicyTabs();
        renderRegoViewer();
      });
    });
  }

  function renderRegoViewer() {
    const policy = SDLC.stubs.opa.getPolicy(activePolicyId);
    const fnameEl = document.getElementById('opa-rego-filename');
    const codeEl = document.getElementById('opa-rego-code');
    if (fnameEl) fnameEl.textContent = `${policy.filename} — ${policy.title}`;
    if (codeEl) codeEl.innerHTML = highlightRego(policy.code);
  }

  function renderDecisionLog() {
    const container = document.getElementById('opa-decision-log');
    if (!container) return;
    const logs = SDLC.stubs.opa.getDecisionLog();

    container.innerHTML = logs
      .map((d) => `
        <div class="decision-item">
          <span class="decision-item__verdict ${d.verdict === 'ALLOW' ? 'allow' : 'deny'}">${d.verdict}</span>
          <span class="decision-item__rule">${d.rule} · <span style="color:var(--text-muted);">${d.target}</span></span>
          <span class="decision-item__time">${d.latencyMs}ms · ${d.time}</span>
        </div>
      `)
      .join('');
  }

  function renderDebtLedger() {
    const tbody = document.getElementById('debt-ledger-body');
    if (!tbody) return;
    const rows = SDLC.stubs.github.getDebtLedger();

    tbody.innerHTML = rows
      .map((r) => {
        const badgeCls = r.status === 'OVERRIDE_AUDIT' ? 'badge--red' : r.status === 'RETIRING' ? 'badge--green' : 'badge--amber';
        return `
          <tr>
            <td style="color:var(--text-primary);font-weight:600;">${r.id}</td>
            <td>${r.module}</td>
            <td>${r.owner}</td>
            <td>${r.debtPts} pts</td>
            <td style="color:var(--cyan);">${r.ratchetTarget}</td>
            <td><span class="badge ${badgeCls}">${r.status}</span></td>
            <td>${r.expires}</td>
          </tr>
        `;
      })
      .join('');
  }

  let lastEvalResult = null;

  function runEvaluation() {
    const minCov = SDLC.state.theta.minCoveragePct;
    const res = SDLC.stubs.opa.evaluateInput({
      ...evalState,
      minCoveragePct: minCov,
      compliance: SDLC.state.theta.compliance
    });
    lastEvalResult = res;

    const covTitle = document.getElementById('gate-coverage-title');
    if (covTitle) covTitle.textContent = `📊 Coverage Gate (≥${minCov}%)`;

    const mapGate = (key, resId, detId) => {
      const g = res.gates[key];
      const rEl = document.getElementById(resId);
      const dEl = document.getElementById(detId);
      if (rEl) {
        rEl.textContent = g.pass ? 'PASS' : 'DENY';
        rEl.className = `policy-gate__result ${g.pass ? 'pass' : 'fail'}`;
      }
      if (dEl) dEl.textContent = g.detail;
    };

    mapGate('tenant_isolation', 'gate-tenant-result', 'gate-tenant-detail');
    mapGate('quality_gates', 'gate-coverage-result', 'gate-coverage-detail');
    mapGate('credential_scan', 'gate-secret-result', 'gate-secret-detail');
    mapGate('brownfield_waiver', 'gate-waiver-result', 'gate-waiver-detail');

    const covBar = document.getElementById('gate-coverage-bar');
    if (covBar) {
      const clamped = Math.max(0, Math.min(100, evalState.coveragePct));
      covBar.style.width = `${clamped}%`;
      covBar.className = `gauge-fill ${evalState.coveragePct >= minCov ? 'green' : 'red'}`;
    }

    renderDecisionLog();
    SDLC.bus.emit('opa:evaluated', res);
    return res;
  }

  function bindEvaluatorInputs() {
    const covInput = document.getElementById('opa-eval-coverage');
    if (covInput) {
      covInput.value = evalState.coveragePct;
      covInput.addEventListener('input', (e) => {
        evalState.coveragePct = Number(e.target.value);
        runEvaluation();
      });
    }

    const tenantToggle = document.getElementById('opa-eval-tenant');
    if (tenantToggle) {
      tenantToggle.classList.toggle('on', evalState.tenantScoped);
      tenantToggle.addEventListener('click', () => {
        evalState.tenantScoped = !evalState.tenantScoped;
        tenantToggle.classList.toggle('on', evalState.tenantScoped);
        runEvaluation();
      });
    }

    const secretInput = document.getElementById('opa-eval-secret');
    if (secretInput) {
      secretInput.addEventListener('input', (e) => {
        evalState.secretString = e.target.value;
        runEvaluation();
      });
    }

    const debtInput = document.getElementById('opa-eval-debt');
    if (debtInput) {
      debtInput.value = evalState.netDebtDelta;
      debtInput.addEventListener('input', (e) => {
        evalState.netDebtDelta = Number(e.target.value);
        runEvaluation();
      });
    }

    const evalBtn = document.getElementById('btn-opa-evaluate');
    if (evalBtn) {
      evalBtn.addEventListener('click', () => {
        const res = runEvaluation();
        SDLC.stubs.notifications.notify(
          res.allow ? 'OPA Evaluation: ALLOW (4/4 guardrails passed)' : 'OPA Evaluation: DENY (policy violation caught)',
          res.allow ? 'success' : 'error'
        );
      });
    }
  }

  SDLC.policy = {
    init() {
      renderPolicyTabs();
      renderRegoViewer();
      bindEvaluatorInputs();
      renderDebtLedger();
      runEvaluation();

      SDLC.bus.on('debt:updated', renderDebtLedger);
      SDLC.bus.on('theta:changed', () => runEvaluation());
      SDLC.bus.on('theta:committed', () => runEvaluation());
      SDLC.bus.on('incident:synthesized', ({ newPolicy }) => {
        if (newPolicy) activePolicyId = newPolicy.id;
        renderPolicyTabs();
        renderRegoViewer();
        renderDecisionLog();
      });
    },
    refreshLedger: renderDebtLedger,
    evaluateCurrent: runEvaluation,
    getLastResult: () => lastEvalResult
  };
})(window);
