import path from 'node:path';
import { analyzeGoFile } from '../core/go-scan.mjs';

export const meta = {
  id: 'package-cohesion',
  title: 'Go 包内聚度与超长函数控制',
  campaigns: ['3'],
  mode: 'ratchet',
  unit: 'count',
  why: '扁平大杂烩包让所有私有符号互相裸露，缺乏编译器强制边界；超长函数难以单次读懂与测试。',
  fixHint: '按业务域拆分为内聚子包（如 internal/ipintel、internal/scan），并拆分超长函数。',
};

export function check(ctx) {
  const cfg = ctx.config.budgets.goCohesion;
  if (!cfg) return [];
  const reports = [];

  const goByDir = new Map();
  for (const rel of ctx.allFiles) {
    if (!rel.endsWith('.go') || rel.endsWith('_test.go')) continue;
    const dir = path.posix.dirname(rel);
    let list = goByDir.get(dir);
    if (!list) { list = []; goByDir.set(dir, list); }
    list.push(rel);
  }

  const touchedDirs = new Set(
    ctx.targetFiles
      .filter((f) => f.endsWith('.go') && !f.endsWith('_test.go'))
      .map((f) => path.posix.dirname(f)),
  );

  for (const dir of [...touchedDirs].sort()) {
    const files = goByDir.get(dir) || [];
    if (files.length > cfg.maxFilesPerPackage) {
      reports.push({
        file: `${dir}/PACKAGE_COHESION`,
        score: files.length,
        summary: `包目录含 ${files.length} 个非测试 .go 文件（上限 ${cfg.maxFilesPerPackage}）`,
        details: [{ line: 1, message: `${dir} 下共 ${files.length} 个业务源码文件，建议按领域拆子包` }],
      });
    }
  }

  for (const rel of ctx.targetFiles) {
    if (!rel.endsWith('.go') || rel.endsWith('_test.go')) continue;
    const { funcs } = analyzeGoFile(ctx.readText(rel));
    const oversized = funcs.filter((fn) => fn.lines > cfg.maxFuncLines);
    if (oversized.length === 0) continue;
    reports.push({
      file: rel,
      score: oversized.length,
      summary: `包含 ${oversized.length} 个超过 ${cfg.maxFuncLines} 行的 Go 函数`,
      details: oversized.map((fn) => ({
        line: fn.startLine,
        message: `func ${fn.name}() 长度 ${fn.lines} 行（上限 ${cfg.maxFuncLines}）`,
      })),
    });
  }

  return reports;
}
