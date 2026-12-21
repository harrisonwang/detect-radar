#!/usr/bin/env node
import crypto from 'node:crypto';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE_READONLY = 'https://www.googleapis.com/auth/webmasters.readonly';
const SCOPE_WRITE = 'https://www.googleapis.com/auth/webmasters';

function usage() {
  console.log(`Usage:
  node scripts/gsc-check.mjs [report|inspect|sites|submit-sitemap] [options] [urls...]

Commands:
  sites           List verified GSC properties accessible by the Service Account
  report          28d vs prev 28d summary + striking-distance (#6-#20) + low-CTR pages (default)
  inspect         Run GSC URL Inspection API against /sitemap.xml or explicit URLs
  submit-sitemap  Notify GSC to re-fetch the site's sitemap.xml (requires siteFullUser)

Options:
  --site <prop>       GSC property (e.g. sc-domain:detectradar.com, https://detectradar.com/, or bare domain)
  --days <n>          Lookback window in days for report (default: 28)
  --key <path>        Service Account JSON path (default: $GOOGLE_APPLICATION_CREDENTIALS or ~/.config/gsc/sa.json)
  --sitemap <src>     Sitemap file path or https:// URL for inspect
  --concurrency <n>   Parallel URL Inspection requests (default: 4)
  --all               Show all inspected URLs (default prints summary + non-indexed details)
  --json              Emit JSON instead of Markdown
  --out <path>        Also write output to file
  --dry-run           Verify credentials and print planned requests without calling Google APIs
  -h, --help          Show help`);
}

function parseArgs(argv) {
  const opts = {
    cmd: 'report',
    site: '',
    days: 28,
    key: process.env.GOOGLE_APPLICATION_CREDENTIALS || path.join(os.homedir(), '.config', 'gsc', 'sa.json'),
    sitemap: '',
    concurrency: 4,
    all: false,
    json: false,
    out: '',
    dryRun: false,
    urls: [],
  };

  let i = 0;
  if (argv[0] && ['report', 'inspect', 'sites', 'submit-sitemap'].includes(argv[0])) {
    opts.cmd = argv[0];
    i = 1;
  }

  for (; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') {
      usage();
      process.exit(0);
    } else if (a === '--site') {
      opts.site = argv[++i] ?? '';
    } else if (a === '--days') {
      opts.days = Math.max(1, Number.parseInt(argv[++i] ?? '28', 10) || 28);
    } else if (a === '--key') {
      opts.key = argv[++i] ?? '';
    } else if (a === '--sitemap') {
      opts.sitemap = argv[++i] ?? '';
    } else if (a === '--concurrency') {
      opts.concurrency = Math.min(8, Math.max(1, Number.parseInt(argv[++i] ?? '4', 10) || 4));
    } else if (a === '--all') {
      opts.all = true;
    } else if (a === '--json') {
      opts.json = true;
    } else if (a === '--out') {
      opts.out = argv[++i] ?? '';
    } else if (a === '--dry-run') {
      opts.dryRun = true;
    } else if (!a.startsWith('-')) {
      opts.urls.push(a);
    } else {
      throw new Error(`Unknown option: ${a}`);
    }
  }
  return opts;
}

function b64url(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

async function loadServiceAccount(keyPath) {
  const resolved = keyPath.startsWith('~/') ? path.join(os.homedir(), keyPath.slice(2)) : keyPath;
  const raw = await readFile(resolved, 'utf8');
  const sa = JSON.parse(raw);
  if (!sa.client_email || !sa.private_key) {
    throw new Error(`Invalid service account JSON at ${resolved}: missing client_email or private_key`);
  }
  return { sa, resolved };
}

async function getAccessToken(sa, scope = SCOPE_READONLY) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope,
      aud: sa.token_uri || TOKEN_URL,
      iat: now,
      exp: now + 3600,
    }),
  );
  const unsigned = `${header}.${claim}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(unsigned), sa.private_key);
  const assertion = `${unsigned}.${b64url(sig)}`;

  const res = await fetch(sa.token_uri || TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(`OAuth token exchange failed (HTTP ${res.status}): ${JSON.stringify(data)}`);
  }
  return data.access_token;
}

async function apiFetch(url, token, init = {}) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
    signal: AbortSignal.timeout(30000),
  });
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    const msg = json?.error?.message || text || `HTTP ${res.status}`;
    throw new Error(`GSC API error (${res.status}) ${url}: ${msg}`);
  }
  return json;
}

async function listSites(token) {
  const data = await apiFetch('https://www.googleapis.com/webmasters/v3/sites', token);
  return (data.siteEntry || []).sort((a, b) => a.siteUrl.localeCompare(b.siteUrl));
}

function resolveSiteUrl(requested, sites) {
  if (!sites.length) {
    throw new Error('Service Account has no accessible GSC properties. Add its client_email in GSC Settings -> Users and permissions.');
  }
  if (!requested) {
    const preferred =
      sites.find((s) => s.siteUrl.includes('detectradar.com') && s.siteUrl.startsWith('sc-domain:')) ||
      sites.find((s) => s.siteUrl.includes('detectradar.com')) ||
      sites[0];
    return preferred.siteUrl;
  }
  const exact = sites.find((s) => s.siteUrl === requested);
  if (exact) return exact.siteUrl;

  const bare = requested.replace(/^sc-domain:/, '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const matched =
    sites.find((s) => s.siteUrl === `sc-domain:${bare}`) ||
    sites.find((s) => s.siteUrl === `https://${bare}/`) ||
    sites.find((s) => s.siteUrl.includes(bare));
  if (matched) return matched.siteUrl;

  throw new Error(
    `Site "${requested}" not found in accessible GSC properties: ${sites.map((s) => s.siteUrl).join(', ')}`,
  );
}

function fmtDate(d) {
  return d.toISOString().slice(0, 10);
}

function daysAgo(n) {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - n);
  return d;
}

async function queryAnalytics(token, siteUrl, body) {
  const endpoint = `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;
  const data = await apiFetch(endpoint, token, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return data.rows || [];
}

function sumRows(rows) {
  if (!rows.length) return { clicks: 0, impressions: 0, ctr: 0, position: 0 };
  let clicks = 0;
  let impressions = 0;
  let weightedPos = 0;
  for (const r of rows) {
    clicks += r.clicks || 0;
    impressions += r.impressions || 0;
    weightedPos += (r.position || 0) * (r.impressions || 0);
  }
  return {
    clicks,
    impressions,
    ctr: impressions > 0 ? clicks / impressions : 0,
    position: impressions > 0 ? weightedPos / impressions : 0,
  };
}

function fmtPct(v) {
  return `${(v * 100).toFixed(1)}%`;
}

function fmtDelta(curr, prev, isPct = false, invert = false) {
  if (prev === 0 && curr === 0) return '0';
  const diff = curr - prev;
  const sign = diff > 0 ? '+' : '';
  if (isPct) return `${sign}${(diff * 100).toFixed(1)}pp`;
  if (invert) return `${sign}${diff.toFixed(1)}`;
  if (prev === 0) return `+${curr} (new)`;
  const pct = ((diff / prev) * 100).toFixed(0);
  return `${sign}${diff} (${sign}${pct}%)`;
}

async function runReport(token, siteUrl, days) {
  // GSC typically lags ~2 days
  const endCurr = daysAgo(2);
  const startCurr = daysAgo(2 + days - 1);
  const endPrev = daysAgo(2 + days);
  const startPrev = daysAgo(2 + days * 2 - 1);

  const rangeCurr = { startDate: fmtDate(startCurr), endDate: fmtDate(endCurr) };
  const rangePrev = { startDate: fmtDate(startPrev), endDate: fmtDate(endPrev) };

  const querySafe = (body) =>
    queryAnalytics(token, siteUrl, body).catch((e) => ({ __error: e instanceof Error ? e.message : String(e) }));

  const [
    currDaily,
    prevDaily,
    queries,
    pages,
    queryPages,
    aiCurrRows,
    aiPrevRows,
    aiPages,
    aiCountries,
    aiDevices,
  ] = await Promise.all([
    queryAnalytics(token, siteUrl, { ...rangeCurr, dimensions: ['date'], rowLimit: 100 }),
    queryAnalytics(token, siteUrl, { ...rangePrev, dimensions: ['date'], rowLimit: 100 }),
    queryAnalytics(token, siteUrl, { ...rangeCurr, dimensions: ['query'], rowLimit: 100 }),
    queryAnalytics(token, siteUrl, { ...rangeCurr, dimensions: ['page'], rowLimit: 100 }),
    queryAnalytics(token, siteUrl, { ...rangeCurr, dimensions: ['query', 'page'], rowLimit: 250 }),
    querySafe({ ...rangeCurr, type: 'web', scope: 'GENERATIVE_AI' }),
    querySafe({ ...rangePrev, type: 'web', scope: 'GENERATIVE_AI' }),
    querySafe({ ...rangeCurr, type: 'web', scope: 'GENERATIVE_AI', dimensions: ['page'], rowLimit: 50 }),
    querySafe({ ...rangeCurr, type: 'web', scope: 'GENERATIVE_AI', dimensions: ['country'], rowLimit: 15 }),
    querySafe({ ...rangeCurr, type: 'web', scope: 'GENERATIVE_AI', dimensions: ['device'], rowLimit: 10 }),
  ]);

  const currSummary = sumRows(currDaily);
  const prevSummary = sumRows(prevDaily);

  let generativeAi;
  if (aiCurrRows?.__error) {
    generativeAi = { status: 'unavailable', error: aiCurrRows.__error };
  } else {
    const aiCurr = sumRows(Array.isArray(aiCurrRows) ? aiCurrRows : []);
    const aiPrev = sumRows(Array.isArray(aiPrevRows) ? aiPrevRows : []);
    generativeAi = {
      status: 'ok',
      currSummary: {
        clicks: aiCurr.clicks,
        impressions: aiCurr.impressions,
        ctr: aiCurr.ctr,
        clickShare: currSummary.clicks > 0 ? aiCurr.clicks / currSummary.clicks : 0,
        impressionShare: currSummary.impressions > 0 ? aiCurr.impressions / currSummary.impressions : 0,
      },
      prevSummary: {
        clicks: aiPrev.clicks,
        impressions: aiPrev.impressions,
        ctr: aiPrev.ctr,
        clickShare: prevSummary.clicks > 0 ? aiPrev.clicks / prevSummary.clicks : 0,
        impressionShare: prevSummary.impressions > 0 ? aiPrev.impressions / prevSummary.impressions : 0,
      },
      pages: (Array.isArray(aiPages) ? [...aiPages] : [])
        .sort((a, b) => (b.clicks || 0) - (a.clicks || 0) || (b.impressions || 0) - (a.impressions || 0))
        .slice(0, 25),
      countries: (Array.isArray(aiCountries) ? [...aiCountries] : [])
        .sort((a, b) => (b.clicks || 0) - (a.clicks || 0) || (b.impressions || 0) - (a.impressions || 0))
        .slice(0, 10),
      devices: (Array.isArray(aiDevices) ? [...aiDevices] : [])
        .sort((a, b) => (b.clicks || 0) - (a.clicks || 0) || (b.impressions || 0) - (a.impressions || 0)),
    };
  }

  const striking = queryPages
    .filter((r) => r.position >= 5.5 && r.position <= 20.5 && r.impressions >= 2)
    .sort((a, b) => b.impressions - a.impressions || a.position - b.position)
    .slice(0, 25);

  const lowCtrPages = pages
    .filter((r) => r.position <= 12 && r.impressions >= 10 && r.ctr < 0.03)
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 15);

  return {
    siteUrl,
    rangeCurr,
    rangePrev,
    currSummary,
    prevSummary,
    generativeAi,
    queries: queries.sort((a, b) => b.impressions - a.impressions).slice(0, 40),
    pages: pages.sort((a, b) => b.impressions - a.impressions).slice(0, 40),
    striking,
    lowCtrPages,
  };
}

function shortPath(urlStr) {
  try {
    const u = new URL(urlStr);
    return u.pathname + u.search;
  } catch {
    return urlStr;
  }
}

function formatReportMd(rep) {
  const lines = [];
  lines.push(`# GSC Report — ${rep.siteUrl}`);
  lines.push(`- Current window: \`${rep.rangeCurr.startDate}\` → \`${rep.rangeCurr.endDate}\``);
  lines.push(`- Previous window: \`${rep.rangePrev.startDate}\` → \`${rep.rangePrev.endDate}\``);
  lines.push('');
  lines.push('## 1. Period Summary');
  lines.push('| Metric | Current | Previous | Delta |');
  lines.push('| --- | ---: | ---: | ---: |');
  lines.push(`| Clicks | ${rep.currSummary.clicks} | ${rep.prevSummary.clicks} | ${fmtDelta(rep.currSummary.clicks, rep.prevSummary.clicks)} |`);
  lines.push(`| Impressions | ${rep.currSummary.impressions} | ${rep.prevSummary.impressions} | ${fmtDelta(rep.currSummary.impressions, rep.prevSummary.impressions)} |`);
  lines.push(`| CTR | ${fmtPct(rep.currSummary.ctr)} | ${fmtPct(rep.prevSummary.ctr)} | ${fmtDelta(rep.currSummary.ctr, rep.prevSummary.ctr, true)} |`);
  lines.push(`| Avg Position | ${rep.currSummary.position.toFixed(1)} | ${rep.prevSummary.position.toFixed(1)} | ${fmtDelta(rep.currSummary.position, rep.prevSummary.position, false, true)} |`);

  lines.push('');
  lines.push('## 2. Generative AI (AI Overviews & AI Mode)');
  if (!rep.generativeAi || rep.generativeAi.status !== 'ok') {
    lines.push(`_Unavailable (${rep.generativeAi?.error || 'no data'})._`);
  } else {
    const ai = rep.generativeAi;
    lines.push('_Subset of overall Web search (`scope=GENERATIVE_AI`, query/position dimensions unavailable in API); do not add on top of Section 1 totals._');
    lines.push('');
    lines.push('| Metric | Current | Previous | Delta | Share of Overall |');
    lines.push('| --- | ---: | ---: | ---: | ---: |');
    lines.push(`| AI Clicks | ${ai.currSummary.clicks} | ${ai.prevSummary.clicks} | ${fmtDelta(ai.currSummary.clicks, ai.prevSummary.clicks)} | ${fmtPct(ai.currSummary.clickShare)} |`);
    lines.push(`| AI Impressions | ${ai.currSummary.impressions} | ${ai.prevSummary.impressions} | ${fmtDelta(ai.currSummary.impressions, ai.prevSummary.impressions)} | ${fmtPct(ai.currSummary.impressionShare)} |`);
    lines.push(`| AI CTR | ${fmtPct(ai.currSummary.ctr)} | ${fmtPct(ai.prevSummary.ctr)} | ${fmtDelta(ai.currSummary.ctr, ai.prevSummary.ctr, true)} | — |`);
    if (ai.countries.length || ai.devices.length) {
      const cText = ai.countries.slice(0, 6).map((r) => `${r.keys[0]} ${r.clicks}/${r.impressions}`).join(', ');
      const dText = ai.devices.map((r) => `${r.keys[0]} ${r.clicks}/${r.impressions}`).join(', ');
      lines.push('');
      if (cText) lines.push(`- **Top Countries (clicks/impr)**: ${cText}`);
      if (dText) lines.push(`- **By Device (clicks/impr)**: ${dText}`);
    }
    if (ai.pages.length) {
      lines.push('');
      lines.push('| Page | Impr | Clicks | CTR |');
      lines.push('| --- | ---: | ---: | ---: |');
      for (const r of ai.pages.slice(0, 15)) {
        lines.push(`| \`${shortPath(r.keys[0])}\` | ${r.impressions} | ${r.clicks} | ${fmtPct(r.ctr)} |`);
      }
    }
  }

  lines.push('');
  lines.push('## 3. Striking Distance Opportunities (Pos 5.5–20.5, Impr >= 2)');
  if (!rep.striking.length) {
    lines.push('_None yet in this window._');
  } else {
    lines.push('| Query | Page | Pos | Impr | Clicks | CTR |');
    lines.push('| --- | --- | ---: | ---: | ---: | ---: |');
    for (const r of rep.striking) {
      lines.push(`| ${r.keys[0]} | \`${shortPath(r.keys[1])}\` | ${r.position.toFixed(1)} | ${r.impressions} | ${r.clicks} | ${fmtPct(r.ctr)} |`);
    }
  }

  lines.push('');
  lines.push('## 4. Low-CTR Pages (Pos <= 12, Impr >= 10, CTR < 3%)');
  if (!rep.lowCtrPages.length) {
    lines.push('_None in this window._');
  } else {
    lines.push('| Page | Pos | Impr | Clicks | CTR |');
    lines.push('| --- | ---: | ---: | ---: | ---: |');
    for (const r of rep.lowCtrPages) {
      lines.push(`| \`${shortPath(r.keys[0])}\` | ${r.position.toFixed(1)} | ${r.impressions} | ${r.clicks} | ${fmtPct(r.ctr)} |`);
    }
  }

  lines.push('');
  lines.push('## 5. Top Queries (by Impressions)');
  if (!rep.queries.length) {
    lines.push('_No queries recorded._');
  } else {
    lines.push('| Query | Impr | Clicks | CTR | Pos |');
    lines.push('| --- | ---: | ---: | ---: | ---: |');
    for (const r of rep.queries.slice(0, 30)) {
      lines.push(`| ${r.keys[0]} | ${r.impressions} | ${r.clicks} | ${fmtPct(r.ctr)} | ${r.position.toFixed(1)} |`);
    }
  }

  lines.push('');
  lines.push('## 6. Top Pages (by Impressions)');
  if (!rep.pages.length) {
    lines.push('_No pages recorded._');
  } else {
    lines.push('| Page | Impr | Clicks | CTR | Pos |');
    lines.push('| --- | ---: | ---: | ---: | ---: |');
    for (const r of rep.pages.slice(0, 30)) {
      lines.push(`| \`${shortPath(r.keys[0])}\` | ${r.impressions} | ${r.clicks} | ${fmtPct(r.ctr)} | ${r.position.toFixed(1)} |`);
    }
  }
  return lines.join('\n') + '\n';
}

async function resolveInspectUrls(opts, siteUrl) {
  if (opts.urls.length > 0) return opts.urls;

  let xml = '';
  let source = opts.sitemap;
  if (!source) {
    const domain = siteUrl.replace(/^sc-domain:/, '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (domain === 'detectradar.com') {
      const localSitemap = path.join(ROOT, 'client', 'dist', 'sitemap.xml');
      try {
        await access(localSitemap);
        source = localSitemap;
      } catch {
        source = `https://${domain}/sitemap.xml`;
      }
    } else {
      source = `https://${domain}/sitemap.xml`;
    }
  }

  if (/^https?:\/\//i.test(source)) {
    const res = await fetch(source, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`Failed to fetch sitemap ${source}: HTTP ${res.status}`);
    xml = await res.text();
  } else {
    xml = await readFile(source, 'utf8');
  }

  const urls = Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/g), (m) => m[1].trim());
  if (!urls.length) throw new Error(`No <loc> entries parsed from ${source}`);
  return urls;
}

async function runInspect(token, siteUrl, urls, concurrency) {
  const results = new Array(urls.length);
  let cursor = 0;

  async function worker() {
    while (true) {
      const idx = cursor++;
      if (idx >= urls.length) break;
      const inspectionUrl = urls[idx];
      try {
        const data = await apiFetch(
          'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect',
          token,
          {
            method: 'POST',
            body: JSON.stringify({ inspectionUrl, siteUrl }),
          },
        );
        const idxRes = data.inspectionResult?.indexStatusResult || {};
        results[idx] = {
          url: inspectionUrl,
          verdict: idxRes.verdict || 'UNKNOWN',
          coverageState: idxRes.coverageState || 'UNKNOWN',
          indexingState: idxRes.indexingState || '',
          robotsTxtState: idxRes.robotsTxtState || '',
          pageFetchState: idxRes.pageFetchState || '',
          lastCrawlTime: idxRes.lastCrawlTime ? idxRes.lastCrawlTime.slice(0, 10) : '-',
          userCanonical: idxRes.userCanonical || '',
          googleCanonical: idxRes.googleCanonical || '',
          error: null,
        };
      } catch (err) {
        results[idx] = {
          url: inspectionUrl,
          verdict: 'ERROR',
          coverageState: err instanceof Error ? err.message : String(err),
          lastCrawlTime: '-',
          error: true,
        };
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, () => worker()));
  return results;
}

function formatInspectMd(siteUrl, results, showAll) {
  const indexed = results.filter((r) => r.verdict === 'PASS');
  const issues = results.filter((r) => r.verdict !== 'PASS');
  const canonicalDiff = results.filter(
    (r) => r.googleCanonical && r.userCanonical && r.googleCanonical !== r.userCanonical,
  );

  const lines = [];
  lines.push(`# GSC URL Inspection — ${siteUrl}`);
  lines.push(`- Total checked: **${results.length}** | Indexed (PASS): **${indexed.length}** | Non-indexed / Issues: **${issues.length}** | Canonical mismatch: **${canonicalDiff.length}**`);
  lines.push('');

  lines.push('## Non-Indexed / Action Required');
  if (!issues.length) {
    lines.push('_All checked URLs are indexed (PASS)._');
  } else {
    lines.push('| URL | Verdict | Coverage State | Fetch | Last Crawl |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const r of issues) {
      lines.push(`| \`${shortPath(r.url)}\` | ${r.verdict} | ${r.coverageState} | ${r.pageFetchState || '-'} | ${r.lastCrawlTime} |`);
    }
  }

  if (canonicalDiff.length) {
    lines.push('');
    lines.push('## Canonical Mismatch');
    lines.push('| URL | User Canonical | Google Canonical |');
    lines.push('| --- | --- | --- |');
    for (const r of canonicalDiff) {
      lines.push(`| \`${shortPath(r.url)}\` | \`${shortPath(r.userCanonical)}\` | \`${shortPath(r.googleCanonical)}\` |`);
    }
  }

  if (showAll && indexed.length) {
    lines.push('');
    lines.push('## Indexed URLs (PASS)');
    lines.push('| URL | Coverage State | Last Crawl |');
    lines.push('| --- | --- | --- |');
    for (const r of indexed) {
      lines.push(`| \`${shortPath(r.url)}\` | ${r.coverageState} | ${r.lastCrawlTime} |`);
    }
  }
  return lines.join('\n') + '\n';
}

async function emitOutput(text, outPath) {
  process.stdout.write(text);
  if (outPath) {
    await mkdir(path.dirname(path.resolve(outPath)), { recursive: true });
    await writeFile(outPath, text, 'utf8');
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const { sa, resolved } = await loadServiceAccount(opts.key);

  if (opts.dryRun) {
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          cmd: opts.cmd,
          keyPath: resolved,
          clientEmail: sa.client_email,
          site: opts.site || '(auto)',
          days: opts.days,
          urls: opts.urls,
        },
        null,
        2,
      ),
    );
    return;
  }

  const scope = opts.cmd === 'submit-sitemap' ? SCOPE_WRITE : SCOPE_READONLY;
  const token = await getAccessToken(sa, scope);
  const sites = await listSites(token);

  if (opts.cmd === 'sites') {
    const out = opts.json
      ? JSON.stringify(sites, null, 2) + '\n'
      : ['# Accessible GSC Properties', ...sites.map((s) => `- \`${s.siteUrl}\` (${s.permissionLevel})`)].join('\n') + '\n';
    await emitOutput(out, opts.out);
    return;
  }

  const siteUrl = resolveSiteUrl(opts.site, sites);

  if (opts.cmd === 'submit-sitemap') {
    const domain = siteUrl.replace(/^sc-domain:/, '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    const feedpath = opts.sitemap && /^https?:\/\//i.test(opts.sitemap) ? opts.sitemap : `https://${domain}/sitemap.xml`;
    const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/sitemaps/${encodeURIComponent(feedpath)}`;
    await apiFetch(endpoint, token, { method: 'PUT' });
    const status = await apiFetch(endpoint, token, { method: 'GET' });
    const out = opts.json
      ? JSON.stringify({ siteUrl, feedpath, status }, null, 2) + '\n'
      : [
          `# GSC Sitemap Submitted — ${siteUrl}`,
          `- Feed: \`${feedpath}\``,
          `- Last submitted: \`${status.lastSubmitted || '-'}\``,
          `- Last downloaded: \`${status.lastDownloaded || '-'}\``,
          `- Warnings: ${status.warnings ?? 0} | Errors: ${status.errors ?? 0}`,
          ...(status.contents || []).map((c) => `- Type \`${c.type}\`: submitted=${c.submitted}, indexed=${c.indexed}`),
        ].join('\n') + '\n';
    await emitOutput(out, opts.out);
    return;
  }

  if (opts.cmd === 'report') {
    const rep = await runReport(token, siteUrl, opts.days);
    const out = opts.json ? JSON.stringify(rep, null, 2) + '\n' : formatReportMd(rep);
    await emitOutput(out, opts.out);
    return;
  }

  if (opts.cmd === 'inspect') {
    const urls = await resolveInspectUrls(opts, siteUrl);
    const results = await runInspect(token, siteUrl, urls, opts.concurrency);
    const out = opts.json
      ? JSON.stringify({ siteUrl, results }, null, 2) + '\n'
      : formatInspectMd(siteUrl, results, opts.all);
    await emitOutput(out, opts.out);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
