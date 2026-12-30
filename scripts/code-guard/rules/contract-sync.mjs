import { buildGeneratedSource, parseGoContracts } from '../../sync-contracts.mjs';

export const meta = {
  id: 'contract-sync',
  title: 'Go model ↔ TS types 与自动生成契约零漂移',
  campaigns: ['2'],
  mode: 'enforce',
  unit: 'mismatches',
  why: '前后端手写双份枚举或字段会造成静默漂移，迫使前端堆砌防御性兜底。',
  fixHint: '同步对齐 server/internal/model/ipintel.go 与 client/src/lib/types.ts，并运行 node scripts/sync-contracts.mjs。',
};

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

function diffSets(label, goKeys, tsSet, targetFile, exact = true) {
  const goSet = new Set(goKeys);
  const details = [];
  for (const k of [...goSet].sort()) {
    if (!tsSet.has(k)) details.push({ line: 1, message: `${label}: Go 存在 "${k}"，TS 缺失` });
  }
  if (exact) {
    for (const k of [...tsSet].sort()) {
      if (!goSet.has(k)) details.push({ line: 1, message: `${label}: TS 多出 "${k}"，Go 未定义` });
    }
  }
  if (details.length === 0) return null;
  return {
    file: targetFile,
    score: details.length,
    summary: `${label} 契约不一致（${details.length} 项）`,
    details,
  };
}

function checkTypesReExports(tsText, targetFile) {
  const details = [];
  const hasImport = /import\s+type\s*\{(?=[^}]*\bIPOriginStatus\b)(?=[^}]*\bPublicUsageType\b)(?=[^}]*\bUsageType\b)[^}]*\}\s*from\s*['"]\.\/generated\/apiContracts['"]/.test(tsText);
  const hasExport = /export\s+type\s*\{(?=[^}]*\bIPOriginStatus\b)(?=[^}]*\bPublicUsageType\b)(?=[^}]*\bUsageType\b)[^}]*\}/.test(tsText);
  if (!hasImport || !hasExport) {
    details.push({ line: 1, message: 'types.ts 必须从 ./generated/apiContracts 导入并重导出 PublicUsageType / UsageType / IPOriginStatus' });
  }
  for (const typeName of ['PublicUsageType', 'UsageType', 'IPOriginStatus']) {
    if (new RegExp(`export\\s+type\\s+${typeName}\\s*=`).test(tsText)) {
      details.push({ line: 1, message: `types.ts 禁止手写 ${typeName} 联合类型，应复用 generated/apiContracts` });
    }
  }
  if (details.length === 0) return null;
  return {
    file: targetFile,
    score: details.length,
    summary: `types.ts 未复用自动生成契约（${details.length} 项）`,
    details,
  };
}

export function check(ctx) {
  const contracts = parseGoContracts(ctx.rootDir);
  if (!contracts) return [];

  const reports = [];
  const generatedRel = 'client/src/lib/generated/apiContracts.ts';
  if (ctx.allFiles.includes(generatedRel)) {
    const expected = buildGeneratedSource(ctx.rootDir);
    if (ctx.readText(generatedRel) !== expected) {
      reports.push({
        file: generatedRel,
        score: 1,
        summary: '自动生成的契约文件与 Go 模型不同步',
        details: [{ line: 1, message: '请运行 node scripts/sync-contracts.mjs 重新生成' }],
      });
    }
  } else {
    reports.push({
      file: generatedRel,
      score: 1,
      summary: '缺少自动生成的契约文件',
      details: [{ line: 1, message: '请运行 node scripts/sync-contracts.mjs 生成' }],
    });
  }

  const tsFile = ctx.config.contracts?.usageType?.tsFile || 'client/src/lib/types.ts';
  if (!ctx.allFiles.includes(tsFile)) return reports;
  const tsText = ctx.readText(tsFile);

  const reExportReport = checkTypesReExports(tsText, tsFile);
  if (reExportReport) reports.push(reExportReport);

  const checks = [
    ['IPPrivacy', contracts.privacyKeys, 'IPPrivacyFlags', true],
    ['IPOrigin', contracts.originKeys, 'IPOrigin', true],
    ['TCPConnectionInfo', contracts.tcpKeys, 'TCPConnectionInfo', true],
    ['IPLookupResult', contracts.lookupKeys, 'IPLookupResponse', true],
    ['IPIntel', contracts.intelKeys, 'NetworkIdentity', false],
  ];
  for (const [label, goKeys, ifaceName, exact] of checks) {
    const r = diffSets(label, goKeys, parseTsInterfaceFields(tsText, ifaceName), tsFile, exact);
    if (r) reports.push(r);
  }
  return reports;
}
