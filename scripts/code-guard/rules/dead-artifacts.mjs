import { lineAt, loadTypeScript, parseTsScripts } from '../core/ts-ast.mjs';

export const meta = {
  id: 'dead-artifacts',
  title: '清理废弃基建残留与未引用导出',
  campaigns: ['1'],
  mode: 'ratchet',
  unit: 'items',
  why: '已废弃表名/爬虫残留和死导出会误导后续 Agent 模仿旧路径或制造无效维护开销。',
  fixHint: '直接删除僵尸配置/引用及无人使用的 export；若仅供外部脚本或测试使用请核实调用方。',
};

function hasExportModifier(ts, node) {
  return Boolean(node.modifiers && node.modifiers.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
}

function collectExportedSymbols(ts, relPath, text) {
  const symbols = [];
  const [sf] = parseTsScripts(ts, relPath, text);
  for (const stmt of sf.statements) {
    if (!hasExportModifier(ts, stmt)) continue;
    if ((ts.isFunctionDeclaration(stmt) || ts.isClassDeclaration(stmt) || ts.isInterfaceDeclaration(stmt) || ts.isTypeAliasDeclaration(stmt) || ts.isEnumDeclaration(stmt)) && stmt.name) {
      symbols.push({ name: stmt.name.text, line: lineAt(sf, stmt.name.getStart(sf)) });
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name)) {
          symbols.push({ name: decl.name.text, line: lineAt(sf, decl.name.getStart(sf)) });
        }
      }
    }
  }
  return symbols;
}

function buildTokenFileIndex(ctx, searchRoots) {
  const index = new Map();
  const tokenRe = /\b[A-Za-z_$][A-Za-z0-9_$]*\b/g;
  for (const rel of ctx.allFiles) {
    if (!searchRoots.some((root) => rel.startsWith(root))) continue;
    if (!/\.(ts|tsx|js|mjs|svelte|astro)$/.test(rel)) continue;
    const text = ctx.readText(rel);
    const seen = new Set();
    let m;
    while ((m = tokenRe.exec(text)) !== null) {
      const tok = m[0];
      if (tok.length < 3 || seen.has(tok)) continue;
      seen.add(tok);
      let files = index.get(tok);
      if (!files) {
        files = new Set();
        index.set(tok, files);
      }
      files.add(rel);
    }
  }
  return index;
}

function findZombieHits(relPath, text, patterns) {
  const hits = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const pat of patterns) {
      if (line.includes(pat.token)) {
        hits.push({ line: i + 1, message: `${pat.label} (${pat.token})` });
      }
    }
  }
  return hits;
}

export function check(ctx) {
  const detailsByFile = new Map();
  const push = (file, item) => {
    let arr = detailsByFile.get(file);
    if (!arr) { arr = []; detailsByFile.set(file, arr); }
    arr.push(item);
  };

  const patterns = ctx.config.zombiePatterns || [];
  if (patterns.length > 0) {
    for (const rel of ctx.targetFiles) {
      if (rel.startsWith('scripts/code-guard/') || rel.startsWith('.agents/skills/code-guard/')) continue;
      if (!/\.(go|ts|tsx|js|mjs|svelte|astro|yml|yaml|tpl|sh|md|json|swift|Dockerfile)$/.test(rel) && !rel.endsWith('Dockerfile')) {
        continue;
      }
      for (const hit of findZombieHits(rel, ctx.readText(rel), patterns)) {
        push(rel, hit);
      }
    }
  }

  const deadCfg = ctx.config.deadExports;
  if (deadCfg) {
    const tsTargets = ctx.targetFiles.filter((rel) =>
      rel.endsWith('.ts') &&
      !rel.endsWith('.test.ts') &&
      deadCfg.includePrefixes.some((p) => rel.startsWith(p)) &&
      !deadCfg.excludeFiles.includes(rel),
    );
    if (tsTargets.length > 0) {
      const ts = loadTypeScript(ctx.rootDir);
      const tokenIndex = buildTokenFileIndex(ctx, deadCfg.searchRoots);
      for (const rel of tsTargets) {
        const exports = collectExportedSymbols(ts, rel, ctx.readText(rel));
        for (const sym of exports) {
          const users = tokenIndex.get(sym.name);
          const hasExternal = users ? [...users].some((u) => u !== rel) : false;
          if (!hasExternal) {
            push(rel, { line: sym.line, message: `未被引用的导出 "${sym.name}"` });
          }
        }
      }
    }
  }

  return [...detailsByFile.entries()].map(([file, details]) => ({
    file,
    score: details.length,
    summary: `发现 ${details.length} 处僵尸残留或死导出`,
    details,
  }));
}
