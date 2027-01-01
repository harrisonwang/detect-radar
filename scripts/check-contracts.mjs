#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT_DIR = path.join(ROOT, 'client');
const DIST_DIR = path.join(CLIENT_DIR, 'dist');

const errors = [];
const fail = (msg) => errors.push(msg);

async function walk(dir, predicate = () => true) {
  const out = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', '.git', '.astro', '.build', 'dist'].includes(entry.name)) continue;
      out.push(...(await walk(full, predicate)));
    } else if (entry.isFile() && predicate(full)) {
      out.push(full);
    }
  }
  return out;
}

async function walkDistHtml(dir) {
  const out = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await walkDistHtml(full)));
    } else if (entry.isFile() && entry.name.endsWith('.html')) {
      out.push(full);
    }
  }
  return out;
}

function parseSitemap(xml) {
  const map = new Map();
  for (const m of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const block = m[1];
    const loc = block.match(/<loc>([^<]+)<\/loc>/)?.[1];
    const lastmod = block.match(/<lastmod>([^<]+)<\/lastmod>/)?.[1];
    if (!loc) continue;
    const pathname = new URL(loc).pathname;
    map.set(pathname, lastmod ?? null);
  }
  return map;
}

function stripScriptsAndStyles(html) {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
}

function checkDomNesting(html, relPath) {
  const VOID = new Set([
    'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
    'link', 'meta', 'param', 'source', 'track', 'wbr',
  ]);
  const clean = stripScriptsAndStyles(html).replace(/<!--[\s\S]*?-->/g, '');
  const stack = [];
  let inNoscript = false;

  const tagRe = /<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^<>]*?)?)\s*\/?>/g;
  for (const m of clean.matchAll(tagRe)) {
    const full = m[0];
    const tag = m[1].toLowerCase();
    const attrs = m[2] ?? '';
    const isClose = full.startsWith('</');
    const isSelfClose = full.endsWith('/>') || VOID.has(tag);
    const hasNoSnippet = /\bdata-nosnippet\b/i.test(attrs);

    if (isClose) {
      if (tag === 'noscript') inNoscript = false;
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag === tag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    if (inNoscript && hasNoSnippet) {
      fail(`${relPath}: data-nosnippet found INSIDE <noscript> (must wrap outer <div data-nosnippet><noscript>...)`);
    }

    const ancestorNoSnippet = stack.some((item) => item.noSnippet);

    if (hasNoSnippet && (tag === 'body' || tag === 'main' || /\bmin-h-screen\b/.test(attrs))) {
      fail(`${relPath}: blanket data-nosnippet on top-level <${tag}> container`);
    }
    if (tag === 'h1' && (hasNoSnippet || ancestorNoSnippet)) {
      fail(`${relPath}: <h1> must not be wrapped in data-nosnippet`);
    }
    if (tag === 'noscript' && !ancestorNoSnippet) {
      fail(`${relPath}: <noscript> must be wrapped in an outer element with data-nosnippet`);
    }

    if (!isSelfClose) {
      stack.push({ tag, noSnippet: hasNoSnippet });
      if (tag === 'noscript') inNoscript = true;
    }
  }
}

async function checkBuiltSite() {
  try {
    await stat(DIST_DIR);
  } catch {
    fail('client/dist missing — run `cd client && npm run build` first');
    return;
  }

  const astroCfg = await readFile(path.join(CLIENT_DIR, 'astro.config.mjs'), 'utf8');
  if (!/trailingSlash\s*:\s*['"]always['"]/.test(astroCfg)) {
    fail('client/astro.config.mjs must keep trailingSlash: "always"');
  }

  const sitemapXml = await readFile(path.join(DIST_DIR, 'sitemap.xml'), 'utf8');
  const sitemapDates = parseSitemap(sitemapXml);
  if (sitemapDates.size === 0) {
    fail('client/dist/sitemap.xml contains 0 URLs');
  }

  const CORE_TOOLS = new Set([
    '/', '/en/', '/de/', '/ja/', '/ip/', '/en/ip/', '/de/ip/', '/ja/ip/',
    '/dns-leak-test/', '/en/dns-leak-test/', '/de/dns-leak-test/', '/ja/dns-leak-test/',
    '/webrtc-leak-test/', '/en/webrtc-leak-test/', '/de/webrtc-leak-test/', '/ja/webrtc-leak-test/',
    '/ipv6-leak-test/', '/en/ipv6-leak-test/', '/de/ipv6-leak-test/', '/ja/ipv6-leak-test/',
    '/split-routing-test/', '/en/split-routing-test/', '/de/split-routing-test/', '/ja/split-routing-test/',
  ]);

  const htmlFiles = (await walkDistHtml(DIST_DIR)).sort();
  if (htmlFiles.length === 0) {
    fail('No built HTML files found in client/dist');
    return;
  }

  const builtRoutes = new Set(
    htmlFiles.map((f) => '/' + path.relative(DIST_DIR, f).replace(/index\.html$/, '').replace(/\\/g, '/')),
  );

  for (const m of sitemapXml.matchAll(/<xhtml:link\b[^>]*rel="alternate"[^>]*href="([^"]+)"/g)) {
    const targetPath = new URL(m[1]).pathname;
    if (!builtRoutes.has(targetPath)) {
      fail(`sitemap.xml: xhtml:link hreflang points to missing route ${targetPath}`);
    }
  }

  for (const htmlFile of htmlFiles) {
    const rel = '/' + path.relative(DIST_DIR, htmlFile).replace(/index\.html$/, '').replace(/\\/g, '/');
    const html = await readFile(htmlFile, 'utf8');
    const cleanBody = stripScriptsAndStyles(html);

    const h1Count = (cleanBody.match(/<h1\b/gi) ?? []).length;
    if (h1Count !== 1) fail(`${rel}: expected exactly 1 <h1>, found ${h1Count}`);
    if (!/<meta\s+name="description"\s+content="[^"]+"/i.test(html)) fail(`${rel}: missing non-empty <meta name="description">`);
    checkDomNesting(html, rel);
    if (rel === '/404.html') {
      if (!/<meta\s+name="robots"\s+content="[^"]*noindex/i.test(html)) fail('/404.html: must set noindex');
      continue;
    }
    for (const m of html.matchAll(/<link\b[^>]*rel="alternate"[^>]*hreflang="([^"]+)"[^>]*href="([^"]+)"/gi)) {
      const targetPath = new URL(m[2]).pathname;
      if (!builtRoutes.has(targetPath)) {
        fail(`${rel}: hreflang="${m[1]}" points to missing route ${targetPath}`);
      }
    }

    const expectedLastmod = sitemapDates.get(rel);
    if (!expectedLastmod) {
      fail(`${rel}: missing from client/dist/sitemap.xml or missing <lastmod>`);
    } else {
      const dmMatches = [...html.matchAll(/"dateModified"\s*:\s*"([^"]+)"/g)].map((m) => m[1]);
      if (dmMatches.length === 0) {
        fail(`${rel}: missing JSON-LD dateModified`);
      }
      for (const dm of dmMatches) {
        if (dm !== expectedLastmod) {
          fail(`${rel}: JSON-LD dateModified (${dm}) !== sitemap lastmod (${expectedLastmod})`);
        }
      }
      const metaMod = html.match(/<meta\s+property="article:modified_time"\s+content="([^"]+)"/i)?.[1];
      if (metaMod && metaMod !== expectedLastmod) {
        fail(`${rel}: article:modified_time (${metaMod}) !== sitemap lastmod (${expectedLastmod})`);
      }
    }

    if (CORE_TOOLS.has(rel)) {
      if (!/"featureList"\s*:\s*\[/.test(html)) {
        fail(`${rel}: core tool page missing JSON-LD featureList`);
      }
      if (/"@type"\s*:\s*"FAQPage"/.test(html)) {
        fail(`${rel}: core tool page must not attach FAQPage JSON-LD`);
      }
      if (/<details\b/i.test(cleanBody)) {
        fail(`${rel}: core tool page must not bolt on <details> FAQ/accordion blocks`);
      }
      const h23 = cleanBody.match(/<h[23]\b/gi) ?? [];
      if (h23.length > 0) {
        fail(`${rel}: core tool page must not use <h2>/<h3> inside cards/sidebars (found ${h23.length})`);
      }
      const mainChunk = cleanBody.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? cleanBody;
      if (/<table\b/i.test(mainChunk)) {
        fail(`${rel}: core tool page must not bolt on static <table> criteria tables; keep methodology in /about/`);
      }
      const asideCount = (mainChunk.match(/<aside\b/gi) ?? []).length;
      const isHome = rel === '/' || rel === '/en/' || rel === '/de/' || rel === '/ja/';
      const maxAsides = isHome ? 0 : 1;
      if (asideCount > maxAsides) {
        fail(`${rel}: core tool page exceeds static <aside> ceiling (${asideCount} > ${maxAsides}); keep tool single-screen and link guides inline`);
      }
      const mainTextLen = mainChunk.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().length;
      if (mainTextLen < 120) fail(`${rel}: core tool page static <main> text too thin (${mainTextLen} < 120 chars; triggers CSR_EMPTY_BODY)`);
      const isWide = rel.startsWith('/en/') || rel.startsWith('/de/');
      const maxChars = isHome ? (isWide ? 500 : 300) : (isWide ? 950 : 550);
      if (mainTextLen > maxChars) {
        fail(`${rel}: core tool page static <main> text too verbose (${mainTextLen} > ${maxChars} chars); move prose to /about/ or /guides/`);
      }
    }

    // Verify any CSS emitted for client:load entrypoints is linked in <head>
    const headEnd = html.indexOf('</head>');
    const headHtml = headEnd >= 0 ? html.slice(0, headEnd) : '';
    const linkedCss = new Set(
      [...headHtml.matchAll(/<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["']/gi)].map((m) => m[1])
    );
    for (const m of html.matchAll(/<astro-island\b[^>]*>/g)) {
      const tag = m[0];
      if (!/\bclient=["']load["']/.test(tag)) continue;
      const compUrl = tag.match(/\bcomponent-url=["']([^"']+)["']/)?.[1];
      if (!compUrl || !compUrl.startsWith('/_astro/')) continue;
      const jsPath = path.join(DIST_DIR, compUrl.replace(/^\/+/, ''));
      if (!existsSync(jsPath)) { fail(`${rel}: missing client:load bundle ${compUrl}`); continue; }
      const js = await readFile(jsPath, 'utf8');
      for (const cssMatch of js.matchAll(/["'](\.?\.?\/[^"']+\.css)["']/g)) {
        const resolved = new URL(cssMatch[1], `https://detectradar.local${compUrl}`).pathname;
        if (!linkedCss.has(resolved)) {
          fail(`${rel}: client:load bundle ${compUrl} references unlinked CSS ${resolved}`);
        }
      }
    }
  }

  // Verify dev-only demo fixtures never leak into production bundles
  const astroAssetsDir = path.join(DIST_DIR, '_astro');
  if (!existsSync(astroAssetsDir)) {
    fail('client/dist/_astro directory missing');
  } else {
    for (const bundle of await walk(astroAssetsDir, (p) => p.endsWith('.js'))) {
      const code = await readFile(bundle, 'utf8');
      if (/\b(?:DEV_DEMO_PRESETS|DEMO_PRESETS|buildDevDemoScan|ss-clean|d-worst)\b|dev-demo-/.test(code)) {
        fail(`${path.relative(ROOT, bundle)}: production bundle leaked dev-only demo code`);
      }
    }
  }
}

async function checkSvelteSource() {
  const svelteFiles = await walk(path.join(CLIENT_DIR, 'src', 'components'), (p) => p.endsWith('.svelte'));
  const viewFiles = await walk(path.join(CLIENT_DIR, 'src', 'views'), (p) => p.endsWith('.astro'));
  const uiFiles = [...svelteFiles, ...viewFiles];
  for (const file of uiFiles) {
    const rel = path.relative(ROOT, file);
    const src = await readFile(file, 'utf8');
    if (file.endsWith('.svelte') && /<h[23]\b/i.test(src)) {
      fail(`${rel}: real-time diagnostic/tool components must use <p>, not <h2>/<h3>`);
    }
    const isConditionalReportChild =
      rel.startsWith('client/src/components/report/') && !rel.endsWith('/AppHeader.svelte');
    if (isConditionalReportChild && /<style\b/i.test(src)) {
      fail(`${rel}: conditional child inside client:load island must place styles in client/src/styles/global.css`);
    }
    if (file.endsWith('.svelte') && /reveal(?:Exit|ed)\s*\?\s*(?!compactIPv6\()[^:?\n]*:\s*maskIP(?:sInText)?\s*\(/.test(src)) {
      fail(`${rel}: raw revealed-IP ternary bypasses displayIP/displayIPsInText (see DESIGN.md)`);
    }
    for (const btnMatch of src.matchAll(/<button\b[^>]*>/gi)) {
      const tag = btnMatch[0];
      const stripped = tag.replace(/\{[^}]*\}/g, '={expr}');
      if (/\sdisabled(?:\s*=\s*(?:["'](?:|disabled|true)["']))?(?=[\s/>])/i.test(stripped) || /\sdisabled\s*=\s*\{\s*true\s*\}/i.test(tag)) {
        fail(`${rel}: hardcoded disabled button placeholder found (${tag.slice(0, 80)}); hide unsupported buttons instead`);
      }
    }
  }

  // Enforce DESIGN.md symbol & status-dot contracts on Home report cards
  const readoutSrc = await readFile(path.join(CLIENT_DIR, 'src', 'components', 'report', 'ReadoutCard.svelte'), 'utf8');
  if (/\bclass="[^"]*\bdot\b/.test(readoutSrc)) {
    fail('ReadoutCard.svelte: must not render .dot traffic-light indicators (see DESIGN.md)');
  }
  if (/arrow-right/.test(readoutSrc)) {
    fail('ReadoutCard.svelte: specialist-linked rows must use chevron-right, never arrow-right (see DESIGN.md)');
  }

  const identitySrc = await readFile(path.join(CLIENT_DIR, 'src', 'components', 'report', 'IdentityCard.svelte'), 'utf8');
  if (/\bclass="[^"]*\bdot\b/.test(identitySrc)) {
    fail('IdentityCard.svelte: must not render .dot traffic-light indicators (see DESIGN.md)');
  }

  const diagnosisSrc = await readFile(path.join(CLIENT_DIR, 'src', 'components', 'report', 'DiagnosisCard.svelte'), 'utf8');
  const findingSnippet = diagnosisSrc.match(/\{#snippet findingItem[\s\S]*?\{\/snippet\}/)?.[0] ?? '';
  if (!findingSnippet) {
    fail('DiagnosisCard.svelte: expected findingItem snippet for contract verification');
  } else if (/arrow-right/.test(findingSnippet)) {
    fail('DiagnosisCard.svelte: findingItem must not use arrow-right (reserved for state transitions; see DESIGN.md)');
  }

  // Zero Shodan / open-port probing and zero legacy 0-100 scoring across client & server
  const serverGoFiles = await walk(path.join(ROOT, 'server', 'internal'), (p) => p.endsWith('.go') && !p.endsWith('_test.go'));
  const clientCodeFiles = await walk(path.join(CLIENT_DIR, 'src'), (p) => /\.(?:ts|svelte|astro)$/.test(p));
  for (const file of [...serverGoFiles, ...clientCodeFiles]) {
    const rel = path.relative(ROOT, file);
    const src = await readFile(file, 'utf8');
    if (/\b(?:shodan|ShodanBaseURL|internetdb\.shodan\.io|open_proxy_port|openProxyPort|OpenProxyPort|weak_proxy_port|weakProxyPort|WeakProxyPort|OpenPorts|open_ports)\b/i.test(src)) {
      fail(`${rel}: retired Shodan / open-port code must not reappear`);
    }
    if (/\b(?:DimensionScore|RiskLevel|risk_level)\b/.test(src)) {
      fail(`${rel}: retired legacy 0-100 DimensionScore/RiskLevel must not reappear`);
    }
  }

  // Retired claims / endpoints must not reappear in docs, GEO files, config templates, or OG scripts
  const docAndConfigFiles = [
    ...(await walk(path.join(CLIENT_DIR, 'src', 'content'), (p) => p.endsWith('.md'))),
    path.join(CLIENT_DIR, 'public', 'llms.txt'),
    path.join(CLIENT_DIR, 'public', 'llms-full.txt'),
    path.join(CLIENT_DIR, 'public', 'en', 'llms-full.txt'),
    path.join(CLIENT_DIR, 'public', 'SKILL.md'),
    path.join(CLIENT_DIR, 'public', 'en', 'SKILL.md'),
    path.join(ROOT, 'server', 'configs', 'config.yaml.example'),
    path.join(ROOT, 'deploy', 'setup', 'templates', 'config.yaml.tpl'),
    path.join(CLIENT_DIR, 'scripts', 'gen-og.mjs'),
  ];
  for (const file of docAndConfigFiles) {
    const rel = path.relative(ROOT, file);
    const src = await readFile(file, 'utf8');
    if (/(?:shodan|internetdb\.shodan\.io|\/api\/v1\/ip\/reputation|Phase 1 只采集不计分|不虚构评分权重|硬件不扣分)/i.test(src)) {
      fail(`${rel}: retired Shodan / /ip/reputation / legacy scoring prose found`);
    }
    for (const line of src.split('\n')) {
      const m = line.match(/(?:开放端口|open ports)/i);
      if (m) {
        const prefix = line.slice(0, m.index ?? 0);
        if (!/(?:绝不|从不|不主动|不会|never|without|not\s+)/i.test(prefix)) {
          fail(`${rel}: un-negated open-port claim found (${line.trim().slice(0, 90)})`);
        }
      }
    }
  }

  // Prevent unwired standalone test scripts (recurring failure mode from ablation B-2)
  const verifySrc = await readFile(path.join(ROOT, 'scripts', 'verify.sh'), 'utf8');
  const scriptTests = await walk(path.join(ROOT, 'scripts'), (p) => /(?:^|\/)(?:test-|check-).*\.mjs$/.test(p));
  for (const f of scriptTests) {
    const base = path.basename(f);
    if (!verifySrc.includes(base)) {
      fail(`scripts/${base}: test/check script is not wired into scripts/verify.sh`);
    }
  }
}

async function checkTerminologyAndClaims() {
  const { zh } = await bundleTsModule('src/i18n/messages/zh/index.ts');

  const checks = [
    ['zh.dns.status.suspected', zh.dns.status.suspected, '泄露'],
    ['zh.dns.status.clear', zh.dns.status.clear, '未泄露'],
    ['zh.dns.status.unknown', zh.dns.status.unknown, '无法判断'],
    ['zh.dns.status.unobserved', zh.dns.status.unobserved, '无 DNS 结果'],
    ['zh.webrtc.status.leaked', zh.webrtc.status.leaked, '泄露'],
    ['zh.webrtc.status.clear', zh.webrtc.status.clear, '未泄露'],
    ['zh.webrtc.status.unknown', zh.webrtc.status.unknown, '无法判断'],
    ['zh.ipv6.status.leaked', zh.ipv6.status.leaked, '泄露'],
    ['zh.ipv6.status.clear', zh.ipv6.status.clear, '未泄露'],
    ['zh.ipv6.status.unknown', zh.ipv6.status.unknown, '无法判断'],
    ['zh.home.diagnosis.noIssues', zh.home.diagnosis.noIssues, '未见明显异常'],
    ['zh.home.identity.connChar.no_obvious_anomalies', zh.home.identity.connChar.no_obvious_anomalies, '未见明显异常'],
  ];
  for (const [key, got, want] of checks) {
    if (got !== want) {
      fail(`Terminology drift: ${key} = ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
    }
  }

  const copyFiles = [
    ...(await walk(path.join(CLIENT_DIR, 'src', 'i18n'), (p) => p.endsWith('.ts'))),
    ...(await walk(path.join(CLIENT_DIR, 'src', 'content'), (p) => p.endsWith('.md'))),
    path.join(CLIENT_DIR, 'public', 'SKILL.md'),
    path.join(CLIENT_DIR, 'public', 'en', 'SKILL.md'),
    path.join(CLIENT_DIR, 'public', 'llms.txt'),
    path.join(CLIENT_DIR, 'public', 'llms-full.txt'),
    path.join(CLIENT_DIR, 'public', 'en', 'llms-full.txt'),
  ];
  const bannedAffirmative = [
    { re: /(?<!不|非|别|无|并非|无法|不能|严禁|绝不|绝非)(防封号|保证通过风控|百分百匿名|100%\s*匿名)/g, label: 'ZH overclaim phrase' },
    {
      re: /\b(guaranteed to bypass|guarantees? passing|anti-ban guarantee|100%\s*anonymous|bypasses? (?:all )?risk[\s-]control)\b/gi,
      label: 'EN overclaim phrase',
      negBefore: /\b(?:never|not|no|cannot|can't|don't|doesn't|without|non-)\b[^.!?\n]*$/i,
    },
  ];
  for (const f of copyFiles) {
    const txt = await readFile(f, 'utf8');
    const rel = path.relative(ROOT, f);
    for (const rule of bannedAffirmative) {
      for (const m of txt.matchAll(rule.re)) {
        if (rule.negBefore) {
          const prefix = txt.slice(Math.max(0, (m.index ?? 0) - 120), m.index ?? 0);
          if (rule.negBefore.test(prefix)) continue;
        }
        fail(`${rel}: contains forbidden ${rule.label}: ${m[0]}`);
      }
    }
  }

  // Enforce PRODUCT.md homepage plain-language rule: no raw ICE/kernel/RFC jargon in home copy
  const homeCopyFiles = await walk(path.join(CLIENT_DIR, 'src', 'i18n', 'messages'), (p) => p.endsWith('/home.ts'));
  const bannedHomeJargon = /\b(?:srflx|prflx|rmnet|VpnService|AAAA|RFC\s*\d+)\b|\((?:host|relay)\)/i;
  for (const f of homeCopyFiles) {
    const txt = await readFile(f, 'utf8');
    const m = txt.match(bannedHomeJargon);
    if (m) {
      fail(`${path.relative(ROOT, f)}: raw protocol/kernel jargon in homepage copy (${m[0]}); see PRODUCT.md`);
    }
  }

  // Verify PRODUCT.md and DESIGN.md governance docs exist at repo root
  for (const rel of ['PRODUCT.md', 'DESIGN.md']) {
    try {
      const txt = await readFile(path.join(ROOT, rel), 'utf8');
      if (txt.trim().length < 200) fail(`${rel}: governance doc unexpectedly short`);
    } catch {
      fail(`${rel}: missing root governance doc`);
    }
  }

  // Verify public GEO/Agent docs exist and stay free of retired scoring/beta drift
  const geoDocs = [
    'client/public/llms.txt',
    'client/public/llms-full.txt',
    'client/public/en/llms-full.txt',
    'client/public/SKILL.md',
    'client/public/en/SKILL.md',
    'client/src/content/docs/zh/about.md',
    'client/src/content/docs/en/about.md',
    'client/src/content/guides/zh/understanding-score-and-modes.md',
    'client/src/content/guides/en/understanding-score-and-modes.md',
  ];
  for (const rel of geoDocs) {
    const txt = await readFile(path.join(ROOT, rel), 'utf8');
    if (txt.trim().length < 200) {
      fail(`${rel}: public GEO/methodology doc unexpectedly short (${txt.trim().length} bytes)`);
    }
    if (/连接特征（试运行）|Connection Characteristics \(Beta\)|横版（4:3）|landscape \(4:3\)/i.test(txt)) {
      fail(`${rel}: contains stale retired Beta/4:3 wording`);
    }
  }
}

async function checkRadarGradingContract() {
  const esbuildUrl = pathToFileURL(path.join(CLIENT_DIR, 'node_modules', 'esbuild', 'lib', 'main.js')).href;
  const esbuild = await import(esbuildUrl);
  const built = await esbuild.build({
    entryPoints: [path.join(CLIENT_DIR, 'src', 'lib', 'radarProjection.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    mainFields: ['module', 'main'],
  });
  const modUrl = `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`;
  const { projectRadar } = await import(modUrl);

  const baseAnalysis = () => ({
    identity: {
      ip_type: 'residential',
      ip_type_confidence: 95,
      verdict: 'residential_pass',
      fraud_score: 0,
      is_proxy: false,
      is_vpn: false,
      is_tor: false,
      is_tor_exit: false,
      is_hosting: false,
      human_ratio: 82,
      blacklist_hits: [],
    },
    consistency: {
      timezone: { browser: 'America/Los_Angeles', expected: 'America/Los_Angeles', passed: true },
      language: { browser: 'en-US', ip_country: 'US', passed: true },
      hardware: { cores: 8, memory_gb: 16, touch_points: 0 },
    },
    privacy: {
      webrtc: { status: 'safe', leaked_ips: [] },
      dns: {
        status: 'safe',
        assessment: { policy_version: 3, state: 'clear', reason: 'public-dns', resolvers: [] },
      },
      ipv6: { status: 'safe', ip: '' },
    },
    fingerprint: {
      canvas: { is_hooked: false },
      audio: { is_hooked: false },
      webgl: { status: 'consistent' },
    },
    automation: { webdriver_detected: false, overall_status: 'human' },
    rtt: { status: 'measured', characteristics: ['no_obvious_anomalies'] },
  });

  const baseIdentity = () => ({
    present: true,
    ipType: 'residential',
    usageLabel: '住宅固网',
    humanRatio: 82,
    flags: [],
    blacklist: [],
    fraudScore: 0,
    fraudScoreAvailable: false,
  });

  const run = (mutate, scenario = 'strict', locale = 'zh-CN') => {
    const analysis = baseAnalysis();
    const identity = baseIdentity();
    mutate?.(analysis, identity);
    return projectRadar({ analysis, identity, scenario, locale }).summary.grade;
  };

  const expectEq = (name, got, want) => {
    if (got !== want) fail(`radarGrading[${name}]: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
  };

  // 1. Clean Strict -> SS; Clean Daily -> S (Daily caps at S)
  const gSS = run(null, 'strict', 'zh-CN');
  expectEq('strict-clean-grade', gSS.grade, 'SS');
  expectEq('strict-clean-emoji', gSS.emojiBar, '🟢🟢🟢🟢');
  expectEq('daily-clean-caps-S', run(null, 'daily', 'en').grade, 'S');

  // 2. Unmeasured RTT in Strict -> S (never downgrades to A or upgrades to SS)
  const gNoRtt = run((a) => { a.rtt = { status: 'unavailable', characteristics: [] }; }, 'strict', 'zh-CN');
  expectEq('strict-unmeasured-rtt-caps-S', gNoRtt.grade, 'S');
  expectEq('strict-unmeasured-rtt-no-unknown-blip', gNoRtt.outerUnknownCount, 0);

  // 3. Connection hints (Proxy + VPN merged) -> Strict S outer hint; Daily exempt
  const gDualHintZh = run((a) => {
    a.rtt = { status: 'measured', characteristics: ['suspected_tunneling', 'suspected_proxy_relay'] };
  }, 'strict', 'zh-CN');
  expectEq('strict-dual-conn-grade', gDualHintZh.grade, 'S');
  expectEq('strict-dual-conn-count', gDualHintZh.outerHintCount, 1);
  expectEq('strict-dual-conn-label-zh', gDualHintZh.blips[0]?.label, '疑似代理/VPN');
  const gDualHintEn = run((a) => {
    a.rtt = { status: 'measured', characteristics: ['suspected_tunneling', 'suspected_proxy_relay'] };
  }, 'strict', 'en');
  expectEq('strict-dual-conn-label-en', gDualHintEn.blips[0]?.label, 'Proxy / VPN');
  const gDualHintDaily = run((a) => {
    a.rtt = { status: 'measured', characteristics: ['suspected_tunneling', 'suspected_proxy_relay'] };
  }, 'daily', 'zh-CN');
  expectEq('daily-conn-exempt', gDualHintDaily.outerHintCount, 0);

  // 4. Datacenter + Low-Human ASN (<10%) -> Strict B (2 yellow); Daily S (1 outer blue hint, bot exempt)
  const dcMut = (a, id) => {
    a.identity.verdict = 'datacenter_fail';
    a.identity.ip_type = 'hosting';
    a.identity.human_ratio = 4;
    id.ipType = 'hosting';
    id.humanRatio = 4;
  };
  const gDcStrict = run(dcMut, 'strict', 'zh-CN');
  expectEq('strict-dc-low-human-grade', gDcStrict.grade, 'B');
  expectEq('strict-dc-low-human-yellows', gDcStrict.middleYellowCount, 2);
  const gDcDaily = run(dcMut, 'daily', 'zh-CN');
  expectEq('daily-dc-grade', gDcDaily.grade, 'S');
  expectEq('daily-dc-hints', gDcDaily.outerHintCount, 1);
  expectEq('daily-dc-yellows', gDcDaily.middleYellowCount, 0);

  // 5. Single non-mobile DNSBL -> Strict C, Daily B; DNSBL + WebRTC leak -> D
  const bl1 = (a, id) => { a.identity.blacklist_hits = ['Spamhaus']; id.blacklist = ['Spamhaus']; };
  expectEq('strict-1-dnsbl-C', run(bl1, 'strict', 'zh-CN').grade, 'C');
  expectEq('daily-1-dnsbl-B', run(bl1, 'daily', 'zh-CN').grade, 'B');
  expectEq('strict-2-inner-D', run((a, id) => {
    bl1(a, id);
    a.privacy.webrtc.status = 'danger';
  }, 'strict', 'zh-CN').grade, 'D');

  // 6. Unknown items: 1-2 -> A, >=3 -> ?, core exit failed -> ? (with verdictState=unknown & non-green emojiBar)
  expectEq('strict-1-unknown-A', run((a) => {
    a.privacy.dns.assessment.state = 'unobserved';
  }, 'strict', 'zh-CN').grade, 'A');
  const limited3Proj = projectRadar({
    analysis: (() => {
      const a = baseAnalysis();
      a.privacy.dns.assessment.state = 'unobserved';
      a.privacy.webrtc.status = 'warning';
      a.privacy.ipv6.status = 'unknown';
      return a;
    })(),
    identity: baseIdentity(),
    scenario: 'strict',
    locale: 'zh-CN',
  });
  expectEq('strict-3-unknown-limited', limited3Proj.summary.grade.grade, '?');
  expectEq('strict-3-unknown-verdict-unknown', limited3Proj.summary.verdictState, 'unknown');

  const coreFailProj = projectRadar({
    analysis: baseAnalysis(),
    identity: { ...baseIdentity(), present: false },
    scenario: 'daily',
    locale: 'zh-CN',
  });
  expectEq('core-exit-failed-limited', coreFailProj.summary.grade.grade, '?');
  expectEq('core-exit-failed-verdict-unknown', coreFailProj.summary.verdictState, 'unknown');
  if (coreFailProj.summary.grade.emojiBar === '🟢🟢🟢🟢') {
    fail(`radarGrading[core-exit-failed-emoji]: failed exit must not render all-green emojiBar`);
  }

  // 7. Timezone + Language merged in Strict, exempt in Daily
  const tzLang = (a) => {
    a.consistency.timezone.passed = false;
    a.consistency.language.passed = false;
  };
  const gTzStrict = run(tzLang, 'strict', 'zh-CN');
  expectEq('strict-tz-lang-grade', gTzStrict.grade, 'B');
  expectEq('strict-tz-lang-merged', gTzStrict.middleYellowCount, 1);
  expectEq('daily-tz-lang-exempt', run(tzLang, 'daily', 'zh-CN').grade, 'S');

  // 8. IP Origin: native/anycast/unknown keep SS; broadcast/cloud_region cap SS -> S in Strict (exempt in Daily)
  expectEq(
    'strict-native-keeps-SS',
    run((_a, id) => {
      id.ipOrigin = { status: 'native', rir: 'apnic', registry_country: 'JP', geo_country: 'JP' };
    }, 'strict', 'zh-CN').grade,
    'SS',
  );
  expectEq(
    'strict-anycast-keeps-SS',
    run((_a, id) => {
      id.ipOrigin = { status: 'anycast', rir: 'arin', registry_country: 'US', geo_country: 'JP' };
    }, 'strict', 'zh-CN').grade,
    'SS',
  );
  expectEq(
    'strict-origin-unknown-keeps-SS',
    run((_a, id) => {
      id.ipOrigin = { status: 'unknown' };
    }, 'strict', 'zh-CN').grade,
    'SS',
  );
  const gBroadcastZh = run((_a, id) => {
    id.ipOrigin = { status: 'broadcast', rir: 'ripencc', registry_country: 'DE', geo_country: 'JP', cross_rir: true };
  }, 'strict', 'zh-CN');
  expectEq('strict-broadcast-caps-S', gBroadcastZh.grade, 'S');
  expectEq('strict-broadcast-hint-count', gBroadcastZh.outerHintCount, 1);
  expectEq('strict-broadcast-label-zh', gBroadcastZh.blips[0]?.label, '广播 IP');
  const gBroadcastEn = run((_a, id) => {
    id.ipOrigin = { status: 'broadcast', rir: 'ripencc', registry_country: 'DE', geo_country: 'JP', cross_rir: true };
  }, 'strict', 'en');
  expectEq('strict-broadcast-label-en', gBroadcastEn.blips[0]?.label, 'Broadcast IP');
  const gBroadcastDaily = run((_a, id) => {
    id.ipOrigin = { status: 'broadcast', rir: 'ripencc', registry_country: 'DE', geo_country: 'JP', cross_rir: true };
  }, 'daily', 'zh-CN');
  expectEq('daily-broadcast-exempt', gBroadcastDaily.outerHintCount, 0);
  const gCloudRegion = run((_a, id) => {
    id.ipOrigin = { status: 'cloud_region', rir: 'arin', registry_country: 'US', geo_country: 'JP', cross_rir: true };
  }, 'strict', 'zh-CN');
  expectEq('strict-cloud-region-caps-S', gCloudRegion.grade, 'S');
  expectEq('strict-cloud-region-hint-count', gCloudRegion.outerHintCount, 1);

  // 9. iCloud Private Relay: Strict -> B (middle yellow, exempt from proxy red & bot ASN); Daily -> S (outer hint)
  const relayMut = (a, id) => {
    a.identity.verdict = 'relay_notice';
    a.identity.ip_type = 'relay';
    a.identity.is_relay = true;
    a.identity.relay_provider = 'icloud_private_relay';
    a.identity.human_ratio = 4;
    id.ipType = 'relay';
    id.isICloudRelay = true;
    id.humanRatio = 4;
  };
  const gRelayStrict = run(relayMut, 'strict', 'zh-CN');
  expectEq('strict-icloud-relay-grade', gRelayStrict.grade, 'B');
  expectEq('strict-icloud-relay-yellows', gRelayStrict.middleYellowCount, 1);
  expectEq('strict-icloud-relay-no-red', gRelayStrict.anomalyCount, 1);
  const gRelayDaily = run(relayMut, 'daily', 'zh-CN');
  expectEq('daily-icloud-relay-grade', gRelayDaily.grade, 'S');
  expectEq('daily-icloud-relay-hints', gRelayDaily.outerHintCount, 1);
  expectEq('daily-icloud-relay-yellows', gRelayDaily.middleYellowCount, 0);
}

async function checkScanHistoryContract() {
  const esbuildUrl = pathToFileURL(path.join(CLIENT_DIR, 'node_modules', 'esbuild', 'lib', 'main.js')).href;
  const esbuild = await import(esbuildUrl);
  const built = await esbuild.build({
    entryPoints: [path.join(CLIENT_DIR, 'src', 'lib', 'scanHistory.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    mainFields: ['module', 'main'],
  });
  const modUrl = `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`;
  const { loadScanHistory, sortSnapshots, computeScanDiff, upsertScanSnapshot, snapshotBlips } = await import(modUrl);

  const mkSnap = (id, ip, overrides = {}) => ({
    id,
    ts: 1700000000000,
    scenario: 'strict',
    grade: 'SS',
    verdictState: 'coherent',
    ip,
    geo: 'Tokyo, JP',
    countryCode: 'JP',
    asn: 'AS2516',
    org: 'KDDI',
    ipType: 'residential',
    fraudScore: 0,
    blacklistCount: 0,
    findingIds: [],
    findingCount: 0,
    leaks: { dns: 'coherent', webrtc: 'coherent', ipv6: 'coherent' },
    ...overrides,
  });

  const store = new Map([
    [
      'detectradar:history:v2',
      JSON.stringify([mkSnap('ok-1', '1.1.1.1'), { ...mkSnap('no-grade', '9.9.9.9'), grade: undefined }, { broken: true }, null]),
    ],
  ]);
  const prevWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v),
      removeItem: (k) => store.delete(k),
    },
  };
  try {
    const loaded = loadScanHistory();
    if (loaded.length !== 1 || loaded[0].id !== 'ok-1') {
      fail(`scanHistory[loadScanHistory]: expected 1 valid SS-D snapshot, got ${loaded.length}`);
    }
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }

  const ordered = sortSnapshots(
    [
      mkSnap('q', '10.0.0.7', { grade: '?' }),
      mkSnap('d', '10.0.0.6', { grade: 'D' }),
      mkSnap('c', '10.0.0.5', { grade: 'C' }),
      mkSnap('b', '10.0.0.4', { grade: 'B' }),
      mkSnap('a', '10.0.0.3', { grade: 'A' }),
      mkSnap('s', '10.0.0.2', { grade: 'S' }),
      mkSnap('ss', '10.0.0.1', { grade: 'SS' }),
      mkSnap('ss-dup', '10.0.0.1', { grade: 'D' }),
    ],
    'best',
  );
  const gotOrder = ordered.map((s) => s.grade).join(',');
  if (ordered.length !== 7 || gotOrder !== 'SS,S,A,B,C,D,?') {
    fail(`scanHistory[sortSnapshots]: expected SS,S,A,B,C,D,? (7 deduped), got ${gotOrder} (${ordered.length})`);
  }

  const diffUp = computeScanDiff(
    mkSnap('cur', '2.2.2.2', { grade: 'SS', findingIds: [] }),
    [mkSnap('cur', '2.2.2.2', { grade: 'SS', findingIds: [] }), mkSnap('prev', '1.1.1.1', { grade: 'C', findingIds: ['dns-leak'] })],
  );
  if (!diffUp || !diffUp.ipChanged || !diffUp.gradeImproved || diffUp.gradeWorsened) {
    fail(`scanHistory[computeScanDiff-up]: unexpected diff ${JSON.stringify(diffUp)}`);
  }

  const diffDown = computeScanDiff(
    mkSnap('cur', '2.2.2.2', { grade: 'D', findingIds: ['webrtc-leak', 'dns-leak'] }),
    [mkSnap('cur', '2.2.2.2', { grade: 'D', findingIds: ['webrtc-leak', 'dns-leak'] }), mkSnap('prev', '1.1.1.1', { grade: 'B', findingIds: ['datacenter'] })],
  );
  if (!diffDown || !diffDown.gradeWorsened || diffDown.gradeImproved) {
    fail(`scanHistory[computeScanDiff-down]: unexpected diff ${JSON.stringify(diffDown)}`);
  }

  const diffLimited = computeScanDiff(
    mkSnap('cur', '2.2.2.2', { grade: 'D' }),
    [mkSnap('cur', '2.2.2.2', { grade: 'D' }), mkSnap('prev', '1.1.1.1', { grade: '?' })],
  );
  if (!diffLimited || !diffLimited.gradeChanged || diffLimited.gradeImproved || diffLimited.gradeWorsened) {
    fail(`scanHistory[computeScanDiff-limited]: '?' vs 'D' must not report improved/worsened`);
  }

  // Dual-mode normalization: Strict B / Daily S VPS must compare consistently under active scenario
  const vpsDual = mkSnap('vps-1', '45.32.1.1', {
    scenario: 'strict',
    grade: 'B',
    grades: { strict: 'B', daily: 'S' },
    findingIds: ['datacenter', 'tz-mismatch'],
    findingsByMode: { strict: ['datacenter', 'tz-mismatch'], daily: [] },
  });
  const resDual = mkSnap('res-1', '126.209.81.37', {
    scenario: 'daily',
    grade: 'S',
    grades: { strict: 'A', daily: 'S' },
    findingIds: [],
    findingsByMode: { strict: [], daily: [] },
  });
  const orderedStrict = sortSnapshots([vpsDual, resDual], 'best', 'strict');
  if (orderedStrict[0]?.id !== 'res-1') {
    fail(`scanHistory[dual-mode-sort]: Strict A residential must rank above Strict B VPS, got ${orderedStrict[0]?.id}`);
  }
  const diffDaily = computeScanDiff(resDual, [resDual, vpsDual], 'daily');
  if (!diffDaily || diffDaily.prevGrade !== 'S' || diffDaily.currentGrade !== 'S' || diffDaily.resolvedFindings.length !== 0) {
    fail(`scanHistory[dual-mode-diff]: daily diff must compare daily-vs-daily, got ${JSON.stringify(diffDaily)}`);
  }

  // Repeated same-IP rescans must not evict other distinct saved IPs, while keeping immediate prev diff
  let hist = [];
  for (let i = 1; i <= 5; i++) {
    hist = upsertScanSnapshot(hist, mkSnap(`other-${i}`, `198.51.100.${i}`, { ts: 1700000000000 + i }));
  }
  for (let j = 1; j <= 15; j++) {
    hist = upsertScanSnapshot(
      hist,
      mkSnap(`same-${j}`, '203.0.113.1', {
        ts: 1700000100000 + j,
        grade: j === 15 ? 'SS' : 'C',
        findingIds: j === 15 ? [] : ['webrtc-leak'],
      }),
    );
  }
  const uniqueIps = new Set(hist.map((s) => s.ip));
  if (uniqueIps.size !== 6) {
    fail(`scanHistory[same-ip-dedup]: expected 6 distinct IPs preserved after 15 same-IP rescans, got ${uniqueIps.size}`);
  }
  const sameIpDiff = computeScanDiff(hist[0], hist, 'strict');
  if (!sameIpDiff || sameIpDiff.ipChanged || !sameIpDiff.resolvedFindings.includes('webrtc-leak')) {
    fail(`scanHistory[same-ip-diff]: immediate predecessor diff lost after same-IP rescan: ${JSON.stringify(sameIpDiff)}`);
  }

  // Legacy snapshotBlips fallback + explicit blipsByMode per-scenario fidelity
  const legacyBlips = snapshotBlips(
    mkSnap('legacy-1', '1.1.1.1', {
      findingIds: ['dns-leak', 'tz-mismatch', 'lang-mismatch'],
      findingsByMode: { strict: ['dns-leak', 'tz-mismatch', 'lang-mismatch'], daily: ['dns-leak'] },
    }),
    'strict',
  );
  const legacyIds = legacyBlips.map((b) => b.id).join(',');
  if (legacyIds !== 'dns,tz_lang') {
    fail(`scanHistory[snapshotBlips-legacy]: expected dns,tz_lang, got ${legacyIds}`);
  }
  const explicitSnap = mkSnap('explicit-1', '1.1.1.2', {
    blipsByMode: {
      strict: [
        { id: 'conn_vpn', quadrant: 'BL', ring: 'outer_hint' },
        { id: 'dns', quadrant: 'TL', ring: 'inner' },
      ],
      daily: [{ id: 'dns', quadrant: 'TL', ring: 'inner' }],
    },
  });
  if (snapshotBlips(explicitSnap, 'strict').length !== 2 || snapshotBlips(explicitSnap, 'daily').length !== 1) {
    fail(`scanHistory[snapshotBlips-explicit]: per-mode blips mismatch`);
  }
}

async function checkRobotsAndDeploy() {
  const robots = await readFile(path.join(CLIENT_DIR, 'public', 'robots.txt'), 'utf8');
  if (/^\s*Disallow:\s*\/api\b/im.test(robots)) {
    fail('client/public/robots.txt must NOT Disallow /api/ (Nginx X-Robots-Tag handles noindex)');
  }
  if (!/^\s*Disallow:\s*\/c\//im.test(robots)) {
    fail('client/public/robots.txt must Disallow /c/');
  }

  const siteConf = await readFile(path.join(ROOT, 'deploy', 'setup', 'templates', 'site.conf.tpl'), 'utf8');
  const locHealth = siteConf.match(/location\s*=\s*\/health\s*\{[\s\S]*?\n    \}/)?.[0] ?? '';
  const locApi = siteConf.match(/location\s+\^~\s+\/api\/\s*\{[\s\S]*?\n    \}/)?.[0] ?? '';
  const locMd = siteConf.match(/location\s+~\*\s+\\\.md\$\s*\{[\s\S]*?\n    \}/)?.[0] ?? '';

  if (!/add_header\s+X-Robots-Tag\s+"noindex,\s*nofollow"\s+always;/.test(locHealth)) {
    fail('deploy/setup/templates/site.conf.tpl: /health must send X-Robots-Tag: noindex, nofollow');
  }
  if (!/add_header\s+X-Robots-Tag\s+"noindex,\s*nofollow"\s+always;/.test(locApi)) {
    fail('deploy/setup/templates/site.conf.tpl: /api/ must send X-Robots-Tag: noindex, nofollow');
  }
  if (!/X-TCP-RTT\s+\$tcpinfo_rtt/.test(locApi) || !/X-TCP-RTTVAR\s+\$tcpinfo_rttvar/.test(locApi)) {
    fail('deploy/setup/templates/site.conf.tpl: /api/ must forward X-TCP-RTT and X-TCP-RTTVAR');
  }
  if (!/default_type\s+text\/markdown;/.test(locMd) || !/charset\s+utf-8;/.test(locMd)) {
    fail('deploy/setup/templates/site.conf.tpl: .md location must serve text/markdown; charset=utf-8');
  }
  if (!siteConf.includes('${ROBOTS_NOINDEX_HEADER}')) {
    fail('deploy/setup/templates/site.conf.tpl: missing ${ROBOTS_NOINDEX_HEADER} for staging/test subdomains');
  }

  const corefile = await readFile(path.join(ROOT, 'deploy', 'setup', 'templates', 'Corefile.tpl'), 'utf8');
  if (!/\bbind\s+\$\{BIND_IPS\}/.test(corefile)) {
    fail('deploy/setup/templates/Corefile.tpl: must bind ${BIND_IPS}');
  }
  if (/\bbind\s+(0\.0\.0\.0|\$\{SERVER_IPV4\})/.test(corefile)) {
    fail('deploy/setup/templates/Corefile.tpl: must not bind 0.0.0.0 or public ${SERVER_IPV4}');
  }

  const zone = await readFile(path.join(ROOT, 'deploy', 'setup', 'templates', 'zone.db.tpl'), 'utf8');
  if (!/ns1\s+\d+\s+IN\s+A\s+\$\{SERVER_IPV4\}/.test(zone) || !/\*\s+IN\s+A\s+\$\{SERVER_IPV4\}/.test(zone)) {
    fail('deploy/setup/templates/zone.db.tpl: ns1 and wildcard A records must point to public ${SERVER_IPV4}');
  }

  const setupSh = await readFile(path.join(ROOT, 'deploy', 'setup', 'entrypoint.sh'), 'utf8');
  if (!setupSh.includes('ip route get 1.1.1.1')) {
    fail('deploy/setup/entrypoint.sh: must derive NAT CoreDNS bind IP via `ip route get 1.1.1.1`');
  }
  if (/proxied\s*:\s*true/.test(setupSh) || !/proxied\s*:\s*false/.test(setupSh)) {
    fail('deploy/setup/entrypoint.sh: Cloudflare DNS records must force proxied:false (never orange proxy)');
  }
  if (!setupSh.includes('ROBOTS_NOINDEX') || !setupSh.includes('X-Robots-Tag "noindex, nofollow"')) {
    fail('deploy/setup/entrypoint.sh: must support ROBOTS_NOINDEX=1 -> X-Robots-Tag: noindex, nofollow');
  }

  const compose = await readFile(path.join(ROOT, 'deploy', 'docker-compose.yml'), 'utf8');
  if (!/network_mode:\s*host/.test(compose)) {
    fail('deploy/docker-compose.yml: must use network_mode: host for real client IP & ports 80/443/53/3478');
  }

  const cfgTpl = await readFile(path.join(ROOT, 'deploy', 'setup', 'templates', 'config.yaml.tpl'), 'utf8');
  if (!/addr:\s*":3478"/.test(cfgTpl)) {
    fail('deploy/setup/templates/config.yaml.tpl: must enable same-domain UDP STUN on :3478');
  }
}

async function checkMacOSAndModules() {
  const xcstrings = await walk(path.join(ROOT, 'macos'), (p) => p.endsWith('.xcstrings'));
  if (xcstrings.length > 0) {
    fail(`macos/: .xcstrings is forbidden (CLT environment): ${xcstrings.map((p) => path.relative(ROOT, p)).join(', ')}`);
  }

  const moduleFiles = [
    ...(await walk(path.join(ROOT, 'modules', 'surge'), (p) => p.endsWith('.sgmodule'))),
    ...(await walk(path.join(ROOT, 'modules', 'loon'), (p) => p.endsWith('.plugin'))),
  ];
  if (moduleFiles.length === 0) {
    fail('modules/: expected Surge (.sgmodule) and Loon (.plugin) files');
  }
  for (const mf of moduleFiles) {
    const rel = path.relative(ROOT, mf);
    const content = await readFile(mf, 'utf8');
    for (const hdr of ['#!name', '#!desc', '#!homepage']) {
      if (!new RegExp(`^${hdr}\\s*=`, 'm').test(content)) {
        fail(`${rel}: missing required protocol header ${hdr}=`);
      }
    }
  }
}

async function bundleTsModule(relEntry) {
  const esbuildUrl = pathToFileURL(path.join(CLIENT_DIR, 'node_modules', 'esbuild', 'lib', 'main.js')).href;
  const esbuild = await import(esbuildUrl);
  const built = await esbuild.build({
    entryPoints: [path.join(CLIENT_DIR, relEntry)],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    mainFields: ['module', 'main'],
  });
  const modUrl = `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`;
  return import(modUrl);
}

const ALLOW_EMPTY_MESSAGE_PATHS = new Set([
  '.home.grade.radarSub.parts.anomalyPrefix',
]);

function assertMessageParity(baseObj, otherObj, otherLocale, keyPath = '') {
  if (typeof baseObj !== typeof otherObj) {
    fail(`i18n[${otherLocale}]${keyPath}: type mismatch (${typeof otherObj} vs ${typeof baseObj})`);
    return;
  }
  if (typeof baseObj === 'string') {
    if (baseObj.trim().length > 0 && otherObj.trim().length === 0 && !ALLOW_EMPTY_MESSAGE_PATHS.has(keyPath)) {
      fail(`i18n[${otherLocale}]${keyPath}: empty string`);
    }
    return;
  }
  if (typeof baseObj === 'function') {
    if (otherObj.length !== baseObj.length) {
      fail(`i18n[${otherLocale}]${keyPath}: arity mismatch (${otherObj.length} vs ${baseObj.length})`);
    }
    return;
  }
  if (Array.isArray(baseObj)) {
    if (!Array.isArray(otherObj) || otherObj.length !== baseObj.length) {
      fail(`i18n[${otherLocale}]${keyPath}: array length mismatch`);
      return;
    }
    for (let i = 0; i < baseObj.length; i++) {
      assertMessageParity(baseObj[i], otherObj[i], otherLocale, `${keyPath}[${i}]`);
    }
    return;
  }
  if (baseObj && typeof baseObj === 'object') {
    const baseKeys = Object.keys(baseObj).sort();
    const otherKeys = Object.keys(otherObj ?? {}).sort();
    if (baseKeys.join(',') !== otherKeys.join(',')) {
      const missing = baseKeys.filter((k) => !otherKeys.includes(k));
      const extra = otherKeys.filter((k) => !baseKeys.includes(k));
      fail(`i18n[${otherLocale}]${keyPath}: key drift (missing=[${missing.join(',')}], extra=[${extra.join(',')}])`);
      return;
    }
    for (const k of baseKeys) {
      assertMessageParity(baseObj[k], otherObj[k], otherLocale, `${keyPath}.${k}`);
    }
  }
}

async function checkI18nContract() {
  const i18n = await bundleTsModule('src/i18n/index.ts');
  const locales = i18n.SUPPORTED_LOCALES;
  if (!Array.isArray(locales) || locales.length < 2) {
    fail(`i18n: expected >=2 SUPPORTED_LOCALES, got ${JSON.stringify(locales)}`);
    return;
  }

  for (const code of locales) {
    const cfg = i18n.LOCALE_CONFIGS[code];
    if (!cfg || cfg.code !== code || !cfg.apiLang || !cfg.hreflang || !cfg.htmlLang || !cfg.ogLocale || !cfg.brandTitleSuffix) {
      fail(`i18n: incomplete LocaleConfig for ${code}`);
    }
  }

  const zhHomeHtml = await readFile(path.join(DIST_DIR, 'index.html'), 'utf8');
  if (!/<title>[^<]*DetectRadar 检测雷达<\/title>/.test(zhHomeHtml)) {
    fail('dist/index.html: Chinese <title> must end with DetectRadar 检测雷达');
  }
  if (!zhHomeHtml.includes('"alternateName":["检测雷达","DetectRadar 检测雷达"]')) {
    fail('dist/index.html: JSON-LD missing Chinese brand alternateName binding');
  }

  if (i18n.localePath('/dns-leak-test/', 'zh-CN') !== '/dns-leak-test/') {
    fail('i18n[routing]: default localePath mismatch');
  }
  if (i18n.localePath('/dns-leak-test/', 'en') !== '/en/dns-leak-test/') {
    fail('i18n[routing]: en localePath mismatch');
  }
  if (i18n.localePath('/dns-leak-test/', 'de') !== '/de/dns-leak-test/' || i18n.localePath('/dns-leak-test/', 'ja') !== '/ja/dns-leak-test/') {
    fail('i18n[routing]: de/ja core localePath mismatch');
  }
  if (i18n.localePath('/guides/', 'de') !== '/en/guides/' || i18n.localePath('/guides/', 'ja') !== '/en/guides/') {
    fail('i18n[routing]: partial-locale fallback to /en/ failed');
  }
  if (i18n.stripLocalePrefix('/en/dns-leak-test/') !== '/dns-leak-test/' || i18n.stripLocalePrefix('/de/dns-leak-test/') !== '/dns-leak-test/' || i18n.stripLocalePrefix('/ja/about/') !== '/about/') {
    fail('i18n[routing]: stripLocalePrefix mismatch');
  }
  const analytics = await bundleTsModule('src/lib/analytics.ts');
  if (
    analytics.specialistToolFromHref('/dns-leak-test/') !== 'dns' ||
    analytics.specialistToolFromHref('/en/webrtc-leak-test/') !== 'webrtc' ||
    analytics.specialistToolFromHref('/de/ipv6-leak-test/') !== 'ipv6' ||
    analytics.specialistToolFromHref('/ja/split-routing-test/') !== 'split' ||
    analytics.guideSlugFromHref('/en/guides/fix-dns-leak/#sec') !== 'fix-dns-leak'
  ) {
    fail('i18n[analytics]: specialistToolFromHref/guideSlugFromHref locale prefix handling mismatch');
  }
  if (i18n.switchLocalePath('/en/guides/fix-dns-leak/', 'zh-CN') !== '/guides/fix-dns-leak/') {
    fail('i18n[routing]: switchLocalePath en->zh mismatch');
  }
  if (i18n.switchLocalePath('/guides/fix-dns-leak/', 'en') !== '/en/guides/fix-dns-leak/') {
    fail('i18n[routing]: switchLocalePath zh->en mismatch');
  }
  if (i18n.switchLocalePath('/guides/fix-dns-leak/', 'de') !== '/de/' || i18n.switchLocalePath('/dns-leak-test/', 'ja') !== '/ja/dns-leak-test/') {
    fail('i18n[routing]: switchLocalePath de/ja mismatch');
  }
  if (i18n.getAlternates('/dns-leak-test/').map((a) => a.hreflang).join(',') !== 'zh,en,de,ja,x-default') {
    fail('i18n[routing]: getAlternates core route hreflang mismatch');
  }
  if (i18n.getAlternates('/guides/').map((a) => a.hreflang).join(',') !== 'zh,en,x-default') {
    fail('i18n[routing]: getAlternates non-core route leaked unlocalized hreflang');
  }
  if (i18n.normalizeLocale('zh-TW') !== 'zh-CN' || i18n.normalizeLocale('en-US') !== 'en' || i18n.normalizeLocale('de-DE') !== 'de' || i18n.normalizeLocale('ja-JP') !== 'ja') {
    fail('i18n[registry]: normalizeLocale primary subtag fallback failed');
  }
  if (i18n.joinList(['A', 'B'], 'zh-CN') !== 'A、B' || i18n.joinList(['A', 'B'], 'en') !== 'A, B' || i18n.joinList(['A', 'B'], 'de') !== 'A, B' || i18n.joinList(['A', 'B'], 'ja') !== 'A・B') {
    fail('i18n[format]: joinList separator mismatch');
  }
  if (i18n.ogImagePath('dns', 'zh-CN') !== '/og-dns.png' || i18n.ogImagePath('dns', 'en') !== '/og-dns-en.png') {
    fail('i18n[registry]: ogImagePath mismatch');
  }

  const baseMessages = i18n.getMessages(i18n.DEFAULT_LOCALE);
  for (const code of locales) {
    if (code === i18n.DEFAULT_LOCALE) continue;
    assertMessageParity(baseMessages, i18n.getMessages(code), code);
  }

  const allowBinaryLocale = new Set([
    'client/src/lib/devDemo.ts',
    'client/src/components/MainApp.svelte',
    'client/src/pages/guides/[slug].astro',
    'client/src/pages/en/guides/[slug].astro',
  ]);
  const srcFiles = await walk(
    path.join(CLIENT_DIR, 'src'),
    (p) => /\.(ts|svelte|astro)$/.test(p) && !p.includes(`${path.sep}i18n${path.sep}`),
  );
  const binaryRe = /\blocale\s*[!=]==\s*['"](?:en|zh-CN)['"]/;
  for (const file of srcFiles) {
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');
    if (allowBinaryLocale.has(rel)) continue;
    const content = await readFile(file, 'utf8');
    if (binaryRe.test(content)) {
      fail(`${rel}: hardcoded binary locale check found (use i18n registry/messages instead)`);
    }
  }
}

async function checkReportAndGeoContract() {
  const geo = await bundleTsModule('src/lib/geoRegion.ts');
  const ipv6 = await bundleTsModule('src/lib/ipv6Check.ts');
  const reportMod = await bundleTsModule('src/lib/report.ts');

  const expectEq = (name, got, want) => {
    if (got !== want) fail(`reportGeo[${name}]: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
  };

  expectEq('gc-hk', geo.resolveCountryBucket('CN', 'Hong Kong'), 'HK');
  expectEq('gc-tw', geo.resolveCountryBucket('CN', 'Taiwan'), 'TW');
  expectEq('gc-mo', geo.resolveCountryBucket('CN', 'Macao'), 'MO');
  expectEq('gc-mainland', geo.resolveCountryBucket('CN', 'Beijing'), 'CN');
  expectEq('gc-us', geo.resolveCountryBucket('US', 'California'), 'US');

  const v6Leak = ipv6.evaluateIPv6(
    { ip: '45.32.1.1', country: 'JP', asn: 'AS20473', network: 'Vultr', type: 'hosting', isHosting: true },
    { ip: '240e:3b1::1', country: 'CN', asn: 'AS4134', network: 'China Telecom', type: 'access', isHosting: false },
    'zh-CN',
  );
  expectEq('ipv6-overseas-v4-cn-v6-leaked', v6Leak.state, 'leaked');
  expectEq('ipv6-overseas-v4-cn-v6-reason', v6Leak.reason, 'isp-bypass');

  const v6OnlyV4 = ipv6.evaluateIPv6(
    { ip: '198.51.100.10', country: 'US', asn: 'AS7922', network: 'Comcast', isHosting: false },
    null,
    'en',
  );
  expectEq('ipv6-v4-only-clear', v6OnlyV4.state, 'clear');

  const mkResp = (overrides = {}) => ({
    scan_id: 'contract-test-scan',
    processed_at: '2026-01-01T00:00:00Z',
    processing_time_ms: 42,
    scenario: 'strict',
    server_data: {
      http_version: 'HTTP/2.0',
      ip_intel: {
        ip: '73.162.10.20',
        country: 'US',
        country_name: 'United States',
        region: 'California',
        city: 'San Jose',
        asn: 'AS7922',
        org: 'Comcast Cable',
        isp: 'Comcast Cable',
        usage_type: 'residential',
        fraud_score: 0,
        human_ratio: 88,
        source: 'test',
        tier: 'residential',
        detect_method: 'test',
      },
    },
    analysis: {
      identity: {
        ip_type: 'residential',
        ip_type_confidence: 96,
        verdict: 'residential_pass',
        fraud_score: 0,
        is_proxy: false,
        is_vpn: false,
        is_tor: false,
        is_tor_exit: false,
        is_hosting: false,
        human_ratio: 88,
        blacklist_hits: [],
      },
      consistency: {
        timezone: { browser: 'America/Los_Angeles', expected: 'America/Los_Angeles', passed: true },
        language: { browser: 'en-US', ip_country: 'US', expected: ['en'], passed: true },
      },
      privacy: {
        webrtc: { status: 'safe', leaked_ips: [], reason: 'matches-exit' },
        dns: {
          status: 'safe',
          assessment: { policy_version: 3, state: 'clear', reason: 'public-or-hosting-only', networks: ['Cloudflare'] },
        },
        ipv6: { status: 'disabled', address: '' },
      },
      fingerprint: {
        canvas: { status: 'native', is_hooked: false },
        audio: { status: 'native', is_hooked: false },
        webgl: { status: 'match' },
      },
      automation: { webdriver_detected: false, overall_status: 'human', hooked_methods: [] },
      rtt: { status: 'measured', client_min_ms: 18, server_tcp_ms: 16, est_mtu: 1460, characteristics: ['no_obvious_anomalies'] },
    },
    ...overrides,
  });

  const emptyCollectors = {
    fingerprint: {},
    environment: { navigator: { status: 'success', data: { hardwareConcurrency: 8, deviceMemory: 16, maxTouchPoints: 0 } } },
    leaks: {},
    network: {},
  };

  for (const loc of ['zh-CN', 'en', 'de', 'ja']) {
    const clean = reportMod.buildReport(mkResp(), emptyCollectors, loc);
    expectEq(`clean-grade-${loc}`, clean.modes.strict.grade, 'SS');
    expectEq(`clean-daily-grade-${loc}`, clean.modes.daily.grade, 'S');
    expectEq(`clean-findings-${loc}`, clean.findings.length, 0);
    expectEq(`clean-leaks-rows-${loc}`, clean.leaks.length, 3);
    expectEq(`clean-browser-summary-${loc}`, clean.browserSummary.length, 3);

    const dirtyResp = mkResp();
    dirtyResp.analysis.privacy.webrtc = { status: 'danger', leaked_ips: ['203.0.113.9'] };
    dirtyResp.analysis.consistency.timezone = { browser: 'Asia/Shanghai', expected: 'America/Los_Angeles', passed: false };
    dirtyResp.analysis.identity.ip_type = 'hosting';
    dirtyResp.analysis.identity.verdict = 'datacenter_fail';
    const dirty = reportMod.buildReport(dirtyResp, emptyCollectors, loc);
    const strictIds = new Set(dirty.modes.strict.findingIds);
    const dailyIds = new Set(dirty.modes.daily.findingIds);
    if (!strictIds.has('webrtc-leak') || !strictIds.has('tz-mismatch') || !strictIds.has('datacenter')) {
      fail(`reportGeo[dirty-strict-${loc}]: missing expected findings ${JSON.stringify([...strictIds])}`);
    }
    if (!dailyIds.has('webrtc-leak') || dailyIds.has('tz-mismatch') || dailyIds.has('datacenter')) {
      fail(`reportGeo[dirty-daily-${loc}]: unexpected daily findings ${JSON.stringify([...dailyIds])}`);
    }
  }

  // Exact-fact copy contracts (zh-CN) across all 4 quadrants:
  // 1) DNS-only leak subtitle names DNS only (never vague "DNS、WebRTC 或 IPv6"), and proxyBypass splits hosting vs proxy.
  const dnsDcResp = mkResp();
  dnsDcResp.server_data.ip_intel.usage_type = 'hosting';
  dnsDcResp.server_data.ip_intel.is_hosting = true;
  dnsDcResp.analysis.identity.ip_type = 'hosting';
  dnsDcResp.analysis.identity.verdict = 'datacenter_fail';
  dnsDcResp.analysis.privacy.dns = {
    status: 'danger',
    assessment: { policy_version: 3, state: 'suspected', reason: 'proxy-isp-bypass', networks: ['中国电信'] },
  };
  const dnsDcReport = reportMod.buildReport(dnsDcResp, emptyCollectors, 'zh-CN');
  if (!dnsDcReport.verdict.sub.includes('存在 DNS 泄露') || dnsDcReport.verdict.sub.includes('或')) {
    fail(`reportGeo[dns-exact-sub]: unexpected subtitle "${dnsDcReport.verdict.sub}"`);
  }
  const dnsFinding = dnsDcReport.findings.find((f) => f.id === 'dns-leak');
  if (!dnsFinding || !dnsFinding.fact.includes('当前使用数据中心出口') || dnsFinding.fact.includes('机房或代理')) {
    fail(`reportGeo[dns-hosting-fact]: unexpected DNS finding fact "${dnsFinding?.fact}"`);
  }
  const ipv6Row = dnsDcReport.leaks.find((r) => r.key === 'ipv6');
  expectEq('ipv6-none-uniform', ipv6Row?.value, '未泄露 · 未开启 IPv6');

  // 2) DNS leak + blacklist dirty subtitle states exact leak + exact reputation flag (no "或")
  const dnsBlResp = mkResp();
  dnsBlResp.analysis.privacy.dns = {
    status: 'danger',
    assessment: { policy_version: 3, state: 'suspected', reason: 'cross-region-isp', networks: ['中国联通'] },
  };
  dnsBlResp.analysis.identity.blacklist_hits = ['Spamhaus'];
  const dnsBlReport = reportMod.buildReport(dnsBlResp, emptyCollectors, 'zh-CN');
  if (!dnsBlReport.verdict.sub.includes('存在 DNS 泄露') || !dnsBlReport.verdict.sub.includes('黑名单') || dnsBlReport.verdict.sub.includes('或')) {
    fail(`reportGeo[dns-bl-sub]: unexpected subtitle "${dnsBlReport.verdict.sub}"`);
  }

  // 3) is_tor_exit reflects in IdentityCard flags without duplicating proxy-flag + tor-exit findings
  const torResp = mkResp();
  torResp.analysis.identity.is_tor_exit = true;
  const torReport = reportMod.buildReport(torResp, emptyCollectors, 'zh-CN');
  if (!torReport.identity.flags.includes('Tor')) {
    fail(`reportGeo[tor-exit-card]: expected Tor in identity.flags, got ${JSON.stringify(torReport.identity.flags)}`);
  }
  const torFindingIds = torReport.findings.map((f) => f.id);
  if (!torFindingIds.includes('tor-exit') || torFindingIds.includes('proxy-flag')) {
    fail(`reportGeo[tor-exit-dedupe]: unexpected finding IDs ${JSON.stringify(torFindingIds)}`);
  }

  // 4) Native hooked_methods without Canvas/Audio hook uses dedicated wording (no duplicate "原生指纹接口 指纹")
  const hookResp = mkResp();
  hookResp.analysis.automation = { webdriver_detected: false, overall_status: 'suspicious', hooked_methods: ['Function.prototype.toString'] };
  const hookReport = reportMod.buildReport(hookResp, emptyCollectors, 'zh-CN');
  const hookFinding = hookReport.findings.find((f) => f.id === 'fp-hooked');
  expectEq('hook-native-title', hookFinding?.title, '浏览器部分接口被修改');
  if (!hookFinding || hookFinding.fact.includes('原生指纹接口')) {
    fail(`reportGeo[hook-native-fact]: unexpected fact "${hookFinding?.fact}"`);
  }

  // 5) Hard spoof subtitle states exact signal (webdriver only vs GPU only)
  const wdResp = mkResp();
  wdResp.analysis.automation = { webdriver_detected: true, overall_status: 'detected', hooked_methods: [] };
  const wdReport = reportMod.buildReport(wdResp, emptyCollectors, 'zh-CN');
  if (!wdReport.verdict.sub.includes('自动化控制标记') || wdReport.verdict.sub.includes('或')) {
    fail(`reportGeo[spoof-wd-sub]: unexpected subtitle "${wdReport.verdict.sub}"`);
  }
}

await checkBuiltSite();
await checkSvelteSource();
await checkTerminologyAndClaims();
await checkRadarGradingContract();
await checkScanHistoryContract();
await checkI18nContract();
await checkReportAndGeoContract();
await checkRobotsAndDeploy();
await checkMacOSAndModules();

if (errors.length > 0) {
  console.error(`Contract check FAILED (${errors.length} violation(s)):`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log('Contract check PASSED (SEO, snippets, headings, CSS, terminology, radar-grading, scan-history, i18n, report-geo, robots, deploy, modules, macOS).');
