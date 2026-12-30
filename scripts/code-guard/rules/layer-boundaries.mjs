import path from 'node:path';
import { lineAt, loadTypeScript, parseTsScripts, walkAst } from '../core/ts-ast.mjs';

export const meta = {
  id: 'layer-boundaries',
  title: '分层依赖与特性切片边界禁令',
  campaigns: ['4'],
  mode: 'enforce',
  unit: 'violations',
  why: '展示子组件直调 API/fetch 或跨特性私引内部文件会破坏关注点分离与可测性。',
  fixHint: '数据获取与副作用上收到页面/控制器层；跨 features/<slice>/ 引用仅走 index.ts。',
};

function isDirectFetchCall(ts, node) {
  if (!ts.isCallExpression(node)) return false;
  const expr = node.expression;
  if (ts.isIdentifier(expr) && expr.text === 'fetch') return true;
  if (
    ts.isPropertyAccessExpression(expr) &&
    expr.name.text === 'fetch' &&
    ts.isIdentifier(expr.expression) &&
    (expr.expression.text === 'window' || expr.expression.text === 'globalThis')
  ) {
    return true;
  }
  return false;
}

export function checkFeatureCrossImport(relPath, specifier, prefix) {
  if (!relPath.startsWith(prefix) || !specifier.startsWith('.')) {
    const match = specifier.match(/features\/([^/'"]+)\/([^'"]+)/);
    if (!match || !relPath.startsWith(prefix)) return null;
    const mySlice = relPath.slice(prefix.length).split('/')[0];
    if (match[1] !== mySlice && match[2] !== 'index' && match[2] !== 'index.ts') {
      return `跨特性私引 "${specifier}"（请改走 ${match[1]}/index.ts）`;
    }
    return null;
  }
  const mySlice = relPath.slice(prefix.length).split('/')[0];
  const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(relPath), specifier));
  if (!resolved.startsWith(prefix)) return null;
  const parts = resolved.slice(prefix.length).split('/');
  const otherSlice = parts[0];
  const subPath = parts.slice(1).join('/');
  if (otherSlice && otherSlice !== mySlice && subPath && subPath !== 'index' && subPath !== 'index.ts') {
    return `跨特性私引 "${specifier}"（请改走 ${otherSlice}/index.ts）`;
  }
  return null;
}

export function check(ctx) {
  const cfg = ctx.config.layerBoundaries;
  if (!cfg) return [];
  const ts = loadTypeScript(ctx.rootDir);
  const reports = [];

  for (const rel of ctx.targetFiles) {
    const inLeafUi = rel.endsWith('.svelte') && rel.startsWith(cfg.leafUiPrefix);
    const inFeature = /\.(ts|tsx|svelte)$/.test(rel) && rel.startsWith(cfg.featureSlicesPrefix);
    if (!inLeafUi && !inFeature) continue;

    const details = [];
    const sources = parseTsScripts(ts, rel, ctx.readText(rel));
    for (const sf of sources) {
      walkAst(ts, sf, (node) => {
        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
          const spec = node.moduleSpecifier.text;
          const line = lineAt(sf, node.getStart(sf));
          if (inLeafUi && cfg.forbiddenImportsInLeafUi.some((frag) => spec.includes(frag))) {
            details.push({ line, message: `展示层子组件禁止直接引入 "${spec}"` });
          }
          if (inFeature) {
            const crossErr = checkFeatureCrossImport(rel, spec, cfg.featureSlicesPrefix);
            if (crossErr) details.push({ line, message: crossErr });
          }
        }
        if (inLeafUi && cfg.forbidDirectFetchInLeafUi && isDirectFetchCall(ts, node)) {
          details.push({ line: lineAt(sf, node.getStart(sf)), message: '展示层子组件禁止直调 fetch()' });
        }
      });
    }

    if (details.length > 0) {
      reports.push({
        file: rel,
        score: details.length,
        summary: `发现 ${details.length} 处越层依赖`,
        details,
      });
    }
  }

  return reports;
}
