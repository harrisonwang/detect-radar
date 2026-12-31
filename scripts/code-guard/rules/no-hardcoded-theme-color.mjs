export const meta = {
  id: 'no-hardcoded-theme-color',
  title: '禁止在样式与模板中硬编码暗色值或旧色板变量',
  campaigns: ['4'],
  mode: 'enforce',
  unit: 'occurrences',
  why: '直接写死 text-white、bg-slate-9xx、border-white/*、#hex/rgba 或物理色阶 --slate-* 会破坏双主题扩展与全站视觉一致性。',
  fixHint: '改用 client/src/styles/theme.css 中的语义 Token（--bg-* / --text-* / --border-* / --accent* / --sig|--warn|--leak|--info）；确需静态配色时在同行加 code-guard: allow-theme-static。',
};

const TARGET_DIR_RE = /^client\/src\/(?:styles|components|features|views|pages|layouts)\//;
const EXCLUDE_RE = /(?:^client\/src\/styles\/theme\.css$|DevDemoDock\.svelte$)/;
const ALLOW_MARKER = 'code-guard: allow-theme-static';

const LEGACY_VAR_RE = /--(?:slate-\d+|space-\d+|radar-\d+)\b/g;
const CSS_HEX_RE = /#[0-9a-fA-F]{3,8}\b/g;
const CSS_RGBA_RE = /\brgba?\([^)]+\)/g;
const CSS_KEYWORD_RE = /\b(?:color|background(?:-color)?|border(?:-[a-z]+)?-color|stroke|fill)\s*:\s*(?:white|black)\b/gi;

const TPL_CLASS_RE =
  /(?<![a-zA-Z0-9_-])(?:(?:[a-z0-9-]+:)*(?:text-white(?:\/\d+)?|(?:text|bg|border|divide|ring)-slate-\d+(?:\/[\d[\].]+)?|bg-(?:zinc|gray|neutral)-(?:800|900|950)(?:\/[\d[\].]+)?|bg-white\/[\d[\].]+|border-white\/[\d[\].]+|divide-white\/[\d[\].]+|ring-white\/[\d[\].]+|bg-\[#[0-9a-fA-F]+\](?:\/[\d[\].]+)?))(?![a-zA-Z0-9_/-])/g;

function stripCssComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
}

function scanCssLines(text, lineOffset, details) {
  const cleaned = stripCssComments(text);
  const rawLines = text.split('\n');
  const lines = cleaned.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (rawLines[i] && rawLines[i].includes(ALLOW_MARKER)) continue;
    const line = lines[i];
    const lineNo = lineOffset + i + 1;
    for (const [rx, label] of [
      [LEGACY_VAR_RE, '旧物理色板变量'],
      [CSS_HEX_RE, '硬编码十六进制颜色'],
      [CSS_RGBA_RE, '硬编码 rgb/rgba 颜色'],
      [CSS_KEYWORD_RE, '硬编码 white/black 颜色'],
    ]) {
      rx.lastIndex = 0;
      let m;
      while ((m = rx.exec(line)) !== null) {
        details.push({ line: lineNo, message: `${label}: ${m[0]}` });
      }
    }
  }
}

export function scanThemeColors(relPath, text) {
  const details = [];
  if (relPath.endsWith('.css')) {
    scanCssLines(text, 0, details);
    return details;
  }

  const styleRanges = [];
  const styleRe = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  let sm;
  while ((sm = styleRe.exec(text)) !== null) {
    const startIdx = sm.index + sm[0].indexOf('>') + 1;
    const startLine = text.slice(0, startIdx).split('\n').length - 1;
    scanCssLines(sm[1], startLine, details);
    styleRanges.push([sm.index, sm.index + sm[0].length]);
  }

  const lines = text.split('\n');
  let offset = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineStart = offset;
    offset += line.length + 1;
    if (line.includes(ALLOW_MARKER)) continue;
    if (styleRanges.some(([a, b]) => lineStart >= a && lineStart < b)) continue;
    const lineNo = i + 1;
    for (const [rx, label] of [
      [LEGACY_VAR_RE, '旧物理色板变量'],
      [TPL_CLASS_RE, '硬编码暗色工具类'],
    ]) {
      rx.lastIndex = 0;
      let m;
      while ((m = rx.exec(line)) !== null) {
        details.push({ line: lineNo, message: `${label}: ${m[0]}` });
      }
    }
  }
  return details;
}

export function check(ctx) {
  const reports = [];
  for (const rel of ctx.targetFiles) {
    if (!TARGET_DIR_RE.test(rel) || EXCLUDE_RE.test(rel)) continue;
    if (!rel.endsWith('.css') && !rel.endsWith('.svelte') && !rel.endsWith('.astro')) continue;
    const details = scanThemeColors(rel, ctx.readText(rel));
    if (details.length > 0) {
      reports.push({
        file: rel,
        score: details.length,
        summary: `发现 ${details.length} 处硬编码主题色或旧色板变量`,
        details,
      });
    }
  }
  return reports;
}
