/**
 * OPA (Open Policy Agent) Integration Stub
 * ---------------------------------------------------------------------------
 * Production Integration Point:
 * Replace simulated evaluation calls with fetch() requests to your OPA REST API:
 *   POST https://opa.internal.corp/v1/data/sdlc/guardrails/allow
 *   PUT  https://opa.internal.corp/v1/policies/<policy_id>
 */
(function (global) {
  'use strict';

  const SDLC = (global.SDLC = global.SDLC || {});
  SDLC.stubs = SDLC.stubs || {};

  const INITIAL_POLICIES = {
    tenant_isolation: {
      id: 'tenant_isolation',
      filename: 'tenant_isolation.rego',
      title: 'Multi-Tenant Data Isolation',
      description: 'Enforces mandatory tenant_id predicate on every SQL/ORM query AST node.',
      code: `package sdlc.guardrails.tenant_isolation

import future.keywords.in

default allow = false

# Require tenant_id filter in every parsed query AST
allow {
  count(violations) == 0
}

violations[msg] {
  some query in input.ast.queries
  not has_tenant_predicate(query)
  msg := sprintf("Query AST node '%s' missing mandatory tenant_id scope", [query.id])
}

has_tenant_predicate(query) {
  some filter in query.where_clauses
  filter.column == "tenant_id"
  filter.operator == "="
  filter.bound == true
}`
    },
    quality_gates: {
      id: 'quality_gates',
      filename: 'quality_gates.rego',
      title: 'Differential Coverage & Complexity Gate',
      description: 'Requires >= 85% line coverage on new code diffs and bounded cyclomatic complexity.',
      code: `package sdlc.guardrails.quality_gates

default allow = false

min_diff_coverage := 85.0
max_cyclomatic := 15

allow {
  input.diff.line_coverage_pct >= min_diff_coverage
  count(complex_functions) == 0
}

complex_functions[fn.name] {
  some fn in input.ast.functions
  fn.cyclomatic_complexity > max_cyclomatic
}`
    },
    credential_scan: {
      id: 'credential_scan',
      filename: 'credential_scan.rego',
      title: 'Zero-Tolerance Credential Guard',
      description: 'Blocks commits containing private keys, AWS tokens, JWT secrets, or high-entropy strings.',
      code: `package sdlc.guardrails.credential_scan

import future.keywords.in

default allow = true

secret_patterns := [
  "-----BEGIN (RSA|EC|OPENSSH) PRIVATE KEY-----",
  "AKIA[0-9A-Z]{16}",
  "ghp_[A-Za-z0-9_]{36}",
  "xox[baprs]-[0-9a-zA-Z-]{10,48}"
]

deny[msg] {
  some file in input.diff.files
  some pattern in secret_patterns
  regex.match(pattern, file.added_lines)
  msg := sprintf("Exposed secret matched pattern '%s' in %s", [pattern, file.path])
}`
    },
    brownfield_waiver: {
      id: 'brownfield_waiver',
      filename: 'brownfield_waiver.rego',
      title: 'Differential Baseline (Ratcheting Ledger)',
      description: 'Permits legacy monolith waivers only if net technical debt score strictly decreases.',
      code: `package sdlc.guardrails.brownfield_waiver

default allow = false

# Ratchet rule: new debt cannot exceed retired legacy debt
allow {
  input.waiver.id in data.tech_debt_ledger.active_waivers
  input.waiver.expires_epoch > time.now_ns()
  input.diff.net_debt_delta <= 0
}`
    }
  };

  class OPAStub {
    constructor() {
      this.mode = 'SIMULATED_STUB';
      this.endpoint = 'https://opa.internal.corp/v1/data/sdlc';
      this.policies = JSON.parse(JSON.stringify(INITIAL_POLICIES));
      this.decisions = [
        { id: 'dec-904', verdict: 'ALLOW', rule: 'sdlc.guardrails.tenant_isolation', target: 'orders_repo.ts:L42', latencyMs: 3.2, time: '12:30:14' },
        { id: 'dec-903', verdict: 'ALLOW', rule: 'sdlc.guardrails.quality_gates', target: 'diff #4812 (91.4% cov)', latencyMs: 4.1, time: '12:29:58' },
        { id: 'dec-902', verdict: 'DENY',  rule: 'sdlc.guardrails.credential_scan', target: 'legacy-adapter.env:L8', latencyMs: 1.8, time: '12:28:41' },
        { id: 'dec-901', verdict: 'ALLOW', rule: 'sdlc.guardrails.brownfield_waiver', target: 'WVR-104 (net -14 LOC debt)', latencyMs: 2.6, time: '12:27:19' }
      ];
    }

    getPolicies() {
      return Object.values(this.policies);
    }

    getPolicy(id) {
      return this.policies[id] || this.policies.tenant_isolation;
    }

    getDecisionLog() {
      return this.decisions.slice(0, 15);
    }

    evaluateInput({ coveragePct = 91.4, minCoveragePct = 85, tenantScoped = true, secretString = '', netDebtDelta = -6, compliance = {} }) {
      const secretRegex = /(-----BEGIN (RSA|EC|OPENSSH) PRIVATE KEY-----|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9_]{36}|xox[baprs]-[0-9a-zA-Z-]{10,48}|sk_live_[0-9a-zA-Z]{24})/;
      const secretHit = secretRegex.test(secretString);

      const gates = {
        tenant_isolation: {
          pass: tenantScoped,
          detail: tenantScoped
            ? '14/14 query ASTs contain bound tenant_id predicate'
            : 'VIOLATION: Query AST node q_billing_export missing tenant_id filter'
        },
        quality_gates: {
          pass: coveragePct >= minCoveragePct,
          value: coveragePct,
          detail: coveragePct >= minCoveragePct
            ? `${coveragePct.toFixed(1)}% diff coverage (threshold >= ${minCoveragePct.toFixed(1)}%)`
            : `${coveragePct.toFixed(1)}% diff coverage — below ${minCoveragePct.toFixed(1)}% gate`
        },
        credential_scan: {
          pass: !secretHit,
          detail: secretHit
            ? 'BLOCKED: Credential pattern detected in proposed strategy diff'
            : '0 exposed keys, tokens, or high-entropy secrets across 38 files'
        },
        brownfield_waiver: {
          pass: netDebtDelta <= 0,
          detail: netDebtDelta <= 0
            ? `Ratchet OK: net technical debt delta ${netDebtDelta} pts`
            : `DENIED: Net technical debt increased (+${netDebtDelta} pts)`
        }
      };

      const now = new Date();
      const time = now.toTimeString().slice(0, 8);
      const allowAll = Object.values(gates).every((g) => g.pass);

      this.decisions.unshift({
        id: `dec-${Math.floor(910 + Math.random() * 89)}`,
        verdict: allowAll ? 'ALLOW' : 'DENY',
        rule: allowAll ? 'sdlc.guardrails.* (all 4 gates)' : 'sdlc.guardrails.policy_violation',
        target: `eval@${compliance.soc2 ? 'SOC2+' : ''}profile`,
        latencyMs: Number((1.5 + Math.random() * 3.5).toFixed(1)),
        time
      });
      if (this.decisions.length > 20) this.decisions.pop();

      return { allow: allowAll, gates, evaluatedAt: time };
    }

    pushGeneratedRule(incidentName, ruleName) {
      const id = `auto_${Date.now()}`;
      this.policies[id] = {
        id,
        filename: `${ruleName}.rego`,
        title: `Auto-Synthesized: ${incidentName}`,
        description: 'Generated automatically by SecOps Agent (i4) from production telemetry feedback.',
        code: `package sdlc.guardrails.${ruleName}

# Auto-synthesized from incident: ${incidentName}
default allow = false

allow {
  input.runtime.circuit_breaker_enabled == true
  input.ast.rate_limit_annotated == true
  not input.payload.unbounded_fanout
}`
      };
      const time = new Date().toTimeString().slice(0, 8);
      this.decisions.unshift({
        id: `dec-${Math.floor(910 + Math.random() * 89)}`,
        verdict: 'ALLOW',
        rule: `sdlc.guardrails.${ruleName}`,
        target: 'Synthesized & verified against regression suite',
        latencyMs: 2.1,
        time
      });
      return this.policies[id];
    }
  }

  SDLC.stubs.opa = new OPAStub();
})(window);
