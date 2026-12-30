#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { access, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_CACHE_DIR = path.join(ROOT, 'temp', 'seo-research');
const TREG_BASE = 'https://treg.to/call';

const LOC_ALIASES = {
  us: 2840,
  gb: 2826,
  uk: 2826,
  hk: 2344,
  tw: 2158,
  sg: 2702,
  jp: 2392,
};

const ENDPOINTS = {
  ranked: 'dataforseo.google.domain.ranked_keywords',
  backlinks: 'dataforseo.web.linking_domains.list',
  keywords: 'dataforseo.x.dataforseo-labs-google-keyword-overview-live',
};

function usage() {
  console.log(`Usage:
  node scripts/seo-research.mjs <ranked|backlinks|keywords|summary> [options] [args...]

Commands:
  ranked <domain>     Top Google ranked keywords for a competitor domain (~$0.024 / 100 rows)
  backlinks <domain>  Top referring domains for a competitor domain (~$0.028 / 100 rows)
  keywords [kw...]    Batch keyword search volume, KD & intent (~$0.024 / batch)
  summary             Render Markdown summary from cached JSON files ($0)

Options:
  --loc <alias|code>  Location: us(2840), hk(2344), tw(2158), sg(2702), jp(2392), or numeric code (default: us)
  --lang <code>       Language code: en, zh_TW, zh_CN, etc. (default: en)
  --limit <n>         Row limit for ranked/backlinks (default: 100)
  --label <name>      Cache label for keywords batch (default: batch)
  --file <path>       Newline-separated keywords file for keywords command
  --cache-dir <dir>   Cache directory (default: temp/seo-research)
  --max-cost <usd>    Per-call X-Treg-Route-Max-Cost cap in USD (default: 0.15)
  --token <tok>       treg token (default: $TREG_TOKEN, $TREG_API_TOKEN, or ~/.config/treg/token)
  --refresh           Ignore local cache and force live API call
  --dry-run           Print request & cache status without calling treg.to
  --json              Emit raw JSON for ranked/backlinks/keywords
  --out <path>        Also write Markdown/JSON output to file
  -h, --help          Show help`);
}

function parseArgs(argv) {
  const opts = {
    cmd: '',
    loc: 'us',
    lang: 'en',
    limit: 100,
    label: 'batch',
    file: '',
    cacheDir: DEFAULT_CACHE_DIR,
    maxCost: '0.15',
    token: '',
    refresh: false,
    dryRun: false,
    json: false,
    out: '',
    pos: [],
  };

  if (!argv.length || argv[0] === '-h' || argv[0] === '--help') {
    usage();
    process.exit(0);
  }
  opts.cmd = argv[0];
  if (!['ranked', 'backlinks', 'keywords', 'summary'].includes(opts.cmd)) {
    throw new Error(`Unknown command: ${opts.cmd}`);
  }

  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') {
      usage();
      process.exit(0);
    } else if (a === '--loc') {
      opts.loc = argv[++i] ?? 'us';
    } else if (a === '--lang') {
      opts.lang = argv[++i] ?? 'en';
    } else if (a === '--limit') {
      opts.limit = Math.min(1000, Math.max(1, Number.parseInt(argv[++i] ?? '100', 10) || 100));
    } else if (a === '--label') {
      opts.label = argv[++i] ?? 'batch';
    } else if (a === '--file') {
      opts.file = argv[++i] ?? '';
    } else if (a === '--cache-dir') {
      opts.cacheDir = argv[++i] ?? DEFAULT_CACHE_DIR;
    } else if (a === '--max-cost') {
      opts.maxCost = argv[++i] ?? '0.15';
    } else if (a === '--token') {
      opts.token = argv[++i] ?? '';
    } else if (a === '--refresh') {
      opts.refresh = true;
    } else if (a === '--dry-run') {
      opts.dryRun = true;
    } else if (a === '--json') {
      opts.json = true;
    } else if (a === '--out') {
      opts.out = argv[++i] ?? '';
    } else if (!a.startsWith('-')) {
      opts.pos.push(a);
    } else {
      throw new Error(`Unknown option: ${a}`);
    }
  }
  return opts;
}

function resolveLocCode(loc) {
  const lower = String(loc).toLowerCase();
  if (LOC_ALIASES[lower]) return LOC_ALIASES[lower];
  const n = Number.parseInt(loc, 10);
  if (Number.isFinite(n) && n > 0) return n;
  throw new Error(`Invalid --loc "${loc}". Use us, hk, tw, sg, jp, or a DataForSEO numeric location_code.`);
}

async function resolveToken(explicit) {
  if (explicit) return explicit.trim();
  if (process.env.TREG_TOKEN) return process.env.TREG_TOKEN.trim();
  if (process.env.TREG_API_TOKEN) return process.env.TREG_API_TOKEN.trim();
  const tokenFile = path.join(os.homedir(), '.config', 'treg', 'token');
  if (existsSync(tokenFile)) {
    const content = (await readFile(tokenFile, 'utf8')).trim();
    if (content) return content;
  }
  throw new Error('Missing treg token. Set TREG_TOKEN, pass --token, or save it to ~/.config/treg/token (chmod 600).');
}

function safeSlug(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
}

async function fileExists(p) {
  try {
    await access(p);
    return true;
  } catch {
    return false; /* code-guard: allow-empty-catch -- ENOENT check helper returns false */
  }
}

async function callTreg({ endpointId, payload, cacheFile, token, maxCost, refresh, dryRun }) {
  const cached = await fileExists(cacheFile);
  if (cached && !refresh) {
    const raw = JSON.parse(await readFile(cacheFile, 'utf8'));
    return { ...raw, fromCache: true };
  }

  const url = `${TREG_BASE}/${endpointId}`;
  if (dryRun) {
    return {
      dryRun: true,
      fromCache: false,
      cacheFile,
      url,
      maxCostUsd: maxCost,
      payload,
    };
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Treg-Token': token,
      'X-Treg-Route-Max-Cost': String(maxCost),
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(45000),
  });

  const text = await res.text();
  let body;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { raw: text };
  }

  const costMicro = Number.parseInt(res.headers.get('x-treg-cost-micro') || '0', 10) || 0;
  const callId = res.headers.get('x-treg-call-id') || '';
  const resultState = res.headers.get('x-treg-result-state') || '';

  if (!res.ok) {
    throw new Error(`treg call failed (HTTP ${res.status}, callId=${callId}): ${text.slice(0, 500)}`);
  }

  const taskStatus = body?.tasks?.[0]?.status_code;
  if (taskStatus && taskStatus !== 20000) {
    throw new Error(
      `DataForSEO task error (${taskStatus}): ${body?.tasks?.[0]?.status_message || JSON.stringify(body).slice(0, 300)}`,
    );
  }

  const record = {
    endpointId,
    fetchedAt: new Date().toISOString(),
    callId,
    resultState,
    costMicro,
    costUsd: costMicro / 1e6,
    request: payload,
    response: body,
  };

  await mkdir(path.dirname(cacheFile), { recursive: true });
  await writeFile(cacheFile, JSON.stringify(record, null, 2) + '\n', 'utf8');
  return { ...record, fromCache: false };
}

function cleanDomain(d) {
  return String(d).trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/.*$/, '');
}

function extractRankedRows(record) {
  const items = record?.response?.tasks?.[0]?.result?.[0]?.items || [];
  return items.map((it) => {
    const kw = it.keyword_data?.keyword || '';
    const vol = it.keyword_data?.keyword_info?.search_volume ?? 0;
    const kd = it.keyword_data?.keyword_properties?.keyword_difficulty ?? null;
    const intent = it.keyword_data?.search_intent_info?.main_intent || '-';
    const pos = it.ranked_serp_element?.serp_item?.rank_group ?? it.ranked_serp_element?.serp_item?.rank_absolute ?? null;
    const etv = it.ranked_serp_element?.serp_item?.etv ?? 0;
    const url = it.ranked_serp_element?.serp_item?.relative_url || it.ranked_serp_element?.serp_item?.url || '';
    return { kw, vol, kd, intent, pos, etv, url };
  });
}

function extractBacklinkRows(record) {
  const items = record?.response?.tasks?.[0]?.result?.[0]?.items || [];
  return items.map((it) => ({
    domain: it.domain || '',
    rank: it.rank ?? 0,
    backlinks: it.backlinks ?? 0,
    dofollow: it.backlinks - (it.referring_links_attributes?.nofollow ?? 0),
    firstSeen: it.first_seen ? String(it.first_seen).slice(0, 10) : '-',
    tld: it.tld || '',
  }));
}

function extractKeywordRows(record) {
  const items = record?.response?.tasks?.[0]?.result?.[0]?.items || [];
  return items.map((it) => ({
    kw: it.keyword || '',
    vol: it.keyword_info?.search_volume ?? 0,
    kd: it.keyword_properties?.keyword_difficulty ?? null,
    cpc: it.keyword_info?.cpc ?? null,
    intent: it.search_intent_info?.main_intent || '-',
    competition: it.keyword_info?.competition_level || '-',
  }));
}

function formatRankedMd(record) {
  const req = record.request?.[0] || {};
  const rows = extractRankedRows(record);
  const totalCount = record?.response?.tasks?.[0]?.result?.[0]?.total_count ?? rows.length;
  const lines = [
    `## Ranked Keywords — ${req.target} (loc=${req.location_code}, lang=${req.language_code})`,
    `- Total ranked keywords in DataForSEO: **${totalCount}** | Fetched: **${rows.length}** | Cost: \`$${record.costUsd.toFixed(4)}\` (${record.fromCache ? 'cached' : 'live'})`,
    '',
  ];
  if (!rows.length) {
    lines.push('_No ranked keywords returned._');
    return lines.join('\n') + '\n';
  }
  lines.push('| Keyword | Pos | Vol | KD | ETV | Intent | URL |');
  lines.push('| --- | ---: | ---: | ---: | ---: | --- | --- |');
  for (const r of rows.slice(0, 40)) {
    lines.push(
      `| ${r.kw} | ${r.pos ?? '-'} | ${r.vol} | ${r.kd ?? '-'} | ${Number(r.etv || 0).toFixed(1)} | ${r.intent} | \`${r.url}\` |`,
    );
  }
  return lines.join('\n') + '\n';
}

function formatBacklinksMd(record) {
  const req = record.request?.[0] || {};
  const rows = extractBacklinkRows(record);
  const totalCount = record?.response?.tasks?.[0]?.result?.[0]?.total_count ?? rows.length;
  const lines = [
    `## Referring Domains — ${req.target}`,
    `- Total referring domains: **${totalCount}** | Fetched: **${rows.length}** | Cost: \`$${record.costUsd.toFixed(4)}\` (${record.fromCache ? 'cached' : 'live'})`,
    '',
  ];
  if (!rows.length) {
    lines.push('_No referring domains returned._');
    return lines.join('\n') + '\n';
  }
  lines.push('| Domain | Rank | Backlinks | First Seen |');
  lines.push('| --- | ---: | ---: | --- |');
  for (const r of rows.slice(0, 40)) {
    lines.push(`| ${r.domain} | ${r.rank} | ${r.backlinks} | ${r.firstSeen} |`);
  }
  return lines.join('\n') + '\n';
}

function formatKeywordsMd(record, label) {
  const req = record.request?.[0] || {};
  const rows = extractKeywordRows(record).sort((a, b) => (b.vol || 0) - (a.vol || 0));
  const lines = [
    `## Keyword Overview — ${label} (loc=${req.location_code}, lang=${req.language_code})`,
    `- Keywords returned: **${rows.length}** | Cost: \`$${record.costUsd.toFixed(4)}\` (${record.fromCache ? 'cached' : 'live'})`,
    '',
  ];
  if (!rows.length) {
    lines.push('_No keyword data returned._');
    return lines.join('\n') + '\n';
  }
  lines.push('| Keyword | Vol | KD | CPC | Intent | Comp |');
  lines.push('| --- | ---: | ---: | ---: | --- | --- |');
  for (const r of rows) {
    lines.push(
      `| ${r.kw} | ${r.vol} | ${r.kd ?? '-'} | ${r.cpc != null ? '$' + Number(r.cpc).toFixed(2) : '-'} | ${r.intent} | ${r.competition} |`,
    );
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
  const cacheDir = path.resolve(opts.cacheDir);

  if (opts.cmd === 'summary') {
    let files = [];
    try {
      files = (await readdir(cacheDir)).filter((f) => f.endsWith('.json')).sort();
    } catch {
      throw new Error(`Cache directory not found: ${cacheDir}`);
    }
    let totalUsd = 0;
    const sections = ['# SEO Research Cache Summary', ''];
    for (const f of files) {
      const rec = JSON.parse(await readFile(path.join(cacheDir, f), 'utf8'));
      rec.fromCache = true;
      totalUsd += rec.costUsd || 0;
      if (rec.endpointId === ENDPOINTS.ranked) sections.push(formatRankedMd(rec));
      else if (rec.endpointId === ENDPOINTS.backlinks) sections.push(formatBacklinksMd(rec));
      else if (rec.endpointId === ENDPOINTS.keywords) sections.push(formatKeywordsMd(rec, f.replace(/\.json$/, '')));
    }
    sections.splice(1, 0, `- Cached files: **${files.length}** | Cumulative API cost: **\`$${totalUsd.toFixed(4)}\`**`, '');
    await emitOutput(sections.join('\n'), opts.out);
    return;
  }

  const token = opts.dryRun ? '' : await resolveToken(opts.token);
  const locCode = resolveLocCode(opts.loc);

  if (opts.cmd === 'ranked') {
    const domain = cleanDomain(opts.pos[0] || '');
    if (!domain) throw new Error('Usage: seo-research.mjs ranked <domain> [--loc us] [--lang en] [--limit 100]');
    const payload = [
      {
        target: domain,
        location_code: locCode,
        language_code: opts.lang,
        limit: opts.limit,
      },
    ];
    const cacheFile = path.join(cacheDir, `ranked__${safeSlug(domain)}__${locCode}-${safeSlug(opts.lang)}.json`);
    const rec = await callTreg({
      endpointId: ENDPOINTS.ranked,
      payload,
      cacheFile,
      token,
      maxCost: opts.maxCost,
      refresh: opts.refresh,
      dryRun: opts.dryRun,
    });
    const out = opts.dryRun || opts.json ? JSON.stringify(rec, null, 2) + '\n' : formatRankedMd(rec);
    await emitOutput(out, opts.out);
    return;
  }

  if (opts.cmd === 'backlinks') {
    const domain = cleanDomain(opts.pos[0] || '');
    if (!domain) throw new Error('Usage: seo-research.mjs backlinks <domain> [--limit 100]');
    const payload = [
      {
        target: domain,
        limit: opts.limit,
        order_by: ['rank,desc'],
      },
    ];
    const cacheFile = path.join(cacheDir, `backlinks__${safeSlug(domain)}.json`);
    const rec = await callTreg({
      endpointId: ENDPOINTS.backlinks,
      payload,
      cacheFile,
      token,
      maxCost: opts.maxCost,
      refresh: opts.refresh,
      dryRun: opts.dryRun,
    });
    const out = opts.dryRun || opts.json ? JSON.stringify(rec, null, 2) + '\n' : formatBacklinksMd(rec);
    await emitOutput(out, opts.out);
    return;
  }

  if (opts.cmd === 'keywords') {
    let kws = [...opts.pos];
    if (opts.file) {
      const txt = await readFile(opts.file, 'utf8');
      kws.push(
        ...txt
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l && !l.startsWith('#')),
      );
    }
    kws = [...new Set(kws.map((k) => k.trim()).filter(Boolean))];
    if (!kws.length) throw new Error('Usage: seo-research.mjs keywords [--label name] [--file list.txt] kw1 kw2 ...');
    if (kws.length > 700) throw new Error(`Batch has ${kws.length} keywords; split into <= 700 per batch.`);

    const payload = [
      {
        location_code: locCode,
        language_code: opts.lang,
        include_clickstream_data: false,
        include_serp_info: true,
        keywords: kws,
      },
    ];
    const cacheFile = path.join(cacheDir, `keywords__${safeSlug(opts.label)}__${locCode}-${safeSlug(opts.lang)}.json`);
    const rec = await callTreg({
      endpointId: ENDPOINTS.keywords,
      payload,
      cacheFile,
      token,
      maxCost: opts.maxCost,
      refresh: opts.refresh,
      dryRun: opts.dryRun,
    });
    const out = opts.dryRun || opts.json ? JSON.stringify(rec, null, 2) + '\n' : formatKeywordsMd(rec, opts.label);
    await emitOutput(out, opts.out);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
