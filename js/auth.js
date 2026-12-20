/**
 * Module 5: Strategic Human-in-the-Loop Architecture (i6)
 * Tiered autonomy, pending high-risk approvals with SLA countdown,
 * 3-of-5 cryptographic multi-sig modal, Emergency Override protocol, and Audit Trail.
 */
(function (global) {
  'use strict';

  const SDLC = (global.SDLC = global.SDLC || {});

  const SIGNERS = [
    { id: 'lead-1', name: 'Elena Rostova',  role: 'Principal Systems Architect (i6)', initials: 'ER', color: '#3B82F6' },
    { id: 'lead-2', name: 'Marcus Vance',   role: 'Staff Security Lead (i6)',         initials: 'MV', color: '#F59E0B' },
    { id: 'lead-3', name: 'Priya Nair',     role: 'VP Platform Engineering (i6)',     initials: 'PN', color: '#8B5CF6' },
    { id: 'lead-4', name: 'Devon Brooks',   role: 'Database Reliability Lead (i6)',   initials: 'DB', color: '#10B981' },
    { id: 'lead-5', name: 'Kenji Takahashi',role: 'API Governance Chair (i6)',        initials: 'KT', color: '#06B6D4' }
  ];

  const PENDING_APPROVALS = [
    {
      id: 'APR-409',
      title: 'Core Schema Expand-Contract: tenant_ledger_entries partition key migration',
      risk: 'HIGH · Schema Mutation',
      author: 'i1 (Architect) + i2 (Coder)',
      slaSeconds: 842,
      signatures: { 'lead-1': null, 'lead-2': null, 'lead-3': null, 'lead-4': null, 'lead-5': null }
    },
    {
      id: 'APR-410',
      title: 'Auth Model Update: Ed25519 JWT key rotation & OIDC claims expansion',
      risk: 'CRITICAL · Auth Boundary',
      author: 'i4 (SecOps) + i2 (Coder)',
      slaSeconds: 515,
      signatures: { 'lead-1': null, 'lead-2': null, 'lead-3': null, 'lead-4': null, 'lead-5': null }
    }
  ];

  const AUDIT_TRAIL = [
    {
      title: 'Low-risk strategy profile #4812 promoted autonomously (zero-touch)',
      meta: ['f(S) → VALIDATED', '91.4% diff cov', '26.4s SLA'],
      color: '#10B981',
      time: '12:24:11'
    },
    {
      title: 'Multi-sig 3/5 quorum reached for APR-407 (gRPC public contract v4)',
      meta: ['Signed by ER, MV, KT', 'Vault Ed25519 verified'],
      color: '#3B82F6',
      time: '11:52:04'
    },
    {
      title: 'Tech Debt Waiver WVR-118 ratcheted (-8 pts remaining)',
      meta: ['i3 (QA) + i4 (SecOps)', 'Expires in 3d'],
      color: '#F59E0B',
      time: '10:18:39'
    }
  ];

  let activeApprovalId = null;

  function formatSla(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function countSigned(apr) {
    return Object.values(apr.signatures).filter(Boolean).length;
  }

  function renderQueue() {
    const list = document.getElementById('approval-queue-list');
    const badge = document.getElementById('badge-pending-approvals');
    if (badge) badge.textContent = PENDING_APPROVALS.length;
    if (!list) return;

    if (PENDING_APPROVALS.length === 0) {
      list.innerHTML = `
        <div class="card" style="text-align:center;color:var(--text-muted);padding:24px;">
          All high-risk strategy profiles authorized. System operating in autonomous Nash Equilibrium.
        </div>
      `;
      return;
    }

    list.innerHTML = PENDING_APPROVALS.map((apr) => {
      const signed = countSigned(apr);
      return `
        <div class="approval-item" data-apr-id="${apr.id}">
          <div class="approval-item__header">
            <div>
              <div class="approval-item__title">${apr.title}</div>
              <div class="approval-item__meta" style="margin-top:4px;">
                <span class="badge badge--amber">${apr.risk}</span>
                <span>Proposed by ${apr.author}</span>
                <span class="badge badge--blue">${signed}/3 Multi-Sig</span>
              </div>
            </div>
            <div class="approval-item__sla" id="sla-timer-${apr.id}">SLA ${formatSla(apr.slaSeconds)}</div>
          </div>
          <div class="approval-item__actions">
            <button class="btn btn--primary btn--sm" data-open-multisig="${apr.id}">
              🔐 Cryptographic Multi-Sig (${signed}/3)
            </button>
          </div>
        </div>
      `;
    }).join('');

    list.querySelectorAll('[data-open-multisig]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openMultiSigModal(btn.getAttribute('data-open-multisig'));
      });
    });
  }

  function renderAuditTrail() {
    const el = document.getElementById('audit-trail-timeline');
    if (!el) return;

    el.innerHTML = AUDIT_TRAIL.map((item, idx) => `
      <div class="timeline-item">
        <div class="timeline-item__line">
          <div class="timeline-item__dot" style="border-color:${item.color};background:${item.color}33;"></div>
          ${idx < AUDIT_TRAIL.length - 1 ? '<div class="timeline-item__connector"></div>' : ''}
        </div>
        <div class="timeline-item__content">
          <div class="timeline-item__title">${item.title}</div>
          <div class="timeline-item__meta">
            <span>${item.time}</span>
            ${item.meta.map((m) => `<span>• ${m}</span>`).join('')}
          </div>
        </div>
      </div>
    `).join('');
  }

  function addAuditEntry(title, meta, color = '#3B82F6') {
    AUDIT_TRAIL.unshift({
      title,
      meta,
      color,
      time: new Date().toTimeString().slice(0, 8)
    });
    if (AUDIT_TRAIL.length > 12) AUDIT_TRAIL.pop();
    renderAuditTrail();
  }

  function openMultiSigModal(aprId) {
    activeApprovalId = aprId;
    const modal = document.getElementById('multisig-modal');
    if (!modal) return;
    renderMultiSigBody();
    modal.classList.add('open');
  }

  function closeMultiSigModal() {
    const modal = document.getElementById('multisig-modal');
    if (modal) modal.classList.remove('open');
    activeApprovalId = null;
  }

  function renderMultiSigBody() {
    const apr = PENDING_APPROVALS.find((a) => a.id === activeApprovalId);
    if (!apr) return;

    const titleEl = document.getElementById('multisig-title');
    const metaEl = document.getElementById('multisig-meta');
    const signersEl = document.getElementById('multisig-signers-list');
    const progText = document.getElementById('multisig-progress-text');
    const progBar = document.getElementById('multisig-progress-bar');
    const commitBtn = document.getElementById('btn-multisig-commit');

    const signedCount = countSigned(apr);
    if (titleEl) titleEl.textContent = `${apr.id} — Multi-Sig Authorization`;
    if (metaEl) metaEl.textContent = apr.title;
    if (progText) progText.textContent = `${signedCount} of 3 Required Signatures (5 eligible leads)`;
    if (progBar) progBar.style.width = `${Math.min(100, (signedCount / 3) * 100)}%`;
    if (commitBtn) {
      commitBtn.disabled = signedCount < 3;
      commitBtn.style.opacity = signedCount >= 3 ? '1' : '0.45';
    }

    if (signersEl) {
      signersEl.innerHTML = SIGNERS.map((s) => {
        const sig = apr.signatures[s.id];
        return `
          <div class="signer-row ${sig ? 'signed' : 'pending'}">
            <div class="signer-row__avatar" style="background:${s.color}33;color:${s.color};">${s.initials}</div>
            <div class="signer-row__info">
              <div class="signer-row__name">${s.name}</div>
              <div class="signer-row__role">${s.role}</div>
              ${sig ? `<div class="signer-row__key" style="margin-top:4px;display:inline-block;">${sig.signature}</div>` : ''}
            </div>
            ${sig
              ? `<span class="badge badge--green">✓ SIGNED</span>`
              : `<button class="btn btn--ghost btn--sm" data-sign-as="${s.id}">Sign (KMS)</button>`
            }
          </div>
        `;
      }).join('');

      signersEl.querySelectorAll('[data-sign-as]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const sid = btn.getAttribute('data-sign-as');
          apr.signatures[sid] = SDLC.stubs.vault.signPayload(sid, apr.id);
          renderMultiSigBody();
          renderQueue();
        });
      });
    }
  }

  function bindAuthControls() {
    const closeBtn = document.getElementById('btn-multisig-close');
    const multisigModal = document.getElementById('multisig-modal');
    if (closeBtn) closeBtn.addEventListener('click', closeMultiSigModal);
    if (multisigModal) {
      multisigModal.addEventListener('click', (e) => {
        if (e.target === multisigModal) closeMultiSigModal();
      });
    }

    const commitBtn = document.getElementById('btn-multisig-commit');
    if (commitBtn) {
      commitBtn.addEventListener('click', () => {
        const idx = PENDING_APPROVALS.findIndex((a) => a.id === activeApprovalId);
        if (idx === -1) return;
        const apr = PENDING_APPROVALS[idx];
        if (countSigned(apr) < 3) return;

        PENDING_APPROVALS.splice(idx, 1);
        closeMultiSigModal();
        renderQueue();
        addAuditEntry(
          `Authorized & promoted ${apr.id}: ${apr.title}`,
          ['3/3 Ed25519 Quorum', 'Zero-downtime rollout'],
          '#10B981'
        );
        SDLC.stubs.notifications.notify(`${apr.id} authorized via 3-of-5 cryptographic multi-sig`, 'success');
      });
    }

    // Emergency Override Protocol
    const emgBtn = document.getElementById('btn-emergency-override');
    const emgModal = document.getElementById('override-modal');
    const emgCancel = document.getElementById('btn-override-cancel');
    const emgConfirm = document.getElementById('btn-override-confirm');

    if (emgBtn && emgModal) {
      emgBtn.addEventListener('click', () => emgModal.classList.add('open'));
    }
    if (emgCancel && emgModal) {
      emgCancel.addEventListener('click', () => emgModal.classList.remove('open'));
    }
    if (emgModal) {
      emgModal.addEventListener('click', (e) => {
        if (e.target === emgModal) emgModal.classList.remove('open');
      });
    }
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeMultiSigModal();
        if (emgModal) emgModal.classList.remove('open');
      }
    });
    if (emgConfirm && emgModal) {
      emgConfirm.addEventListener('click', () => {
        const reasonInput = document.getElementById('override-reason-input');
        const reason = (reasonInput && reasonInput.value.trim()) || 'SEV-1 production hotfix bypass';
        const bypass = SDLC.stubs.vault.issueEmergencyBypassToken(reason);
        const ticket = SDLC.stubs.github.createTechDebtTicket({
          title: `Post-Override Audit: ${reason}`,
          module: 'emergency/override-patch',
          points: 16
        });

        emgModal.classList.remove('open');
        if (reasonInput) reasonInput.value = '';

        SDLC.bus.emit('debt:updated', ticket);
        SDLC.agents.appendLog('i4', 'warn', `Emergency bypass ${bypass.tokenId} issued — scheduled post-incident Rego audit`);
        SDLC.agents.appendLog('i5', 'warn', `Created debt ticket ${ticket.id} (72h SLA)`);
        addAuditEntry(
          `EMERGENCY OVERRIDE EXECUTED (${bypass.tokenId})`,
          [`Reason: ${reason}`, `Ticket: ${ticket.id}`, 'Audit assigned to i4 + i5'],
          '#EF4444'
        );
        SDLC.stubs.notifications.notify(`Emergency Override ${bypass.tokenId} logged — Ticket ${ticket.id} opened`, 'warn');
      });
    }
  }

  SDLC.auth = {
    init() {
      renderQueue();
      renderAuditTrail();
      bindAuthControls();

      // Countdown SLAs every second
      setInterval(() => {
        PENDING_APPROVALS.forEach((apr) => {
          if (apr.slaSeconds > 0) apr.slaSeconds -= 1;
          const el = document.getElementById(`sla-timer-${apr.id}`);
          if (el) el.textContent = `SLA ${formatSla(apr.slaSeconds)}`;
        });
      }, 1000);
    },
    addAuditEntry
  };
})(window);
