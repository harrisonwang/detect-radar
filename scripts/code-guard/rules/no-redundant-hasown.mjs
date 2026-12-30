import { isScriptFile, lineAt, loadTypeScript, parseTsScripts, walkAst } from '../core/ts-ast.mjs';

export const meta = {
  id: 'no-redundant-hasown',
  title: '禁止重复书写 Object.hasOwn(map, k) ? map[k] : fallback 样板',
  campaigns: ['2', '4'],
  mode: 'enforce',
  unit: 'occurrences',
  why: '手写 Object.hasOwn(map, k) ? map[k] : fallback 会重复书写对象名与键名，增加视觉噪音且易写错分支。',
  fixHint: '统一改用 recordLookup.ts 导出的 pickOwn(map, key, fallback) 辅助函数。',
};

function isObjectHasOwnCall(ts, node) {
  if (!ts.isCallExpression(node) || node.arguments.length !== 2) return false;
  const expr = node.expression;
  return (
    ts.isPropertyAccessExpression(expr) &&
    ts.isIdentifier(expr.expression) &&
    expr.expression.text === 'Object' &&
    expr.name.text === 'hasOwn'
  );
}

function sameNodeText(sf, a, b) {
  return a.getText(sf).trim() === b.getText(sf).trim();
}

export function scanRedundantHasOwn(ts, relPath, text) {
  const details = [];
  for (const sf of parseTsScripts(ts, relPath, text)) {
    walkAst(ts, sf, (node) => {
      if (!ts.isConditionalExpression(node)) return;
      if (!isObjectHasOwnCall(ts, node.condition)) return;
      const [objArg, keyArg] = node.condition.arguments;
      const branch = ts.isParenthesizedExpression(node.whenTrue) ? node.whenTrue.expression : node.whenTrue;
      const target = ts.isAsExpression(branch) ? branch.expression : branch;
      if (!ts.isElementAccessExpression(target)) return;
      if (sameNodeText(sf, target.expression, objArg) && sameNodeText(sf, target.argumentExpression, keyArg)) {
        details.push({
          line: lineAt(sf, node.getStart(sf)),
          message: `冗余样板 ${node.getText(sf).slice(0, 64)}`,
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
    const details = scanRedundantHasOwn(ts, rel, ctx.readText(rel));
    if (details.length > 0) {
      reports.push({
        file: rel,
        score: details.length,
        summary: `发现 ${details.length} 处冗余 Object.hasOwn 三元取值`,
        details,
      });
    }
  }
  return reports;
}
