import { createRequire } from 'node:module';
import path from 'node:path';

let cachedTs = null;

export function loadTypeScript(rootDir) {
  if (cachedTs) return cachedTs;
  const req = createRequire(path.join(rootDir, 'client/package.json'));
  cachedTs = req('typescript');
  return cachedTs;
}

export function isScriptFile(relPath) {
  return /\.(ts|tsx|mjs|js|svelte|astro)$/.test(relPath);
}

/**
 * Parses `.ts`/`.mjs`/`.js` directly or extracts `<script>` blocks from `.svelte`/`.astro`
 * (skipping inline/JSON-LD scripts in `.astro`). Replaces bytes before each script body with
 * spaces (keeping `\n`) so AST line and column positions match the original file verbatim.
 */
export function parseTsScripts(ts, relPath, text) {
  const isSvelte = relPath.endsWith('.svelte');
  const isAstro = relPath.endsWith('.astro');
  if (!isSvelte && !isAstro) {
    const kind = relPath.endsWith('.ts') || relPath.endsWith('.tsx')
      ? (relPath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
      : ts.ScriptKind.JS;
    return [ts.createSourceFile(relPath, text, ts.ScriptTarget.Latest, true, kind)];
  }

  const sources = [];
  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  let idx = 0;
  while ((match = scriptRe.exec(text)) !== null) {
    const attrs = match[1] || '';
    if (isAstro && /\b(?:is:inline|define:vars)\b|application\/ld\+json/i.test(attrs)) continue;
    const inner = match[2] || '';
    const innerStart = match.index + match[0].indexOf('>') + 1;
    const prefix = text.slice(0, innerStart).replace(/[^\r\n]/g, ' ');
    const isTs = isAstro || /\blang\s*=\s*["']ts["']/i.test(attrs);
    sources.push(
      ts.createSourceFile(
        `${relPath}#script${idx++}`,
        prefix + inner,
        ts.ScriptTarget.Latest,
        true,
        isTs ? ts.ScriptKind.TS : ts.ScriptKind.JS,
      ),
    );
  }
  return sources;
}

export function walkAst(ts, node, visitor) {
  visitor(node);
  ts.forEachChild(node, (child) => walkAst(ts, child, visitor));
}

export function lineAt(sf, pos) {
  return sf.getLineAndCharacterOfPosition(pos).line + 1;
}

export function hasOptionalChainToken(node) {
  return Boolean(node && node.questionDotToken);
}

export function isNullishCoalesce(ts, node) {
  return ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken;
}
