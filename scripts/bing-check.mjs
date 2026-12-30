#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API_BASE = 'https://ssl.bing.com/webmaster/api.svc/json';

function usage() {
  console.log(`Usage:
  node scripts/bing-check.mjs [report|inspect|sites|submit|submit-sitemap] [options] [urls...]

Commands:
  sites           List verified sites in Bing Webmaster Tools
  report          Traffic trend, crawl/index stats, top queries & pages, striking-distance (#6-#20) (default)
  inspect         Check Bing URL index/crawl status (GetUrlInfo) for /sitemap.xml or explicit URLs
  submit          Submit /sitemap.xml or explicit URLs via Bing SubmitUrlBatch API
  submit-sitemap  Submit https://<domain>/sitemap.xml via Bing SubmitFeed API

Options:
  --site <url>        Verified Bing site URL or bare domain (default: auto-detect detectradar.com)
  --days <n>          Lookback window in days for report aggregation (default: 28)
  --key <key|path>    API key string or file path (default: $BING_WEBMASTER_API_KEY or ~/.config/bing/api-key)
  --sitemap <src>     Sitemap file path or https:// URL for inspect / submit / submit-sitemap
  --concurrency <n>   Parallel GetUrlInfo requests (default: 1, polite rate limit for Bing)
  --delay <ms>        Delay between GetUrlInfo requests in ms (default: 350; note Bing throttles bulk GetUrlInfo)
  --all               Show all inspected URLs (default prints summary + unindexed/non-200 issues)
  --json              Emit JSON instead of Markdown
  --out <path>        Also write output to file
  --dry-run           Verify credentials and print planned requests without calling Bing APIs
  -h, --help          Show help`);
}

function parseArgs(argv) {
  const opts = {
    cmd: 'report',
    site: '',
    days: 28,
    key: '',
    sitemap: '',
    concurrency: 1,
    delayMs: 350,
    all: false,
    json: false,
    out: '',
    dryRun: false,
    urls: [],
  };

  let i = 0;
  if (argv[0] && ['report', 'inspect', 'sites', 'submit', 'submit-sitemap'].includes(argv[0])) {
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
      opts.concurrency = Math.min(4, Math.max(1, Number.parseInt(argv[++i] ?? '1', 10) || 1));
    } else if (a === '--delay') {
      opts.delayMs = Math.max(0, Number.parseInt(argv[++i] ?? '350', 10) || 350);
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

async function resolveApiKey(explicit) {
  if (explicit) {
    const candidate = explicit.startsWith('~/') ? path.join(os.homedir(), explicit.slice(2)) : explicit;
    try {
      const content = (await readFile(candidate, 'utf8')).trim();
      if (content) return { apiKey: content, source: candidate };
    } catch {
      return { apiKey: explicit.trim(), source: '--key' };
    }
  }
  if (process.env.BING_WEBMASTER_API_KEY) {
    return { apiKey: process.env.BING_WEBMASTER_API_KEY.trim(), source: '$BING_WEBMASTER_API_KEY' };
  }
  const keyFile = path.join(os.homedir(), '.config', 'bing', 'api-key');
  if (existsSync(keyFile)) {
    const content = (await readFile(keyFile, 'utf8')).trim();
    if (content) return { apiKey: content, source: keyFile };
  }
  throw new Error(
    'Missing Bing Webmaster API key. Generate one in Bing Webmaster Tools -> Settings -> API Access -> API Key, then save it to ~/.config/bing/api-key (chmod 600) or set BING_WEBMASTER_API_KEY.',
  );
}

function parseBingDate(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const m = raw.match(/\/Date\((-?\d+)/);
  if (!m) return null;
  const ms = Number.parseInt(m[1], 10);
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return new Date(ms);
}

function utcDayMs(d) {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function fmtDate(d) {
  return d ? d.toISOString().slice(0, 10) : '-';
}

function fmtDayMs(ms) {
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : '-';
}

function fmtPct(v) {
  return `${(v * 100).toFixed(1)}%`;
}

function shortPath(urlStr) {
  try {
    const u = new URL(urlStr);
    return u.pathname + u.search;
  } catch {
    return urlStr;
  }
}

async function bingGet(method, apiKey, params = {}) {
  const qs = new URLSearchParams({ ...params, apikey: apiKey });
  const url = `${API_BASE}/${method}?${qs.toString()}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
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
    const msg = json?.Message || json?.ErrorCode || text || `HTTP ${res.status}`;
    throw new Error(`Bing API error (${res.status}) ${method}: ${String(msg).slice(0, 300)}`);
  }
  return json.d;
}

async function bingPost(method, apiKey, payload) {
  const qs = new URLSearchParams({ apikey: apiKey });
  const url = `${API_BASE}/${method}?${qs.toString()}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Accept: 'application/json',
    },
    body: JSON.stringify(payload),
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
    const msg = json?.Message || json?.ErrorCode || text || `HTTP ${res.status}`;
    throw new Error(`Bing API error (${res.status}) ${method}: ${String(msg).slice(0, 300)}`);
  }
  return json.d;
}

async function listSites(apiKey) {
  const rows = (await bingGet('GetUserSites', apiKey)) || [];
  return rows.sort((a, b) => String(a.Url || '').localeCompare(String(b.Url || '')));
}

function resolveSiteUrl(requested, sites) {
  if (!sites.length) {
    throw new Error('No verified sites found in this Bing Webmaster Tools account.');
  }
  if (!requested) {
    const preferred = sites.find((s) => String(s.Url || '').includes('detectradar.com')) || sites[0];
    return preferred.Url;
  }
  const exact = sites.find((s) => s.Url === requested);
  if (exact) return exact.Url;

  const bare = requested.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
  const matched =
    sites.find((s) => String(s.Url || '').toLowerCase() === `https://${bare}/`) ||
    sites.find((s) => String(s.Url || '').toLowerCase().includes(bare));
  if (matched) return matched.Url;

  throw new Error(
    `Site "${requested}" not found in Bing Webmaster sites: ${sites.map((s) => s.Url).join(', ')}`,
  );
}

function aggregateByKey(rows, keyField, cutoffDayMs) {
  const map = new Map();
  for (const r of rows || []) {
    const dt = parseBingDate(r.Date);
    if (dt && utcDayMs(dt) < cutoffDayMs) continue;
    const key = String(r[keyField] || '').trim();
    if (!key) continue;
    const impr = Number(r.Impressions || 0);
    const clicks = Number(r.Clicks || 0);
    const pos = Number(r.AvgImpressionPosition || r.AvgClickPosition || 0);
    const prev = map.get(key) || { key, impressions: 0, clicks: 0, weightedPos: 0, posImpr: 0 };
    prev.impressions += impr;
    prev.clicks += clicks;
    if (pos > 0 && impr > 0) {
      prev.weightedPos += pos * impr;
      prev.posImpr += impr;
    }
    map.set(key, prev);
  }
  return [...map.values()].map((x) => ({
    key: x.key,
    impressions: x.impressions,
    clicks: x.clicks,
    ctr: x.impressions > 0 ? x.clicks / x.impressions : 0,
    position: x.posImpr > 0 ? x.weightedPos / x.posImpr : 0,
  }));
}

function sumTrafficWindow(rows, startDayMs, endDayMs) {
  let clicks = 0;
  let impressions = 0;
  const seenDays = new Set();
  for (const r of rows || []) {
    const dt = parseBingDate(r.Date);
    if (!dt) continue;
    const t = utcDayMs(dt);
    if (t >= startDayMs && t <= endDayMs) {
      clicks += Number(r.Clicks || 0);
      impressions += Number(r.Impressions || 0);
      seenDays.add(t);
    }
  }
  return {
    clicks,
    impressions,
    ctr: impressions > 0 ? clicks / impressions : 0,
    daysWithData: seenDays.size,
  };
}

function latestDayMs(rows) {
  let maxMs = -Infinity;
  for (const r of rows || []) {
    const dt = parseBingDate(r.Date);
    if (!dt) continue;
    const dayMs = utcDayMs(dt);
    if (dayMs > maxMs) maxMs = dayMs;
  }
  return Number.isFinite(maxMs) ? maxMs : null;
}

function fmtDelta(curr, prev) {
  if (prev === 0 && curr === 0) return '0';
  const diff = curr - prev;
  const sign = diff > 0 ? '+' : '';
  if (prev === 0) return `+${curr} (new)`;
  return `${sign}${diff} (${sign}${((diff / prev) * 100).toFixed(0)}%)`;
}

async function runReport(apiKey, siteUrl, days) {
  const [trafficRows, crawlRows, queryRows, pageRows, feedRows, crawlIssues, quota] = await Promise.all([
    bingGet('GetRankAndTrafficStats', apiKey, { siteUrl }),
    bingGet('GetCrawlStats', apiKey, { siteUrl }),
    bingGet('GetQueryStats', apiKey, { siteUrl }),
    bingGet('GetPageStats', apiKey, { siteUrl }),
    bingGet('GetFeeds', apiKey, { siteUrl }).catch(() => null),
    bingGet('GetCrawlIssues', apiKey, { siteUrl }).catch(() => null),
    bingGet('GetUrlSubmissionQuota', apiKey, { siteUrl }).catch(() => null),
  ]);

  const DAY_MS = 86400 * 1000;
  const todayDayMs = utcDayMs(new Date());
  const anchorTrafficEnd = latestDayMs(trafficRows) ?? todayDayMs;
  const currStart = anchorTrafficEnd - (days - 1) * DAY_MS;
  const prevEnd = currStart - DAY_MS;
  const prevStart = prevEnd - (days - 1) * DAY_MS;

  const rangeCurr = { startDate: fmtDayMs(currStart), endDate: fmtDayMs(anchorTrafficEnd) };
  const rangePrev = { startDate: fmtDayMs(prevStart), endDate: fmtDayMs(prevEnd) };

  const currTraffic = sumTrafficWindow(trafficRows, currStart, anchorTrafficEnd);
  const prevTraffic = sumTrafficWindow(trafficRows, prevStart, prevEnd);

  const sortedCrawl = (crawlRows || [])
    .map((r) => ({ ...r, _date: parseBingDate(r.Date) }))
    .filter((r) => r._date)
    .map((r) => ({ ...r, _dayMs: utcDayMs(r._date) }))
    .sort((a, b) => b._dayMs - a._dayMs);
  const latestCrawl = sortedCrawl[0] || null;
  const crawlEnd = latestCrawl ? latestCrawl._dayMs : anchorTrafficEnd;
  const crawlStart = crawlEnd - (days - 1) * DAY_MS;
  const recentCrawl = sortedCrawl.filter((r) => r._dayMs >= crawlStart && r._dayMs <= crawlEnd);
  const crawlWindow = {
    startDate: fmtDayMs(crawlStart),
    endDate: fmtDayMs(crawlEnd),
    crawledPages: recentCrawl.reduce((s, r) => s + Number(r.CrawledPages || 0), 0),
    crawlErrors: recentCrawl.reduce((s, r) => s + Number(r.CrawlErrors || 0), 0),
    code2xx: recentCrawl.reduce((s, r) => s + Number(r.Code2xx || 0), 0),
    code4xx: recentCrawl.reduce((s, r) => s + Number(r.Code4xx || 0), 0),
    code5xx: recentCrawl.reduce((s, r) => s + Number(r.Code5xx || 0), 0),
    blockedByRobots: recentCrawl.reduce((s, r) => s + Number(r.BlockedByRobotsTxt || 0), 0),
  };

  const queries = aggregateByKey(queryRows, 'Query', currStart).sort(
    (a, b) => b.impressions - a.impressions || b.clicks - a.clicks,
  );
  const pages = aggregateByKey(pageRows, 'Query', currStart).sort(
    (a, b) => b.impressions - a.impressions || b.clicks - a.clicks,
  );
  const striking = queries
    .filter((q) => q.position >= 5.5 && q.position <= 20.5 && q.impressions >= 2)
    .sort((a, b) => b.impressions - a.impressions || a.position - b.position)
    .slice(0, 25);

  const feeds = Array.isArray(feedRows)
    ? feedRows.map((f) => ({
        url: String(f.Url || ''),
        type: String(f.Type || ''),
        status: String(f.Status || ''),
        urlCount: Number(f.UrlCount || 0),
        submitted: fmtDate(parseBingDate(f.Submitted)),
        lastCrawled: fmtDate(parseBingDate(f.LastCrawled)),
      }))
    : null;
  const issues = Array.isArray(crawlIssues) ? crawlIssues : null;
  const submissionQuota = quota
    ? {
        daily: Number(quota.DailyQuota ?? 0),
        monthly: Number(quota.MonthlyQuota ?? 0),
      }
    : null;

  return {
    siteUrl,
    days,
    rangeCurr,
    rangePrev,
    currTraffic,
    prevTraffic,
    latestCrawl: latestCrawl
      ? {
          date: fmtDate(latestCrawl._date),
          inIndex: Number(latestCrawl.InIndex || 0),
          inLinks: Number(latestCrawl.InLinks || 0),
        }
      : null,
    crawlWindow,
    feeds,
    crawlIssues: issues,
    submissionQuota,
    striking,
    queries: queries.slice(0, 30),
    pages: pages.slice(0, 30),
  };
}

function formatReportMd(rep) {
  const currCoverage =
    rep.currTraffic.daysWithData < rep.days ? ` (${rep.currTraffic.daysWithData}/${rep.days}d with data)` : '';
  const prevCoverage =
    rep.prevTraffic.daysWithData < rep.days ? ` (${rep.prevTraffic.daysWithData}/${rep.days}d with data)` : '';
  const lines = [
    `# Bing Webmaster Report — ${rep.siteUrl}`,
    `- Current window: \`${rep.rangeCurr.startDate}\` → \`${rep.rangeCurr.endDate}\`${currCoverage}`,
    `- Previous window: \`${rep.rangePrev.startDate}\` → \`${rep.rangePrev.endDate}\`${prevCoverage}`,
    '',
  ];

  lines.push('## 1. Search Traffic Summary');
  lines.push('| Metric | Current | Previous | Delta |');
  lines.push('| --- | ---: | ---: | ---: |');
  lines.push(`| Clicks | ${rep.currTraffic.clicks} | ${rep.prevTraffic.clicks} | ${fmtDelta(rep.currTraffic.clicks, rep.prevTraffic.clicks)} |`);
  lines.push(`| Impressions | ${rep.currTraffic.impressions} | ${rep.prevTraffic.impressions} | ${fmtDelta(rep.currTraffic.impressions, rep.prevTraffic.impressions)} |`);
  lines.push(`| CTR | ${fmtPct(rep.currTraffic.ctr)} | ${fmtPct(rep.prevTraffic.ctr)} | ${((rep.currTraffic.ctr - rep.prevTraffic.ctr) * 100).toFixed(1)}pp |`);

  lines.push('');
  lines.push('## 2. Index & Crawl Health');
  if (rep.latestCrawl) {
    lines.push(
      `- Latest snapshot (\`${rep.latestCrawl.date}\`): **InIndex = ${rep.latestCrawl.inIndex}** | **InLinks = ${rep.latestCrawl.inLinks}**`,
    );
  }
  lines.push(
    `- Last ${rep.days}d crawl totals (\`${rep.crawlWindow.startDate}\` → \`${rep.crawlWindow.endDate}\`): Crawled=${rep.crawlWindow.crawledPages} | 2xx=${rep.crawlWindow.code2xx} | 4xx=${rep.crawlWindow.code4xx} | 5xx=${rep.crawlWindow.code5xx} | Errors=${rep.crawlWindow.crawlErrors} | RobotsBlocked=${rep.crawlWindow.blockedByRobots}`,
  );
  if (rep.crawlIssues !== null) {
    lines.push(`- Active crawl issues (\`GetCrawlIssues\`): **${rep.crawlIssues.length}**`);
  }
  if (rep.submissionQuota) {
    lines.push(
      `- URL submission quota remaining: **${rep.submissionQuota.daily}** / day | **${rep.submissionQuota.monthly}** / month`,
    );
  }
  if (rep.feeds !== null) {
    if (!rep.feeds.length) {
      lines.push('- Sitemaps (`GetFeeds`): _none submitted_');
    } else {
      for (const f of rep.feeds) {
        lines.push(
          `- Sitemap \`${f.url}\`: Status=${f.status || '-'} | UrlCount=**${f.urlCount}** | Submitted=${f.submitted} | LastCrawled=${f.lastCrawled}`,
        );
      }
    }
  }

  lines.push('');
  lines.push('## 3. Striking Distance Opportunities (Pos 5.5–20.5, Impr >= 2)');
  if (!rep.striking.length) {
    lines.push('_None yet in this window._');
  } else {
    lines.push('| Query | Pos | Impr | Clicks | CTR |');
    lines.push('| --- | ---: | ---: | ---: | ---: |');
    for (const q of rep.striking) {
      lines.push(`| ${q.key} | ${q.position.toFixed(1)} | ${q.impressions} | ${q.clicks} | ${fmtPct(q.ctr)} |`);
    }
  }

  lines.push('');
  lines.push('## 4. Top Queries (by Impressions)');
  if (!rep.queries.length) {
    lines.push('_No query data recorded in this window._');
  } else {
    lines.push('| Query | Impr | Clicks | CTR | Avg Pos |');
    lines.push('| --- | ---: | ---: | ---: | ---: |');
    for (const q of rep.queries) {
      lines.push(`| ${q.key} | ${q.impressions} | ${q.clicks} | ${fmtPct(q.ctr)} | ${q.position > 0 ? q.position.toFixed(1) : '-'} |`);
    }
  }

  lines.push('');
  lines.push('## 5. Top Pages (by Impressions)');
  if (!rep.pages.length) {
    lines.push('_No page data recorded in this window._');
  } else {
    lines.push('| Page | Impr | Clicks | CTR | Avg Pos |');
    lines.push('| --- | ---: | ---: | ---: | ---: |');
    for (const p of rep.pages) {
      lines.push(`| \`${shortPath(p.key)}\` | ${p.impressions} | ${p.clicks} | ${fmtPct(p.ctr)} | ${p.position > 0 ? p.position.toFixed(1) : '-'} |`);
    }
  }
  return lines.join('\n') + '\n';
}

async function resolveSitemapUrls(opts, siteUrl) {
  if (opts.urls.length > 0) return opts.urls;

  let source = opts.sitemap;
  if (!source) {
    const domain = siteUrl.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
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

  let xml;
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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function bingGetUrlInfoWithRetry(apiKey, siteUrl, targetUrl) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return (await bingGet('GetUrlInfo', apiKey, { siteUrl, url: targetUrl })) || {};
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/Throttle/i.test(msg) && attempt < 3) {
        await sleep(1200 * (attempt + 1));
        continue;
      }
      throw err;
    }
  }
  return {};
}

async function runInspect(apiKey, siteUrl, urls, concurrency, delayMs = 350) {
  const results = new Array(urls.length);
  let cursor = 0;
  let consecutiveThrottles = 0;
  let throttledAbort = false;

  async function worker() {
    while (true) {
      const idx = cursor++;
      if (idx >= urls.length) break;
      const targetUrl = urls[idx];
      if (throttledAbort) {
        results[idx] = {
          url: targetUrl,
          isPage: false,
          httpStatus: 0,
          discovered: '-',
          lastCrawled: '-',
          anchorCount: 0,
          docSize: 0,
          ok: false,
          error: 'Skipped after repeated Bing ThrottleHost responses',
        };
        continue;
      }
      if (idx > 0 && delayMs > 0) await sleep(delayMs);
      try {
        const info = await bingGetUrlInfoWithRetry(apiKey, siteUrl, targetUrl);
        consecutiveThrottles = 0;
        const httpStatus = Number(info.HttpStatus || 0);
        const lastCrawled = fmtDate(parseBingDate(info.LastCrawledDate));
        const discovered = fmtDate(parseBingDate(info.DiscoveryDate));
        // Bing GetUrlInfo often returns HttpStatus=0 on valid indexed pages; treat 0 or 2xx with a crawl date as crawled OK.
        const statusOk = httpStatus === 0 || (httpStatus >= 200 && httpStatus < 300);
        results[idx] = {
          url: targetUrl,
          isPage: Boolean(info.IsPage),
          httpStatus,
          discovered,
          lastCrawled,
          anchorCount: Number(info.AnchorCount || 0),
          docSize: Number(info.DocumentSize || 0),
          ok: statusOk && lastCrawled !== '-',
          error: null,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/Throttle/i.test(msg)) {
          consecutiveThrottles += 1;
          if (consecutiveThrottles >= 3) throttledAbort = true;
        } else {
          consecutiveThrottles = 0;
        }
        results[idx] = {
          url: targetUrl,
          isPage: false,
          httpStatus: 0,
          discovered: '-',
          lastCrawled: '-',
          anchorCount: 0,
          docSize: 0,
          ok: false,
          error: msg,
        };
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, () => worker()));
  return results;
}

function formatInspectMd(siteUrl, results, showAll) {
  const crawledOk = results.filter((r) => r.ok);
  const issues = results.filter((r) => !r.ok);

  const lines = [
    `# Bing URL Inspection — ${siteUrl}`,
    `- Total checked: **${results.length}** | Crawled: **${crawledOk.length}** | Uncrawled / Issues: **${issues.length}**`,
    '',
    '## Uncrawled / Action Required',
  ];

  if (!issues.length) {
    lines.push('_All checked URLs have been crawled in Bing._');
  } else {
    lines.push('| URL | HTTP | Discovered | Last Crawled | Anchors | Note |');
    lines.push('| --- | ---: | --- | --- | ---: | --- |');
    for (const r of issues) {
      lines.push(
        `| \`${shortPath(r.url)}\` | ${r.httpStatus || '-'} | ${r.discovered} | ${r.lastCrawled} | ${r.anchorCount} | ${r.error || (r.lastCrawled === '-' ? 'Not yet crawled' : `HTTP ${r.httpStatus}`)} |`,
      );
    }
  }

  if (showAll && crawledOk.length) {
    lines.push('');
    lines.push('## Crawled URLs');
    lines.push('| URL | Discovered | Last Crawled | Anchors | DocBytes |');
    lines.push('| --- | --- | --- | ---: | ---: |');
    for (const r of crawledOk) {
      lines.push(`| \`${shortPath(r.url)}\` | ${r.discovered} | ${r.lastCrawled} | ${r.anchorCount} | ${r.docSize} |`);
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

  if (opts.dryRun) {
    let keyStatus = 'missing';
    try {
      const k = await resolveApiKey(opts.key);
      keyStatus = `present (${k.source})`;
    } catch {
      keyStatus = 'missing (~/.config/bing/api-key or BING_WEBMASTER_API_KEY)';
    }
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          cmd: opts.cmd,
          apiKey: keyStatus,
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

  const { apiKey } = await resolveApiKey(opts.key);
  const sites = await listSites(apiKey);

  if (opts.cmd === 'sites') {
    const out = opts.json
      ? JSON.stringify(sites, null, 2) + '\n'
      : ['# Verified Bing Webmaster Sites', ...sites.map((s) => `- \`${s.Url}\` (verified=${Boolean(s.IsVerified)})`)].join('\n') + '\n';
    await emitOutput(out, opts.out);
    return;
  }

  const siteUrl = resolveSiteUrl(opts.site, sites);

  if (opts.cmd === 'report') {
    const rep = await runReport(apiKey, siteUrl, opts.days);
    const out = opts.json ? JSON.stringify(rep, null, 2) + '\n' : formatReportMd(rep);
    await emitOutput(out, opts.out);
    return;
  }

  if (opts.cmd === 'inspect') {
    const urls = await resolveSitemapUrls(opts, siteUrl);
    const results = await runInspect(apiKey, siteUrl, urls, opts.concurrency, opts.delayMs);
    const out = opts.json
      ? JSON.stringify({ siteUrl, results }, null, 2) + '\n'
      : formatInspectMd(siteUrl, results, opts.all);
    await emitOutput(out, opts.out);
    return;
  }

  if (opts.cmd === 'submit') {
    const urls = await resolveSitemapUrls(opts, siteUrl);
    for (let i = 0; i < urls.length; i += 500) {
      const batch = urls.slice(i, i + 500);
      await bingPost('SubmitUrlBatch', apiKey, { siteUrl, urlList: batch });
    }
    const out = opts.json
      ? JSON.stringify({ siteUrl, submitted: urls.length, urls }, null, 2) + '\n'
      : `# Bing SubmitUrlBatch OK — ${siteUrl}\n- Submitted **${urls.length}** URL(s)\n`;
    await emitOutput(out, opts.out);
    return;
  }

  if (opts.cmd === 'submit-sitemap') {
    const domain = siteUrl.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
    const feedUrl = opts.sitemap && /^https?:\/\//i.test(opts.sitemap) ? opts.sitemap : `https://${domain}/sitemap.xml`;
    await bingPost('SubmitFeed', apiKey, { siteUrl, feedUrl });
    const out = opts.json
      ? JSON.stringify({ siteUrl, feedUrl, ok: true }, null, 2) + '\n'
      : `# Bing SubmitFeed OK — ${siteUrl}\n- Submitted sitemap: \`${feedUrl}\`\n`;
    await emitOutput(out, opts.out);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
