import fs from 'node:fs';
import path from 'node:path';

export function summarizeCampaigns(config, results) {
  const byRule = new Map(results.map((r) => [r.meta.id, r]));
  return Object.values(config.campaigns).map((c) => {
    const matched = c.rules.map((id) => byRule.get(id)).filter(Boolean);
    const items = matched.reduce((s, r) => s + r.rawCount, 0);
    const score = matched.reduce((s, r) => s + r.totalScore, 0);
    const blocking = matched.reduce((s, r) => s + r.blocking.length, 0);
    const improved = matched.reduce((s, r) => s + r.improved.length + r.cleared.length, 0);
    return { id: c.id, title: c.title, rules: c.rules, items, score, blocking, improved };
  });
}

function formatRuleLines(res) {
  const lines = [];
  lines.push(`\n[RULE] ${res.meta.id} (${res.meta.mode}) — ${res.meta.title}`);
  lines.push(`  Why: ${res.meta.why}`);
  lines.push(`  Fix: ${res.meta.fixHint}`);
  for (const b of res.blocking) {
    lines.push(`  ✖ ${b.file} | ${b.reason}`);
    if (b.summary) lines.push(`    ${b.summary}`);
    for (const d of (b.details || []).slice(0, 6)) {
      lines.push(`    - L${d.line}: ${d.message}`);
    }
  }
  return lines.join('\n');
}

export function printSummary({ ctx, results, elapsedMs, verbose, reportOut, showHotspots = false, hotspots = [] }) {
  const blockingTotal = results.reduce((s, r) => s + r.blocking.length, 0);
  const debtTotal = results.reduce((s, r) => s + r.debt.length, 0);
  const improvedTotal = results.reduce((s, r) => s + r.improved.length + r.cleared.length, 0);

  console.log(
    `code-guard [${ctx.config.projectName}] scope=${ctx.scopeLabel} files=${ctx.targetFiles.length}/${ctx.allFiles.length} rules=${results.length} (${elapsedMs}ms)`,
  );

  for (const res of results) {
    if (res.blocking.length > 0) {
      console.log(formatRuleLines(res));
    }
  }

  console.log('\n--- Rule Scorecard ---');
  for (const res of results) {
    console.log(
      `  ${res.meta.id.padEnd(20)} mode=${res.meta.mode.padEnd(7)} blocking=${String(res.blocking.length).padStart(2)} debt=${String(res.debt.length).padStart(3)} improved=${String(res.improved.length + res.cleared.length).padStart(2)} totalScore=${String(res.totalScore).padStart(6)} ${res.meta.unit}`,
    );
    if (verbose) {
      const shown = [...res.debt, ...res.improved, ...res.cleared, ...res.shadow]
        .sort((a, b) => b.score - a.score)
        .slice(0, 8);
      for (const item of shown) {
        const tag = item.status === 'debt' ? `debt(${item.baseline})` : item.reason || item.summary || item.status;
        console.log(`    · ${item.file}: ${tag}`);
      }
    }
  }

  const campaigns = summarizeCampaigns(ctx.config, results);
  console.log('\n--- Campaign Scorecard ---');
  for (const c of campaigns) {
    console.log(`  [${c.id}] ${c.title} | items=${c.items} score=${c.score} blocking=${c.blocking} improved=${c.improved}`);
  }

  if (showHotspots && hotspots.length > 0) {
    console.log('\n--- Top Hotspots (Debt × 60d Churn) ---');
    for (const h of hotspots) {
      const breakdown = Object.entries(h.rules).map(([k, v]) => `${k}=${v}`).join(', ');
      console.log(`  ${String(h.hotspotScore).padStart(7)}  (c60=${String(h.commits60d).padStart(2)})  ${h.file}  [${breakdown}]`);
    }
  }

  if (reportOut) {
    const absReport = path.join(ctx.rootDir, ctx.config.reportPath);
    fs.mkdirSync(path.dirname(absReport), { recursive: true });
    const payload = {
      generatedAt: new Date().toISOString(),
      project: ctx.config.projectName,
      scope: ctx.scopeLabel,
      elapsedMs,
      summary: { blocking: blockingTotal, debt: debtTotal, improved: improvedTotal },
      campaigns,
      hotspots,
      rules: results.map((r) => ({
        id: r.meta.id,
        mode: r.meta.mode,
        title: r.meta.title,
        unit: r.meta.unit,
        blocking: r.blocking,
        debt: r.debt,
        improved: r.improved,
        cleared: r.cleared,
        shadow: r.shadow,
        totalScore: r.totalScore,
      })),
    };
    fs.writeFileSync(absReport, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    console.log(`\nReport written: ${ctx.config.reportPath}`);
  }

  if (blockingTotal > 0) {
    console.log(`\nFAILED: ${blockingTotal} blocking violation(s).`);
  } else {
    console.log(`\nPASSED: 0 blocking violations (tracked debt=${debtTotal}, improved=${improvedTotal}).`);
  }
  return blockingTotal;
}
