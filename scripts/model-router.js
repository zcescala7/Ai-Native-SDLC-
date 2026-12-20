#!/usr/bin/env node
'use strict';

const fs = require('node:fs');

const RULE_VERSION = '1.0.0';
const DEFAULT_CONFIG = {
  defaultRoute: 'z-ai/glm-5.3:free',
  allowPaid: false,
  routes: [
    { id: 'z-ai/glm-5.3:free', tier: 'standard', cost: 0 },
    { id: 'google/gemma-4-31b-it:free', tier: 'standard', cost: 0 },
    { id: 'openrouter/free', tier: 'standard', cost: 0 },
    { id: 'recursive/flint-v1.1:free', tier: 'standard', cost: 0 }
  ]
};

function classify(plan) {
  const text = `${plan.title || ''} ${plan.summary || ''} ${(plan.steps || []).join(' ')}`.toLowerCase();
  const highRisk = /\b(authentication|authorization|credentials?|secrets?|security|payments?|migrations?|data loss|production|cryptography|cryptographic)\b/.test(text);
  const complex = (plan.steps || []).length >= 6 || /architecture|concurrency|distributed|refactor|multiple services/.test(text);
  const contextHeavy = /repository-wide|codebase-wide|many files|cross-cutting|dependency upgrade/.test(text);
  return {
    risk: highRisk ? 'high' : 'low',
    complexity: complex ? 'high' : 'low',
    context: contextHeavy ? 'high' : 'standard',
    minimumTier: highRisk || complex || contextHeavy ? 'strong' : 'standard'
  };
}

function route(plan, config = DEFAULT_CONFIG) {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) throw new Error('Plan must be a JSON object');
  if (!Array.isArray(plan.steps)) throw new Error('Plan must include a steps array');
  if (!Array.isArray(config.routes) || !config.routes.length) throw new Error('Config must include at least one route');

  const profile = classify(plan);
  const tierRank = { standard: 0, strong: 1 };
  const eligible = config.routes.filter((candidate) =>
    candidate && typeof candidate.id === 'string' &&
    Number.isFinite(candidate.cost) && candidate.cost >= 0 &&
    tierRank[candidate.tier] >= tierRank[profile.minimumTier] &&
    (config.allowPaid === true || candidate.cost === 0)
  ).sort((a, b) => a.cost - b.cost || a.id.localeCompare(b.id));

  const selected = eligible.find((candidate) => candidate.id === config.defaultRoute) || eligible[0];
  if (!selected) {
    throw new Error(`No eligible configured route for ${profile.minimumTier} tier; add an approved route or explicitly enable paid routes`);
  }

  return {
    ruleVersion: RULE_VERSION,
    profile,
    selectedRoute: selected.id,
    cost: selected.cost,
    paid: selected.cost > 0,
    reason: `${profile.minimumTier} tier required; selected lowest-cost eligible route (${selected.id})`
  };
}

function readJson(path) {
  return JSON.parse(fs.readFileSync(path, 'utf8'));
}

if (require.main === module) {
  try {
    if (process.argv.length < 3 || process.argv.length > 4) {
      throw new Error('Usage: node scripts/model-router.js <plan.json> [router-config.json]');
    }
    const plan = readJson(process.argv[2]);
    const config = process.argv[3] ? readJson(process.argv[3]) : DEFAULT_CONFIG;
    process.stdout.write(`${JSON.stringify(route(plan, config), null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`Model routing failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = { classify, route, RULE_VERSION };
