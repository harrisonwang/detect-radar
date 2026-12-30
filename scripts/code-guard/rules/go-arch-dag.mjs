import path from 'node:path';
import { stripGoCommentsAndStrings } from '../core/go-scan.mjs';

export const meta = {
  id: 'go-arch-dag',
  title: 'Go 子包单向依赖（DAG）与退役/测试包隔离',
  campaigns: ['3'],
  mode: 'enforce',
  unit: 'violations',
  why: '反向依赖、同层网状互调、遗留透传旧包或业务代码误引 testutil 会迅速瓦解模块边界。',
  fixHint: '遵循 config.mjs goArchDag 分层方向（L0→L6），下沉共享契约到 model/util，或使用消费方最小接口解耦。',
};

function lineAt(text, index) {
  let line = 1;
  for (let i = 0; i < index; i++) {
    if (text[i] === '\n') line++;
  }
  return line;
}

function stripCommentsKeepLines(s) {
  return s
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, (m) => ' '.repeat(m.length));
}

export function extractGoInternalImports(src, modulePrefix) {
  const clean = stripGoCommentsAndStrings(src);
  const pkgMatch = clean.match(/\bpackage\s+([A-Za-z_][A-Za-z0-9_]*)/);
  const packageName = pkgMatch ? pkgMatch[1] : '';
  const imports = [];

  const blockRe = /\bimport\s*\(([\s\S]*?)\)/g;
  let m;
  while ((m = blockRe.exec(clean)) !== null) {
    const startIdx = m.index + m[0].indexOf('(') + 1;
    const rawBody = stripCommentsKeepLines(src.slice(startIdx, startIdx + m[1].length));
    const specRe = /"([^"]+)"|`([^`]+)`/g;
    let sm;
    while ((sm = specRe.exec(rawBody)) !== null) {
      const full = sm[1] ?? sm[2];
      if (full.startsWith(modulePrefix)) {
        imports.push({ pkg: full.slice(modulePrefix.length), line: lineAt(src, startIdx + sm.index) });
      }
    }
  }

  const singleRe = /(?:^|\n)[ \t]*import\s+(?:[A-Za-z_][A-Za-z0-9_]*\s+|\.\s+|_\s+)?(?=\s)/g;
  while ((m = singleRe.exec(clean)) !== null) {
    const stmtStart = m.index + m[0].indexOf('import');
    const lineEnd = src.indexOf('\n', stmtStart);
    const stmt = stripCommentsKeepLines(src.slice(stmtStart, lineEnd === -1 ? src.length : lineEnd));
    const spec = stmt.match(/\bimport\s+(?:[A-Za-z_][A-Za-z0-9_]*\s+|\.\s+|_\s+)?(?:"([^"]+)"|`([^`]+)`)/);
    if (!spec) continue;
    const full = spec[1] ?? spec[2];
    if (full.startsWith(modulePrefix)) {
      imports.push({ pkg: full.slice(modulePrefix.length), line: lineAt(src, stmtStart) });
    }
  }
  return { packageName, imports };
}

export function evaluateGoArchFile(rel, src, cfg) {
  if (!rel.startsWith('server/') || !rel.endsWith('.go')) return [];
  const pkgPath = path.posix.dirname(rel.slice('server/'.length));
  const isTest = rel.endsWith('_test.go');
  const { packageName, imports } = extractGoInternalImports(src, cfg.modulePrefix);
  const isExtTest = isTest && packageName.endsWith('_test');
  const details = [];

  if (cfg.retiredPackages.includes(pkgPath)) {
    details.push({ line: 1, message: `退役包目录 ${pkgPath} 禁止保留任何 Go 文件` });
  }
  const myLayer = cfg.layers[pkgPath];
  if (myLayer === undefined && !isTest && !cfg.testOnlyPackages.includes(pkgPath) && !cfg.retiredPackages.includes(pkgPath)) {
    details.push({ line: 1, message: `包 ${pkgPath} 未在 goArchDag.layers 中登记层级` });
  }

  for (const imp of imports) {
    if (cfg.retiredPackages.includes(imp.pkg)) {
      details.push({ line: imp.line, message: `禁止导入已退役包 ${imp.pkg}` });
      continue;
    }
    if (!isTest && cfg.testOnlyPackages.includes(imp.pkg)) {
      details.push({ line: imp.line, message: `业务代码禁止导入测试专用包 ${imp.pkg}` });
      continue;
    }
    if (cfg.testOnlyPackages.includes(imp.pkg)) continue;
    const impLayer = cfg.layers[imp.pkg];
    if (impLayer === undefined) {
      details.push({ line: imp.line, message: `导入了未登记层级的内部包 ${imp.pkg}` });
      continue;
    }
    if (myLayer === undefined) continue;
    if (isExtTest) {
      if (myLayer < 5 && impLayer >= 5) {
        details.push({ line: imp.line, message: `外部测试包 ${pkgPath}(L${myLayer}) 禁止导入上层 ${imp.pkg}(L${impLayer})` });
      }
      continue;
    }
    if (impLayer > myLayer) {
      details.push({ line: imp.line, message: `禁止反向依赖：${pkgPath}(L${myLayer}) -> ${imp.pkg}(L${impLayer})` });
    } else if (impLayer === myLayer && imp.pkg !== pkgPath && cfg.noSiblingImportsAtLayers.includes(myLayer)) {
      details.push({ line: imp.line, message: `同层 L${myLayer} 禁止兄弟互调：${pkgPath} -> ${imp.pkg}` });
    }
  }
  return details;
}

export function check(ctx) {
  const cfg = ctx.config.goArchDag;
  if (!cfg) return [];
  const reports = [];
  for (const rel of ctx.targetFiles) {
    const details = evaluateGoArchFile(rel, ctx.readText(rel), cfg);
    if (details.length > 0) {
      reports.push({
        file: rel,
        score: details.length,
        summary: `Go 架构 DAG 违规（${details.length} 处）`,
        details,
      });
    }
  }
  return reports;
}
