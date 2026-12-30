import fs from 'node:fs';
import path from 'node:path';

export function loadBaseline(baselinePath) {
  if (!fs.existsSync(baselinePath)) return {};
  return JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
}

export function saveBaseline(baselinePath, baseline) {
  const sorted = {};
  for (const ruleId of Object.keys(baseline).sort()) {
    const entries = baseline[ruleId];
    const keys = Object.keys(entries).sort();
    if (keys.length === 0) continue;
    sorted[ruleId] = {};
    for (const key of keys) {
      sorted[ruleId][key] = entries[key];
    }
  }
  fs.writeFileSync(baselinePath, `${JSON.stringify(sorted, null, 2)}\n`, 'utf8');
  return sorted;
}

function isKeyInScope(key, ctx) {
  if (!ctx.isFiltered) return true;
  if (ctx.targetSet.has(key)) return true;
  if (key.endsWith('/PACKAGE_COHESION')) {
    const dir = key.slice(0, -'/PACKAGE_COHESION'.length);
    return ctx.targetFiles.some((f) => path.posix.dirname(f) === dir);
  }
  return false;
}

export function evaluateRule(meta, rawReports, baseline, ctx) {
  const ruleBase = baseline[meta.id] || {};
  const blocking = [];
  const debt = [];
  const improved = [];
  const cleared = [];
  const shadow = [];
  const seen = new Set();

  for (const report of rawReports) {
    if (report.score <= 0) continue;
    seen.add(report.file);

    if (meta.mode === 'shadow') {
      shadow.push({ ...report, status: 'shadow', baseline: ruleBase[report.file] ?? null });
      continue;
    }

    if (meta.mode === 'enforce') {
      blocking.push({ ...report, status: 'blocking', baseline: null, reason: `enforce 零容忍: score=${report.score}` });
      continue;
    }

    const base = ruleBase[report.file];
    if (base === undefined) {
      blocking.push({
        ...report,
        status: 'blocking',
        baseline: null,
        reason: `新增违规（无历史豁免）: score=${report.score}`,
      });
    } else if (report.score > base) {
      blocking.push({
        ...report,
        status: 'blocking',
        baseline: base,
        reason: `棘轮劣化: 基线 ${base} → 当前 ${report.score} (+${report.score - base})`,
      });
    } else if (report.score < base) {
      improved.push({
        ...report,
        status: 'improved',
        baseline: base,
        reason: `减债: 基线 ${base} → 当前 ${report.score} (-${base - report.score})`,
      });
    } else {
      debt.push({ ...report, status: 'debt', baseline: base });
    }
  }

  if (meta.mode === 'ratchet') {
    for (const [key, base] of Object.entries(ruleBase)) {
      if (seen.has(key)) continue;
      if (isKeyInScope(key, ctx)) {
        cleared.push({ file: key, score: 0, baseline: base, summary: `已清零（原基线 ${base}）`, details: [] });
      }
    }
  }

  return {
    meta,
    blocking,
    debt,
    improved,
    cleared,
    shadow,
    rawCount: rawReports.filter((r) => r.score > 0).length,
    totalScore: rawReports.reduce((acc, r) => acc + Math.max(0, r.score), 0),
  };
}

export function buildBaselineFromResults(existing, results, onlyRuleIds) {
  const next = structuredClone(existing);
  const restrict = onlyRuleIds && onlyRuleIds.length > 0 ? new Set(onlyRuleIds) : null;
  for (const res of results) {
    if (res.meta.mode !== 'ratchet') continue;
    if (restrict && !restrict.has(res.meta.id)) continue;
    const map = {};
    for (const item of [...res.blocking, ...res.debt, ...res.improved]) {
      map[item.file] = item.score;
    }
    if (Object.keys(map).length > 0) {
      next[res.meta.id] = map;
    } else {
      delete next[res.meta.id];
    }
  }
  return next;
}

export function tightenBaseline(existing, results) {
  const next = structuredClone(existing);
  let lowered = 0;
  let removed = 0;
  for (const res of results) {
    if (res.meta.mode === 'enforce') {
      if (res.blocking.length === 0 && next[res.meta.id]) {
        removed += Object.keys(next[res.meta.id]).length;
        delete next[res.meta.id];
      }
      continue;
    }
    if (res.meta.mode !== 'ratchet') continue;
    const map = next[res.meta.id];
    if (!map) continue;
    for (const item of res.improved) {
      if (map[item.file] !== undefined && item.score < map[item.file]) {
        map[item.file] = item.score;
        lowered++;
      }
    }
    for (const item of res.cleared) {
      if (map[item.file] !== undefined) {
        delete map[item.file];
        removed++;
      }
    }
    if (Object.keys(map).length === 0) delete next[res.meta.id];
  }
  return { next, lowered, removed };
}
