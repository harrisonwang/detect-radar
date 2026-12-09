#!/usr/bin/env node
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
    '/', '/en/',
    '/dns-leak-test/', '/en/dns-leak-test/',
    '/webrtc-leak-test/', '/en/webrtc-leak-test/',
    '/ipv6-leak-test/', '/en/ipv6-leak-test/',
    '/split-routing-test/', '/en/split-routing-test/',
  ]);

  const htmlFiles = (await walkDistHtml(DIST_DIR)).sort();
  if (htmlFiles.length === 0) {
    fail('No built HTML files found in client/dist');
    return;
  }

  for (const htmlFile of htmlFiles) {
    const rel = '/' + path.relative(DIST_DIR, htmlFile).replace(/index\.html$/, '').replace(/\\/g, '/');
    const html = await readFile(htmlFile, 'utf8');
    const cleanBody = stripScriptsAndStyles(html);

    const h1Count = (cleanBody.match(/<h1\b/gi) ?? []).length;
    if (h1Count !== 1) {
      fail(`${rel}: expected exactly 1 <h1>, found ${h1Count}`);
    }

    if (!/<meta\s+name="description"\s+content="[^"]+"/i.test(html)) {
      fail(`${rel}: missing non-empty <meta name="description">`);
    }

    checkDomNesting(html, rel);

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
      const asideCount = (mainChunk.match(/<aside\b/gi) ?? []).length;
      const isHome = rel === '/' || rel === '/en/';
      const maxAsides = isHome ? 0 : 1;
      if (asideCount > maxAsides) {
        fail(`${rel}: core tool page exceeds static <aside> ceiling (${asideCount} > ${maxAsides}); keep tool single-screen and link guides inline`);
      }
      const mainTextLen = mainChunk.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().length;
      const isEn = rel.startsWith('/en/');
      const maxChars = isHome ? (isEn ? 500 : 300) : (isEn ? 950 : 550);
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
      try {
        const js = await readFile(jsPath, 'utf8');
        for (const cssMatch of js.matchAll(/["'](\.?\.?\/[^"']+\.css)["']/g)) {
          const resolved = new URL(cssMatch[1], `https://detectradar.local${compUrl}`).pathname;
          if (!linkedCss.has(resolved)) {
            fail(`${rel}: client:load bundle ${compUrl} references unlinked CSS ${resolved}`);
          }
        }
      } catch {
      }
    }
  }
}

async function checkSvelteSource() {
  const svelteFiles = await walk(path.join(CLIENT_DIR, 'src', 'components'), (p) => p.endsWith('.svelte'));
  for (const file of svelteFiles) {
    const rel = path.relative(ROOT, file);
    const src = await readFile(file, 'utf8');
    if (/<h[23]\b/i.test(src)) {
      fail(`${rel}: real-time diagnostic/tool components must use <p>, not <h2>/<h3>`);
    }
    const isConditionalReportChild =
      rel.startsWith('client/src/components/report/') && !rel.endsWith('/AppHeader.svelte');
    if (isConditionalReportChild && /<style\b/i.test(src)) {
      fail(`${rel}: conditional child inside client:load island must place styles in client/src/styles/global.css`);
    }
  }
}

async function checkTerminologyAndClaims() {
  const zhUrl = pathToFileURL(path.join(CLIENT_DIR, 'src', 'i18n', 'messages', 'zh.ts')).href;
  const { zh } = await import(zhUrl);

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
    { re: /(?<!不|非|别|无|并非|无法|不能|严禁|绝不|绝非)(防封号|保证通过风控|百分百匿名|100%\s*匿名)/g, label: 'overclaim phrase' },
  ];
  for (const f of copyFiles) {
    const txt = await readFile(f, 'utf8');
    const rel = path.relative(ROOT, f);
    for (const { re, label } of bannedAffirmative) {
      const m = txt.match(re);
      if (m) {
        fail(`${rel}: contains forbidden ${label}: ${m[0]}`);
      }
    }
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

await checkBuiltSite();
await checkSvelteSource();
await checkTerminologyAndClaims();
await checkRobotsAndDeploy();
await checkMacOSAndModules();

if (errors.length > 0) {
  console.error(`Contract check FAILED (${errors.length} violation(s)):`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log('Contract check PASSED (SEO, snippets, headings, CSS, terminology, robots, deploy, modules, macOS).');
