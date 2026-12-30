import { analyzeGoFile } from '../core/go-scan.mjs';
import { isScriptFile, lineAt, loadTypeScript, parseTsScripts, walkAst } from '../core/ts-ast.mjs';

export const meta = {
  id: 'no-swallowed-error',
  title: '禁止静默吞错（空 catch / 空 if err != nil）',
  campaigns: ['2', '3'],
  mode: 'ratchet',
  unit: 'occurrences',
  why: '静默吞错会把真实故障伪装成空数据或默认态，大幅提高排障成本。',
  fixHint: '显式向上传播错误或记录失败状态；确属预期无害失败时注明原因与 code-guard: allow-empty-catch。',
};

const ALLOW_MARKER = 'code-guard: allow-empty-catch';

export function scanEmptyCatchTS(ts, relPath, text) {
  const details = [];
  for (const sf of parseTsScripts(ts, relPath, text)) {
    walkAst(ts, sf, (node) => {
      if (!ts.isCatchClause(node) || node.block.statements.length > 0) return;
      const rawBlock = sf.text.slice(node.block.getStart(sf), node.block.getEnd());
      if (rawBlock.includes(ALLOW_MARKER)) return;
      details.push({
        line: lineAt(sf, node.getStart(sf)),
        message: '空的 catch {} 块（静默吞错）',
      });
    });
  }
  return details;
}

export function scanEmptyErrGo(text) {
  const { emptyErrChecks } = analyzeGoFile(text);
  return emptyErrChecks.map((line) => ({
    line,
    message: '空的 if err != nil {} 块（静默吞错）',
  }));
}

export function check(ctx) {
  const reports = [];
  let ts = null;

  for (const rel of ctx.targetFiles) {
    if (rel.startsWith('scripts/code-guard/tests/')) continue;
    let details = [];
    if (isScriptFile(rel) && !rel.endsWith('.test.ts')) {
      ts = ts || loadTypeScript(ctx.rootDir);
      details = scanEmptyCatchTS(ts, rel, ctx.readText(rel));
    } else if (rel.endsWith('.go') && !rel.endsWith('_test.go')) {
      details = scanEmptyErrGo(ctx.readText(rel));
    }
    if (details.length > 0) {
      reports.push({
        file: rel,
        score: details.length,
        summary: `发现 ${details.length} 处静默吞错`,
        details,
      });
    }
  }

  return reports;
}
