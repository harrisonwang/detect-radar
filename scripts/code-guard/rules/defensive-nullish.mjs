import {
  hasOptionalChainToken,
  isNullishCoalesce,
  lineAt,
  loadTypeScript,
  parseTsScripts,
  walkAst,
} from '../core/ts-ast.mjs';

export const meta = {
  id: 'defensive-nullish',
  title: '非边界层 ?. / ?? 过度防御控制',
  campaigns: ['2', '4'],
  mode: 'enforce',
  unit: 'weight',
  why: '在业务/展示层堆砌 ?. 与多层 ?? 兜底会掩盖契约漂移，增加分支噪音与排障成本。',
  fixHint: '把数据归一化收敛到边界层（api.ts / scanHistory.ts），内部直接使用强类型非空字段。',
};

function isAllowlisted(relPath, allowlist) {
  return allowlist.some((entry) =>
    entry.endsWith('/') ? relPath.startsWith(entry) : relPath === entry,
  );
}

export function scanDefensiveNullish(ts, relPath, text) {
  const sources = parseTsScripts(ts, relPath, text);
  let optionalCount = 0;
  let nullishCount = 0;
  let ladderCount = 0;
  const ladderLines = [];
  const sampleLines = [];

  for (const sf of sources) {
    walkAst(ts, sf, (node) => {
      if (hasOptionalChainToken(node)) {
        optionalCount++;
        if (sampleLines.length < 4) {
          sampleLines.push({ line: lineAt(sf, node.questionDotToken.getStart(sf)), message: 'optional chaining (?.)' });
        }
      }
      if (isNullishCoalesce(ts, node)) {
        nullishCount++;
        if (isNullishCoalesce(ts, node.left)) {
          ladderCount++;
          ladderLines.push({ line: lineAt(sf, node.operatorToken.getStart(sf)), message: '连续 ?? 考古兜底链' });
        } else if (sampleLines.length < 4) {
          sampleLines.push({ line: lineAt(sf, node.operatorToken.getStart(sf)), message: 'nullish coalescing (??)' });
        }
      }
    });
  }

  return { optionalCount, nullishCount, ladderCount, ladderLines, sampleLines };
}

export function check(ctx) {
  const cfg = ctx.config.budgets.defensiveNullish;
  const ts = loadTypeScript(ctx.rootDir);
  const reports = [];

  for (const rel of ctx.targetFiles) {
    if (!/\.(ts|tsx|svelte)$/.test(rel)) continue;
    if (rel.endsWith('.test.ts') || rel.startsWith('scripts/code-guard/')) continue;
    if (isAllowlisted(rel, cfg.boundaryAllowlist)) continue;

    const res = scanDefensiveNullish(ts, rel, ctx.readText(rel));
    const total = res.optionalCount + res.nullishCount;
    if (total <= cfg.maxPerFile && res.ladderCount === 0) continue;

    const score = total + res.ladderCount * 2;
    reports.push({
      file: rel,
      score,
      summary: `?.=${res.optionalCount}, ??=${res.nullishCount}, 连续??链=${res.ladderCount}（阈值 ${cfg.maxPerFile}）`,
      details: [...res.ladderLines, ...res.sampleLines].slice(0, 6),
    });
  }

  return reports;
}
