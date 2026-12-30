export const meta = {
  id: 'taxonomy-i18n-sync',
  title: '五端四语言网络用途分类与强类型契约唯一真相源',
  campaigns: ['2'],
  mode: 'enforce',
  unit: 'mismatches',
  why: '多端各自手写网络用途字典或枚举字面量会造成术语分叉与旧键残留。',
  fixHint: '统一维护 client/src/i18n/messages/*/common.ts 的 usageType，并同步 Go locales、Swift UsageCategory 与代理面板 USAGE_LABELS。',
};

const LOCALES = ['zh', 'en', 'de', 'ja'];
const COMMON_KEYS = [
  'hosting', 'residential', 'satellite', 'cellular', 'isp', 'transit',
  'business', 'education', 'government', 'traveler', 'relay', 'unknown',
];
const GO_KEYS = COMMON_KEYS.filter((k) => k !== 'transit');
const EDGE_KEYS = COMMON_KEYS.filter((k) => k !== 'relay');

function extractBraceBlock(text, anchorRe) {
  const m = anchorRe.exec(text);
  if (!m) return null;
  const openIdx = text.indexOf('{', m.index + m[0].length - 1);
  if (openIdx < 0) return null;
  let depth = 0;
  for (let i = openIdx; i < text.length; i++) {
    const ch = text[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return text.slice(openIdx + 1, i);
    }
  }
  return null;
}

function parseFlatMap(block) {
  const out = {};
  if (!block) return out;
  for (const m of block.matchAll(/^\s*['"]?([a-zA-Z0-9_]+)['"]?\s*:\s*(['"])([^'"\\]*)\2\s*,?/gm)) {
    out[m[1]] = m[3];
  }
  return out;
}

function parseSwiftBranch(text, isEn) {
  const enBlock = extractBraceBlock(text, /if\s+language\s*==\s*\.en\s*\{/);
  let body = enBlock || '';
  if (!isEn) {
    const fnBlock = extractBraceBlock(text, /func\s+label\s*\(\s*language\s*:\s*AppLanguage\s*\)\s*->\s*String\s*\{/) || '';
    body = enBlock ? fnBlock.replace(enBlock, '') : fnBlock;
  }
  const out = {};
  for (const m of body.matchAll(/case\s+\.([a-zA-Z0-9_`]+)\s*:\s*return\s+"([^"]+)"/g)) {
    out[m[1].replace(/`/g, '')] = m[2];
  }
  return out;
}

function compareMap(issues, file, label, expected, actual, keys) {
  for (const k of keys) {
    if (!expected[k]) continue;
    if (actual[k] !== expected[k]) {
      issues.push({ file, line: 1, message: `${label} "${k}" 应为 "${expected[k]}"，实际 "${actual[k] ?? ''}"` });
    }
  }
}

export function verifyTaxonomyParity(s) {
  const issues = [];
  const commonMaps = {};
  for (const loc of LOCALES) {
    const cPath = `client/src/i18n/messages/${loc}/common.ts`;
    const cText = s.common?.[loc];
    if (cText == null) continue;
    const map = parseFlatMap(extractBraceBlock(cText, /\busageType\s*:\s*\{/));
    commonMaps[loc] = map;
    for (const k of COMMON_KEYS) {
      if (!map[k]) issues.push({ file: cPath, line: 1, message: `common.usageType 缺少键 "${k}"` });
    }
    const tText = s.tools?.[loc];
    if (tText != null) {
      const ipBlock = extractBraceBlock(tText, /\bipCheck\s*:\s*\{/);
      if (ipBlock && /^\s*usage\s*:\s*\{/m.test(ipBlock)) {
        issues.push({ file: `client/src/i18n/messages/${loc}/tools.ts`, line: 1, message: '禁止重复定义 ipCheck.usage，应统一读取 common.usageType' });
      }
    }
    const hText = s.home?.[loc];
    if (hText != null && /\bentityType\s*:\s*\{/.test(hText)) {
      issues.push({ file: `client/src/i18n/messages/${loc}/home.ts`, line: 1, message: '禁止重复定义 entityType，应统一读取 common.usageType' });
    }
    const gText = s.goLocales?.[loc];
    if (gText != null) {
      const gPath = `server/internal/i18n/locales/${loc}.json`;
      const gJson = JSON.parse(gText);
      for (const legacy of ['ip_type.datacenter', 'ip_type.mobile']) {
        if (Object.hasOwn(gJson, legacy)) issues.push({ file: gPath, line: 1, message: `禁止保留旧键 "${legacy}"` });
      }
      const goMap = Object.fromEntries(GO_KEYS.map((k) => [k, gJson[`ip_type.${k}`]]));
      compareMap(issues, gPath, 'Go ip_type', map, goMap, GO_KEYS);
    }
  }
  if (s.ipCheckTs != null && /type\s+IPCheckUsageType\s*=\s*['"]/.test(s.ipCheckTs)) {
    issues.push({ file: 'client/src/lib/ipCheck.ts', line: 1, message: '禁止手写 IPCheckUsageType 字符串联合类型，应复用 PublicUsageType 与 USAGE_KIND' });
  }
  if (s.goModel != null && !/func\s*\([^)]*\*IPIntel\)\s*EffectiveIPType\(\)\s*IPUsageKind\b/.test(s.goModel)) {
    issues.push({ file: 'server/internal/model/ipintel.go', line: 1, message: 'EffectiveIPType() 必须返回强类型 IPUsageKind' });
  }
  if (s.goScan != null && !/\bIPType\s+IPUsageKind\b/.test(s.goScan)) {
    issues.push({ file: 'server/internal/model/scan.go', line: 1, message: 'IdentityAnalysis.IPType 必须使用强类型 IPUsageKind' });
  }
  if (s.swift != null) {
    for (const loc of ['zh', 'en']) {
      if (!commonMaps[loc]) continue;
      compareMap(issues, 'macos/Sources/DetectRadarCore/UsageCategory.swift', `Swift(${loc})`, commonMaps[loc], parseSwiftBranch(s.swift, loc === 'en'), EDGE_KEYS);
    }
  }
  if (s.panel != null) {
    const table = extractBraceBlock(s.panel, /\bUSAGE_LABELS\s*=\s*\{/) || '';
    for (const loc of ['zh', 'en']) {
      if (!commonMaps[loc]) continue;
      const locMap = parseFlatMap(extractBraceBlock(table, new RegExp(`\\b${loc}\\s*:\\s*\\{`)));
      compareMap(issues, 'modules/scripts/detectradar-panel.js', `Panel(${loc})`, commonMaps[loc], locMap, EDGE_KEYS);
    }
  }
  return issues;
}

export function check(ctx) {
  const read = (p) => (ctx.allFiles.includes(p) ? ctx.readText(p) : null);
  const sources = { common: {}, tools: {}, home: {}, goLocales: {} };
  for (const loc of LOCALES) {
    sources.common[loc] = read(`client/src/i18n/messages/${loc}/common.ts`);
    sources.tools[loc] = read(`client/src/i18n/messages/${loc}/tools.ts`);
    sources.home[loc] = read(`client/src/i18n/messages/${loc}/home.ts`);
    sources.goLocales[loc] = read(`server/internal/i18n/locales/${loc}.json`);
  }
  sources.ipCheckTs = read('client/src/lib/ipCheck.ts');
  sources.goModel = read('server/internal/model/ipintel.go');
  sources.goScan = read('server/internal/model/scan.go');
  sources.swift = read('macos/Sources/DetectRadarCore/UsageCategory.swift');
  sources.panel = read('modules/scripts/detectradar-panel.js');

  const byFile = new Map();
  for (const issue of verifyTaxonomyParity(sources)) {
    const list = byFile.get(issue.file) || [];
    list.push({ line: issue.line, message: issue.message });
    byFile.set(issue.file, list);
  }
  return [...byFile.entries()].map(([file, details]) => ({
    file,
    score: details.length,
    summary: `分类字典或强类型契约不一致（${details.length} 项）`,
    details,
  }));
}
