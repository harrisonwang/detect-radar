#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import config from './config.mjs';
import { createContext } from './core/fs-scope.mjs';
import { collectGitChurn, rankHotspots } from './core/hotspots.mjs';
import { buildBaselineFromResults, evaluateRule, loadBaseline, saveBaseline, tightenBaseline } from './core/ratchet.mjs';
import { printSummary } from './core/reporter.mjs';
import { runSelfTest } from './tests/self-test.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(HERE, '../..');
const RULES_DIR = path.join(HERE, 'rules');
const BASELINE_PATH = path.join(HERE, 'baseline.json');

function parseArgs(argv) {
  const opts = { scopes: [], rules: [], changedRef: null, campaignId: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--self-test') opts.selfTest = true;
    else if (arg === '--report') opts.report = true;
    else if (arg === '--hotspots') opts.hotspots = true;
    else if (arg === '--verbose') opts.verbose = true;
    else if (arg === '--update-baseline') opts.updateBaseline = true;
    else if (arg === '--tighten') opts.tighten = true;
    else if (arg === '--changed') opts.changedRef = true;
    else if (arg.startsWith('--changed=')) opts.changedRef = arg.slice('--changed='.length);
    else if (arg === '--campaign') opts.campaignId = argv[++i];
    else if (arg.startsWith('--campaign=')) opts.campaignId = arg.slice('--campaign='.length);
    else if (arg === '--scope') opts.scopes.push(argv[++i]);
    else if (arg.startsWith('--scope=')) opts.scopes.push(arg.slice('--scope='.length));
    else if (arg === '--rule') opts.rules.push(argv[++i]);
    else if (arg.startsWith('--rule=')) opts.rules.push(arg.slice('--rule='.length));
    else throw new Error(`Unknown flag: ${arg}`);
  }
  return opts;
}

function printHelp() {
  console.log(`Usage: node scripts/code-guard/cli.mjs [options]
  --changed[=ref]     Scan git changed + untracked files (default ref: HEAD)
  --campaign <id>     Run rules & scopes for campaign (1 | 2 | 3 | 4)
  --scope <path>      Restrict target files by path/prefix/glob (repeatable)
  --rule <id>         Run specific rule plugin only (repeatable)
  --report            Write JSON snapshot to ${config.reportPath}
  --hotspots          Print top debt files ranked by score * (1 + 60d commits)
  --verbose           Show tracked debt, improved, cleared, and shadow items
  --update-baseline   Record current ratchet scores into baseline.json
  --tighten           Monotonically lower/remove improved/cleared baseline scores
  --self-test         Run built-in unit tests & checker file-budget guard`);
}

async function loadRules() {
  const files = fs.readdirSync(RULES_DIR).filter((f) => f.endsWith('.mjs')).sort();
  const rules = [];
  for (const file of files) {
    const mod = await import(pathToFileURL(path.join(RULES_DIR, file)).href);
    if (!mod.meta || typeof mod.check !== 'function') {
      throw new Error(`Invalid rule plugin: ${file}`);
    }
    rules.push(mod);
  }
  return rules;
}

function selectRules(allRules, opts) {
  let selected = allRules;
  if (opts.campaignId) {
    const campaign = config.campaigns[String(opts.campaignId)];
    if (!campaign) throw new Error(`Unknown campaign id: ${opts.campaignId}`);
    const allowed = new Set(campaign.rules);
    selected = selected.filter((r) => allowed.has(r.meta.id));
  }
  if (opts.rules.length > 0) {
    const allowed = new Set(opts.rules);
    selected = selected.filter((r) => allowed.has(r.meta.id));
  }
  return selected;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) { printHelp(); return; }
  if (opts.selfTest) { runSelfTest(); return; }

  const started = Date.now();
  const allRules = await loadRules();
  const rules = selectRules(allRules, opts);
  const ctx = createContext({
    rootDir: ROOT_DIR,
    config,
    changedRef: opts.changedRef,
    campaignId: opts.campaignId,
    scopes: opts.scopes,
  });

  const baseline = loadBaseline(BASELINE_PATH);
  const results = rules.map((r) => evaluateRule(r.meta, r.check(ctx), baseline, ctx));

  if (opts.updateBaseline) {
    const restrict = ctx.isFiltered || opts.rules.length > 0 ? rules.map((r) => r.meta.id) : null;
    if (ctx.isFiltered && !opts.campaignId) {
      throw new Error('Refusing --update-baseline with narrow --changed/--scope (run full scan or --tighten instead).');
    }
    const next = buildBaselineFromResults(baseline, results, restrict);
    saveBaseline(BASELINE_PATH, next);
    console.log(`Updated ${path.relative(ROOT_DIR, BASELINE_PATH)}.`);
    printSummary({ ctx, results, elapsedMs: Date.now() - started, verbose: opts.verbose, reportOut: opts.report });
    return;
  }

  if (opts.tighten) {
    const { next, lowered, removed } = tightenBaseline(baseline, results);
    saveBaseline(BASELINE_PATH, next);
    console.log(`Tightened baseline: lowered=${lowered}, removed=${removed}.`);
  }

  const hotspots = opts.hotspots || opts.report ? rankHotspots(results, collectGitChurn(ROOT_DIR, 60)) : [];

  const blockingTotal = printSummary({
    ctx,
    results,
    elapsedMs: Date.now() - started,
    verbose: opts.verbose,
    reportOut: opts.report,
    showHotspots: opts.hotspots,
    hotspots,
  });
  if (blockingTotal > 0) process.exit(1);
}

main().catch((err) => {
  console.error(`code-guard error: ${err.message}`);
  process.exit(1);
});
