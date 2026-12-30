export const meta = {
  id: 'contract-sync',
  title: 'Go model ↔ TS types 核心契约零漂移',
  campaigns: ['2'],
  mode: 'enforce',
  unit: 'mismatches',
  why: '前后端手写双份枚举或字段会造成静默漂移，迫使前端堆砌防御性兜底。',
  fixHint: '同步对齐 server/internal/model/ipintel.go 与 client/src/lib/types.ts（或后续改为自动生成）。',
};

function parseGoUsageTypes(goText) {
  const set = new Set();
  for (const m of goText.matchAll(/\bUsageType[A-Za-z]+\s+UsageType\s*=\s*"([^"]+)"/g)) {
    set.add(m[1]);
  }
  return set;
}

function parseTsUsageTypes(tsText) {
  const set = new Set();
  const block = tsText.match(/export\s+type\s+PublicUsageType\s*=\s*([\s\S]*?);/);
  if (block) {
    for (const m of block[1].matchAll(/'([^']+)'|"([^"]+)"/g)) {
      set.add(m[1] || m[2]);
    }
  }
  if (/export\s+type\s+UsageType\s*=\s*PublicUsageType\s*\|\s*['"]private['"]/.test(tsText)) {
    set.add('private');
  }
  return set;
}

function parseGoStructJsonFields(goText, structName) {
  const re = new RegExp(`type\\s+${structName}\\s+struct\\s*\\{([\\s\\S]*?)\\n\\}`);
  const match = goText.match(re);
  const set = new Set();
  if (!match) return set;
  for (const m of match[1].matchAll(/`json:"([^",]+)(?:,[^"]*)?"`/g)) {
    if (m[1] && m[1] !== '-') set.add(m[1]);
  }
  return set;
}

function parseTsInterfaceFields(tsText, ifaceName) {
  const re = new RegExp(`export\\s+interface\\s+${ifaceName}\\s*\\{([\\s\\S]*?)\\n\\}`);
  const match = tsText.match(re);
  const set = new Set();
  if (!match) return set;
  for (const rawLine of match[1].split('\n')) {
    const line = rawLine.trim();
    const field = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\??\s*:/);
    if (field) set.add(field[1]);
  }
  return set;
}

function diffSets(label, goSet, tsSet, targetFile) {
  const details = [];
  for (const k of [...goSet].sort()) {
    if (!tsSet.has(k)) details.push({ line: 1, message: `${label}: Go 存在 "${k}"，TS 缺失` });
  }
  for (const k of [...tsSet].sort()) {
    if (!goSet.has(k)) details.push({ line: 1, message: `${label}: TS 多出 "${k}"，Go 未定义` });
  }
  if (details.length === 0) return null;
  return {
    file: targetFile,
    score: details.length,
    summary: `${label} 契约不一致（${details.length} 项）`,
    details,
  };
}

export function check(ctx) {
  const reports = [];
  const { usageType, ipPrivacyFields } = ctx.config.contracts || {};
  if (usageType && ctx.allFiles.includes(usageType.goFile) && ctx.allFiles.includes(usageType.tsFile)) {
    const goSet = parseGoUsageTypes(ctx.readText(usageType.goFile));
    const tsSet = parseTsUsageTypes(ctx.readText(usageType.tsFile));
    const r = diffSets('UsageType', goSet, tsSet, usageType.tsFile);
    if (r) reports.push(r);
  }
  if (ipPrivacyFields && ctx.allFiles.includes(ipPrivacyFields.goFile) && ctx.allFiles.includes(ipPrivacyFields.tsFile)) {
    const goSet = parseGoStructJsonFields(ctx.readText(ipPrivacyFields.goFile), 'IPPrivacy');
    const tsSet = parseTsInterfaceFields(ctx.readText(ipPrivacyFields.tsFile), 'IPPrivacyFlags');
    const r = diffSets('IPPrivacy', goSet, tsSet, ipPrivacyFields.tsFile);
    if (r) reports.push(r);
  }
  return reports;
}
