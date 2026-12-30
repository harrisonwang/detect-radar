import { execFileSync } from 'node:child_process';

export function collectGitChurn(rootDir, days = 60) {
  try {
    const out = execFileSync(
      'git',
      ['log', `--since=${days} days ago`, '--pretty=format:', '--name-only'],
      { cwd: rootDir, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
    );
    const counts = {};
    for (const raw of out.split(/\r?\n/)) {
      const file = raw.trim();
      if (file) counts[file] = (counts[file] || 0) + 1;
    }
    return counts;
  } catch (err) {
    const msg = String(err?.stderr || err?.message || '');
    if (err?.code !== 'ENOENT' && !msg.includes('not a git repository')) {
      process.stderr.write(`[code-guard] warning: git churn collection failed: ${err?.message || msg}\n`);
    }
    return {};
  }
}

export function rankHotspots(results, churnMap, limit = 15) {
  const byFile = new Map();
  for (const res of results) {
    if (res.meta.mode === 'shadow') continue;
    for (const item of [...res.blocking, ...res.debt, ...res.improved]) {
      if (item.score <= 0) continue;
      let entry = byFile.get(item.file);
      if (!entry) {
        entry = { file: item.file, totalScore: 0, rules: {} };
        byFile.set(item.file, entry);
      }
      entry.totalScore += item.score;
      entry.rules[res.meta.id] = (entry.rules[res.meta.id] || 0) + item.score;
    }
  }

  return [...byFile.values()]
    .map((entry) => {
      const commits60d = churnMap[entry.file] || 0;
      return {
        file: entry.file,
        commits60d,
        totalRuleScore: entry.totalScore,
        hotspotScore: entry.totalScore * (1 + commits60d),
        rules: entry.rules,
      };
    })
    .sort((a, b) => b.hotspotScore - a.hotspotScore || b.totalRuleScore - a.totalRuleScore)
    .slice(0, limit);
}
