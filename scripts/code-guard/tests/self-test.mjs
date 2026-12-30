import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rankHotspots } from '../core/hotspots.mjs';
import { evaluateRule, tightenBaseline } from '../core/ratchet.mjs';
import { lineAt, loadTypeScript, parseTsScripts, walkAst } from '../core/ts-ast.mjs';
import { scanDefensiveNullish } from '../rules/defensive-nullish.mjs';
import { evaluateGoArchFile } from '../rules/go-arch-dag.mjs';
import { checkFeatureCrossImport } from '../rules/layer-boundaries.mjs';
import { scanEmptyCatchTS, scanEmptyErrGo } from '../rules/no-swallowed-error.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GUARD_DIR = path.resolve(HERE, '..');
const ROOT_DIR = path.resolve(GUARD_DIR, '../..');

function walkMjs(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkMjs(abs));
    else if (entry.isFile() && entry.name.endsWith('.mjs')) out.push(abs);
  }
  return out.sort();
}

export function runSelfTest() {
  const ts = loadTypeScript(ROOT_DIR);
  let passed = 0;
  const checkCase = (name, fn) => {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  };

  console.log('code-guard self-test:');

  checkCase('every .mjs file in scripts/code-guard/ is <= 160 lines', () => {
    const files = walkMjs(GUARD_DIR);
    assert.ok(files.length >= 10, `expected >= 10 files, got ${files.length}`);
    for (const abs of files) {
      const text = fs.readFileSync(abs, 'utf8');
      const nl = (text.match(/\n/g) || []).length;
      const lines = text.endsWith('\n') ? nl : nl + 1;
      assert.ok(lines <= 160, `${path.relative(ROOT_DIR, abs)} has ${lines} lines (limit 160)`);
    }
  });

  checkCase('Svelte <script> AST preserves exact original line numbers', () => {
    const sample = '<div>\n  <span>hi</span>\n</div>\n<script lang="ts">\nconst x = 1;\nconst y = 2;\n</script>\n';
    const [sf] = parseTsScripts(ts, 'Demo.svelte', sample);
    let yLine = 0;
    walkAst(ts, sf, (node) => {
      if (ts.isIdentifier(node) && node.text === 'y') yLine = lineAt(sf, node.getStart(sf));
    });
    assert.equal(yLine, 6, `expected y on line 6, got ${yLine}`);
  });

  checkCase('no-swallowed-error flags empty catch/if-err and respects allow marker', () => {
    const tsBad = 'try { a(); } catch {}\ntry { b(); } catch { /* code-guard: allow-empty-catch */ }\n';
    const hits = scanEmptyCatchTS(ts, 'sample.ts', tsBad);
    assert.equal(hits.length, 1);
    assert.equal(hits[0].line, 1);

    const goBad = 'package p\nfunc f() {\n\t// if err != nil {}\n\tif err != nil {}\n\tif err := g(); err != nil { }\n}\n';
    const goHits = scanEmptyErrGo(goBad);
    assert.deepEqual(goHits.map((h) => h.line), [4, 5]);
  });

  checkCase('defensive-nullish counts a?.b.c.d once and flags ?? ladder', () => {
    const sample = 'const x = a?.b.c.d;\nconst y = p ?? q ?? r;\n';
    const res = scanDefensiveNullish(ts, 'sample.ts', sample);
    assert.equal(res.optionalCount, 1);
    assert.equal(res.nullishCount, 2);
    assert.equal(res.ladderCount, 1);
    assert.equal(res.ladderLines[0].line, 2);
  });

  checkCase('ratchet blocks new/worse debt and tighten only moves down', () => {
    const meta = { id: 'demo', mode: 'ratchet' };
    const ctx = { isFiltered: false, targetSet: new Set(), targetFiles: [] };
    const base = { demo: { 'a.ts': 10, 'b.ts': 5, 'c.ts': 3 } };
    const reports = [
      { file: 'a.ts', score: 10, summary: '', details: [] },
      { file: 'b.ts', score: 7, summary: '', details: [] },
      { file: 'c.ts', score: 1, summary: '', details: [] },
      { file: 'new.ts', score: 2, summary: '', details: [] },
    ];
    const evalRes = evaluateRule(meta, reports, base, ctx);
    assert.deepEqual(evalRes.blocking.map((r) => r.file).sort(), ['b.ts', 'new.ts']);
    assert.deepEqual(evalRes.debt.map((r) => r.file), ['a.ts']);
    assert.deepEqual(evalRes.improved.map((r) => r.file), ['c.ts']);

    const clearedRes = evaluateRule(meta, [{ file: 'a.ts', score: 8, summary: '', details: [] }], base, ctx);
    const { next, lowered, removed } = tightenBaseline(base, [clearedRes]);
    assert.equal(lowered, 1);
    assert.equal(removed, 2);
    assert.deepEqual(next, { demo: { 'a.ts': 8 } });
  });

  checkCase('rankHotspots multiplies rule score by (1 + commits60d) and sums repeat rules', () => {
    const fakeResults = [{
      meta: { id: 'defensive-nullish', mode: 'ratchet' },
      blocking: [{ file: 'hot.ts', score: 10 }],
      debt: [
        { file: 'cold.ts', score: 100 },
        { file: 'hot.ts', score: 20 },
      ],
      improved: [],
    }];
    const ranked = rankHotspots(fakeResults, { 'cold.ts': 0, 'hot.ts': 5 });
    assert.equal(ranked[0].file, 'hot.ts');
    assert.equal(ranked[0].rules['defensive-nullish'], 30);
    assert.equal(ranked[0].hotspotScore, 180);
    assert.equal(ranked[1].file, 'cold.ts');
    assert.equal(ranked[1].hotspotScore, 100);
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

  checkCase('layer-boundaries allows ../../lib/* and blocks cross-feature internals', () => {
    const p = 'client/src/features/';
    assert.equal(checkFeatureCrossImport(`${p}home/a.ts`, '../../lib/api', p), null);
    assert.equal(checkFeatureCrossImport(`${p}home/a.ts`, '../radar/index', p), null);
    assert.ok(checkFeatureCrossImport(`${p}home/a.ts`, '../radar/radarGeometry', p));
    assert.ok(checkFeatureCrossImport(`${p}home/a.ts`, '../../features/radar/geom', p));
  });

  console.log(`PASSED: ${passed} self-tests.`);
}
