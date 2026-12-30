import assert from 'node:assert/strict';
import { lineAt, parseTsScripts, walkAst } from '../core/ts-ast.mjs';
import { evaluateGoArchFile } from '../rules/go-arch-dag.mjs';
import { checkDirectStorageAccess, checkFeatureCrossImport } from '../rules/layer-boundaries.mjs';
import { scanNestedTernaries } from '../rules/no-nested-ternary.mjs';
import { scanRedundantHasOwn } from '../rules/no-redundant-hasown.mjs';
import { scanEmptyCatchTS, scanEmptyErrGo } from '../rules/no-swallowed-error.mjs';
import { verifyTaxonomyParity } from '../rules/taxonomy-i18n-sync.mjs';

export function registerRuleTests(ts, checkCase) {
  checkCase('no-swallowed-error flags empty & silent-return catches and respects allow marker', () => {
    const tsBad = [
      'try { a(); } catch {}',
      'try { b(); } catch { /* code-guard: allow-empty-catch */ }',
      'function f() { try { return c(); } catch { return null; } }',
      'function g() { try { return c(); } catch { /* code-guard: allow-empty-catch */ return null; } }',
      'function h() { try { return c(); } catch { return []; } }',
      'function i() { try { return c(); } catch { return (null); } }',
      'function j() { try { return c(); } catch { return void 0; } }',
      'function k() { try { return c(); } catch { return new Set(); } }',
    ].join('\n');
    const hits = scanEmptyCatchTS(ts, 'sample.ts', tsBad);
    assert.deepEqual(hits.map((h) => h.line), [1, 3, 5, 6, 7, 8]);

    const goBad = 'package p\nfunc f() {\n\t// if err != nil {}\n\tif err != nil {}\n\tif err := g(); err != nil { }\n}\n';
    assert.deepEqual(scanEmptyErrGo(goBad).map((h) => h.line), [4, 5]);
  });

  checkCase('go-arch-dag flags reverse, sibling L4, retired, and testutil prod imports', () => {
    const cfg = {
      modulePrefix: 'detect-radar/',
      retiredPackages: ['internal/service'],
      testOnlyPackages: ['internal/testutil'],
      noSiblingImportsAtLayers: [2, 4],
      layers: { 'internal/model': 0, 'internal/ipintel': 3, 'internal/scan': 4, 'internal/dnsleak': 4, 'internal/handler': 5 },
    };
    const bad = 'package dnsleak\nimport (\n  "detect-radar/internal/scan"\n  "detect-radar/internal/service"\n  "detect-radar/internal/testutil"\n)\n';
    assert.equal(evaluateGoArchFile('server/internal/dnsleak/x.go', bad, cfg).length, 3);
    const okExt = 'package dnsleak_test\nimport (\n  "detect-radar/internal/scan"\n  "detect-radar/internal/testutil"\n)\n';
    assert.equal(evaluateGoArchFile('server/internal/dnsleak/x_test.go', okExt, cfg).length, 0);
    const badUp = 'package ipintel\nimport "detect-radar/internal/handler"\n';
    assert.equal(evaluateGoArchFile('server/internal/ipintel/x.go', badUp, cfg).length, 1);
    const ignored = [
      'package ipintel',
      '// import "detect-radar/internal/service"',
      'import (',
      '  // "detect-radar/internal/handler"',
      '  /* "detect-radar/internal/service" */',
      ')',
      'const doc = `\nimport "detect-radar/internal/service"\n`',
    ].join('\n');
    assert.equal(evaluateGoArchFile('server/internal/ipintel/doc.go', ignored, cfg).length, 0);
  });

  checkCase('layer-boundaries enforces feature slices and safeBrowser storage gateway', () => {
    const p = 'client/src/features/';
    assert.equal(checkFeatureCrossImport(`${p}home/a.ts`, '../../lib/api', p), null);
    assert.equal(checkFeatureCrossImport(`${p}home/a.ts`, '../radar/index', p), null);
    assert.ok(checkFeatureCrossImport(`${p}home/a.ts`, '../radar/radarGeometry', p));
    assert.ok(checkFeatureCrossImport(`${p}home/a.ts`, '../../features/radar/geom', p));

    const storageSample = [
      'window.localStorage.getItem("k");',
      'sessionStorage.setItem("k","v");',
      'self.localStorage.clear();',
      'window["sessionStorage"].removeItem("k");',
      'const obj = { localStorage: 1 };',
      'class Demo { localStorage() {} }',
    ].join('\n');
    const [sf] = parseTsScripts(ts, 'a.ts', storageSample);
    const storageLines = [];
    walkAst(ts, sf, (node) => {
      if (checkDirectStorageAccess(ts, sf, node)) storageLines.push(lineAt(sf, node.getStart(sf)));
    });
    assert.deepEqual(storageLines, [1, 2, 3, 4]);

    const astroSample = '<script is:inline>catch {}</script>\n<script>\nconst x = 1;\n</script>\n';
    const astroSources = parseTsScripts(ts, 'Page.astro', astroSample);
    assert.equal(astroSources.length, 1);
    let xLine = 0;
    walkAst(ts, astroSources[0], (node) => {
      if (ts.isIdentifier(node) && node.text === 'x') xLine = lineAt(astroSources[0], node.getStart(astroSources[0]));
    });
    assert.equal(xLine, 3);
  });

  checkCase('no-redundant-hasown flags ternary Object.hasOwn lookup boilerplate only', () => {
    const sample = [
      'const a = Object.hasOwn(map, k) ? map[k] : fallback;',
      'const b = Object.hasOwn(map, k) ? map[k] as string : "";',
      'const ok = typeof v === "string" && Object.hasOwn(map, v);',
      'if (Object.hasOwn(map, k)) return map[k];',
    ].join('\n');
    const hits = scanRedundantHasOwn(ts, 'sample.ts', sample);
    assert.deepEqual(hits.map((h) => h.line), [1, 2]);
  });

  checkCase('no-nested-ternary flags depth >= 3 outermost ternaries only', () => {
    const sample = [
      'const ok = a ? b : c ? d : e;',
      'const bad3 = a ? b : c ? d : e ? f : g;',
      'const bad4 = a ? (b ? c : d) : (e ? (f ? g : h) : i);',
    ].join('\n');
    const hits = scanNestedTernaries(ts, 'sample.ts', sample, 3);
    assert.deepEqual(hits.map((h) => h.line), [2, 3]);
  });

  checkCase('taxonomy-i18n-sync accepts aligned SSOT and flags drift/duplicates/legacy keys', () => {
    const zh = {
      hosting: '数据中心', residential: '住宅固网', satellite: '住宅卫星', cellular: '移动蜂窝',
      isp: '综合运营商', transit: '骨干网', business: '企业网络', education: '教育网',
      government: '政府机构', traveler: '公共热点', relay: '隐私中继', unknown: '未知',
    };
    const en = {
      hosting: 'Datacenter', residential: 'Residential', satellite: 'Satellite', cellular: 'Mobile',
      isp: 'ISP', transit: 'Transit', business: 'Business', education: 'Education',
      government: 'Government', traveler: 'Public Access', relay: 'Privacy Relay', unknown: 'Unknown',
    };
    const toBlock = (m) => Object.entries(m).map(([k, v]) => `  ${k}: '${v}',`).join('\n');
    const toGo = (m) => JSON.stringify(Object.fromEntries(Object.entries(m).filter(([k]) => k !== 'transit').map(([k, v]) => [`ip_type.${k}`, v])));
    const toSwift = (m) => Object.entries(m).filter(([k]) => k !== 'relay').map(([k, v]) => `case .${k}: return "${v}"`).join('\n');
    const good = {
      common: { zh: `usageType: {\n${toBlock(zh)}\n}`, en: `usageType: {\n${toBlock(en)}\n}` },
      tools: { zh: 'ipCheck: { resultAria: "ok", origin: {} }' },
      home: { zh: 'identity: { exitTag: {} }' },
      goLocales: { zh: toGo(zh), en: toGo(en) },
      ipCheckTs: 'type IPCheckUsageType = PublicUsageType | typeof USAGE_KIND.TRANSIT;',
      goModel: 'func (i *IPIntel) EffectiveIPType() IPUsageKind { return IPUsageUnknown }',
      goScan: 'type IdentityAnalysis struct { IPType IPUsageKind }',
      swift: `func label(language: AppLanguage) -> String {\nif language == .en {\n${toSwift(en)}\n}\n${toSwift(zh)}\n}`,
      panel: `var USAGE_LABELS = { zh: {\n${toBlock(zh)}\n}, en: {\n${toBlock(en)}\n} };`,
    };
    assert.deepEqual(verifyTaxonomyParity(good), []);
    const bad = {
      ...good,
      tools: { zh: 'ipCheck: {\n  resultAria: "ok",\n  usage: { hosting: "机房" },\n}' },
      home: { zh: 'entityType: { hosting: "机房" }' },
      goLocales: { zh: JSON.stringify({ ...JSON.parse(toGo(zh)), 'ip_type.datacenter': '数据中心', 'ip_type.business': '商业' }) },
      ipCheckTs: "type IPCheckUsageType = 'hosting' | 'residential';",
    };
    const issues = verifyTaxonomyParity(bad);
    assert.ok(issues.some((i) => i.file.endsWith('tools.ts')));
    assert.ok(issues.some((i) => i.file.endsWith('home.ts')));
    assert.ok(issues.some((i) => i.message.includes('ip_type.datacenter')));
    assert.ok(issues.some((i) => i.message.includes('business')));
    assert.ok(issues.some((i) => i.file.endsWith('ipCheck.ts')));
  });
}
