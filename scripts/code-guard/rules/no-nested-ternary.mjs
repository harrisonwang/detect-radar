import { isScriptFile, lineAt, loadTypeScript, parseTsScripts, walkAst } from '../core/ts-ast.mjs';

export const meta = {
  id: 'no-nested-ternary',
  title: '禁止深层嵌套三元表达式（depth >= 3）',
  campaigns: ['2', '4'],
  mode: 'ratchet',
  unit: 'occurrences',
  why: '3 层及以上的嵌套三元表达式极难阅读和审查，容易在修改中间分支时引入静默逻辑错误。',
  fixHint: '拆解为清晰的 switch、if/else 辅助函数或映射表。',
};

function unwrapParens(ts, node) {
  let cur = node;
  while (cur && ts.isParenthesizedExpression(cur)) cur = cur.expression;
  return cur;
}

function hasTernaryAncestor(ts, node) {
  let p = node.parent;
  while (p && ts.isParenthesizedExpression(p)) p = p.parent;
  return Boolean(p && ts.isConditionalExpression(p));
}

function ternaryDepth(ts, node) {
  const cur = unwrapParens(ts, node);
  if (!cur || !ts.isConditionalExpression(cur)) return 0;
  return 1 + Math.max(
    ternaryDepth(ts, cur.condition),
    ternaryDepth(ts, cur.whenTrue),
    ternaryDepth(ts, cur.whenFalse),
  );
}

export function scanNestedTernaries(ts, relPath, text, minDepth = 3) {
  const details = [];
  for (const sf of parseTsScripts(ts, relPath, text)) {
    walkAst(ts, sf, (node) => {
      if (!ts.isConditionalExpression(node)) return;
      if (hasTernaryAncestor(ts, node)) return;
      const depth = ternaryDepth(ts, node);
      if (depth >= minDepth) {
        details.push({
          line: lineAt(sf, node.getStart(sf)),
          message: `嵌套三元深度 ${depth}（上限 ${minDepth - 1}）`,
        });
      }
    });
  }
  return details;
}

export function check(ctx) {
  const ts = loadTypeScript(ctx.rootDir);
  const reports = [];
  for (const rel of ctx.targetFiles) {
    if (!isScriptFile(rel) || rel.endsWith('.test.ts') || rel.startsWith('scripts/code-guard/')) continue;
    const details = scanNestedTernaries(ts, rel, ctx.readText(rel), 3);
    if (details.length > 0) {
      reports.push({
        file: rel,
        score: details.length,
        summary: `发现 ${details.length} 处 depth >= 3 嵌套三元`,
        details,
      });
    }
  }
  return reports;
}
