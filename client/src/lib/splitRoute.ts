import { countryName, getLocaleConfig, getMessages, type Locale } from '../i18n';
import { formatCompareLocation, formatCompareOperator } from './comparePresentation';
import { countryFlag } from './countryFlag';
import { dnsProvider, normalizeGeoBucket } from './dnsPresentation';
import { canonicalIP, extractFirstPublicIP, isIPv6Address, isPublicGlobalIP } from './ip';
import type { CompareEndpoint, IPIntel, SplitExitGeo } from './types';

export type SplitCategory =
  | 'domestic'
  | 'ai'
  | 'community'
  | 'dev'
  | 'payment'
  | 'social'
  | 'crypto'
  | 'prediction';

export type SplitRowKey = 'site' | SplitCategory;

export type SplitTargetId =
  | 'chatgpt'
  | 'claude'
  | 'grok'
  | 'perplexity'
  | 'openrouter'
  | 'midjourney'
  | 'x'
  | 'discord'
  | 'medium'
  | 'substack'
  | 'wise'
  | 'revolut'
  | 'lemonsqueezy'
  | 'polar'
  | 'linuxdo'
  | 'nodeseek'
  | 'v2ex'
  | 'producthunt'
  | 'stackoverflow'
  | 'npm'
  | 'aws'
  | 'gitlab'
  | 'docker'
  | 'notion'
  | 'cloudflare'
  | 'okx'
  | 'coinbase'
  | 'kraken'
  | 'bitget'
  | 'polymarket'
  | 'metaculus'
  | 'tencent'
  | 'bytedance'
  | 'netease';

export type SplitStatus = 'idle' | 'running' | 'done';

interface SplitTarget {
  id: SplitTargetId;
  category: SplitCategory;
  kind: 'cftrace' | 'headip' | 'plainip';
  url: string;
  fallbackUrl?: string;
  headers?: string[];
}

export const SPLIT_TARGETS: readonly SplitTarget[] = [
  // AI
  { id: 'chatgpt', category: 'ai', kind: 'cftrace', url: 'https://chatgpt.com/cdn-cgi/trace' },
  { id: 'claude', category: 'ai', kind: 'cftrace', url: 'https://claude.ai/cdn-cgi/trace' },
  { id: 'grok', category: 'ai', kind: 'cftrace', url: 'https://grok.com/cdn-cgi/trace' },
  { id: 'perplexity', category: 'ai', kind: 'cftrace', url: 'https://www.perplexity.ai/cdn-cgi/trace' },
  { id: 'openrouter', category: 'ai', kind: 'cftrace', url: 'https://openrouter.ai/cdn-cgi/trace' },
  { id: 'midjourney', category: 'ai', kind: 'cftrace', url: 'https://www.midjourney.com/cdn-cgi/trace' },
  // 社交媒体
  { id: 'x', category: 'social', kind: 'cftrace', url: 'https://x.com/cdn-cgi/trace' },
  { id: 'discord', category: 'social', kind: 'cftrace', url: 'https://gateway.discord.gg/cdn-cgi/trace' },
  { id: 'medium', category: 'social', kind: 'cftrace', url: 'https://medium.com/cdn-cgi/trace' },
  { id: 'substack', category: 'social', kind: 'cftrace', url: 'https://substack.com/cdn-cgi/trace' },
  // 跨境支付
  { id: 'wise', category: 'payment', kind: 'cftrace', url: 'https://wise.com/cdn-cgi/trace' },
  { id: 'revolut', category: 'payment', kind: 'cftrace', url: 'https://www.revolut.com/cdn-cgi/trace' },
  { id: 'lemonsqueezy', category: 'payment', kind: 'cftrace', url: 'https://www.lemonsqueezy.com/cdn-cgi/trace' },
  { id: 'polar', category: 'payment', kind: 'cftrace', url: 'https://polar.sh/cdn-cgi/trace' },
  // 技术社区
  { id: 'linuxdo', category: 'community', kind: 'cftrace', url: 'https://linux.do/cdn-cgi/trace' },
  { id: 'nodeseek', category: 'community', kind: 'cftrace', url: 'https://www.nodeseek.com/cdn-cgi/trace' },
  { id: 'v2ex', category: 'community', kind: 'cftrace', url: 'https://www.v2ex.com/cdn-cgi/trace' },
  {
    id: 'producthunt',
    category: 'community',
    kind: 'cftrace',
    url: 'https://www.producthunt.com/cdn-cgi/trace',
    fallbackUrl: 'https://producthunt.com/cdn-cgi/trace',
  },
  { id: 'stackoverflow', category: 'community', kind: 'cftrace', url: 'https://stackoverflow.com/cdn-cgi/trace' },
  // 开发工具
  { id: 'npm', category: 'dev', kind: 'cftrace', url: 'https://registry.npmjs.org/cdn-cgi/trace' },
  { id: 'aws', category: 'dev', kind: 'plainip', url: 'https://checkip.amazonaws.com/' },
  { id: 'gitlab', category: 'dev', kind: 'cftrace', url: 'https://gitlab.com/cdn-cgi/trace' },
  { id: 'docker', category: 'dev', kind: 'cftrace', url: 'https://hub.docker.com/cdn-cgi/trace' },
  {
    id: 'notion',
    category: 'dev',
    kind: 'cftrace',
    url: 'https://www.notion.so/cdn-cgi/trace',
    fallbackUrl: 'https://notion.so/cdn-cgi/trace',
  },
  { id: 'cloudflare', category: 'dev', kind: 'cftrace', url: 'https://www.cloudflare.com/cdn-cgi/trace' },
  // 加密货币
  { id: 'okx', category: 'crypto', kind: 'cftrace', url: 'https://www.okx.com/cdn-cgi/trace' },
  { id: 'coinbase', category: 'crypto', kind: 'cftrace', url: 'https://coinbase.com/cdn-cgi/trace' },
  { id: 'kraken', category: 'crypto', kind: 'cftrace', url: 'https://www.kraken.com/cdn-cgi/trace' },
  { id: 'bitget', category: 'crypto', kind: 'cftrace', url: 'https://www.bitget.com/cdn-cgi/trace' },
  // 预测市场
  { id: 'polymarket', category: 'prediction', kind: 'cftrace', url: 'https://polymarket.com/cdn-cgi/trace' },
  { id: 'metaculus', category: 'prediction', kind: 'cftrace', url: 'https://www.metaculus.com/cdn-cgi/trace' },
  // 国内站点
  { id: 'tencent', category: 'domestic', kind: 'plainip', url: 'https://ipv4.gdt.qq.com/get_client_ip' },
  {
    id: 'bytedance',
    category: 'domestic',
    kind: 'headip',
    url: 'https://perfops.byte-test.com/500b-bench.jpg',
    headers: ['x-request-ip', 'x-response-cinfo'],
  },
  {
    id: 'netease',
    category: 'domestic',
    kind: 'headip',
    url: 'https://necaptcha.nosdn.127.net/ab7f4275c1744aa28e0a8f3a1c58c532.png',
    headers: ['cdn-user-ip'],
  },
];

export const CATEGORY_ORDER: readonly SplitCategory[] = [
  'ai',
  'social',
  'payment',
  'community',
  'dev',
  'crypto',
  'prediction',
  'domestic',
];

const TARGET_CAT_MAP = new Map<SplitTargetId, SplitCategory>(SPLIT_TARGETS.map((t) => [t.id, t.category]));

const PROBE_TIMEOUT_MS = 6000;
const H3_FOLLOWUP_TIMEOUT_MS = 2500;
const H3_FOLLOWUP_DELAY_MS = 220;
const PROBE_CONCURRENCY = 8;
const BASELINE_STORAGE_KEY = 'detectradar:split:baseline:v1';
const LAST_STORAGE_KEY = 'detectradar:split:last:v1';

export interface SplitH3BypassInfo {
  h3Ip: string;
  h3Country?: string;
  tcpIp?: string;
  tcpCountry?: string;
}

export interface SplitProbeResult {
  id: SplitTargetId;
  ok: boolean;
  ip?: string;
  country?: string;
  latencyMs?: number;
  warp?: boolean;
  http?: string;
  h3Bypass?: SplitH3BypassInfo;
}

export type SplitResults = Partial<Record<SplitTargetId, SplitProbeResult>>;

export interface SelfExitInput {
  ip: string;
  countryCode: string;
  place: string;
  asn: string;
  latencyMs?: number;
}

export interface SplitLeaf {
  key: string;
  label: string;
  kind: 'site' | 'self' | 'terminal';
  targetId?: SplitTargetId;
  category?: SplitCategory;
  latencyMs?: number;
  h3Bypass?: SplitH3BypassInfo;
}

export interface SplitCategoryRow {
  key: SplitRowKey;
  label: string;
  leaves: SplitLeaf[];
}

export interface SplitGroup {
  key: string;
  ip: string;
  countryCode: string;
  place: string;
  asn: string;
  isSelf: boolean;
  isIPv6: boolean;
  isWarp: boolean;
  terminalJoined: boolean;
  avgLatencyMs?: number;
  leaves: SplitLeaf[];
  bypassLeaves: SplitLeaf[];
  rows: SplitCategoryRow[];
}

export interface SplitView {
  groups: SplitGroup[];
  terminalGroup: SplitGroup | null;
  failed: SplitLeaf[];
  pending: SplitLeaf[];
  done: number;
  total: number;
  exitCount: number;
  bypassCount: number;
}

export interface SplitTargetRecord {
  ip: string;
  country: string;
  place: string;
  ok: boolean;
}

export interface SplitSnapshot {
  time: number;
  exitCount: number;
  targets: Record<string, SplitTargetRecord>;
}

export interface SplitDrift {
  key: string;
  label: string;
  kind: 'switched' | 'failed' | 'recovered';
  prevCountry: string;
  prevPlace: string;
  prevIp: string;
  currCountry: string;
  currPlace: string;
  currIp: string;
}

export interface SplitDiff {
  changes: SplitDrift[];
  unchanged: number;
  total: number;
  comparedAt: number;
}

export { countryFlag };

function timeoutSignal(ms: number): AbortSignal | undefined {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  if (typeof AbortController === 'undefined') return undefined;
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

function elapsedMs(t0: number): number {
  return Math.max(1, Math.round(performance.now() - t0));
}

interface CfTraceParsed {
  ip: string;
  country: string;
  warp: boolean;
  http: string;
}

function parseCfTrace(text: string): CfTraceParsed | null {
  const entries: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const idx = line.indexOf('=');
    if (idx > 0) entries[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  const ip = extractFirstPublicIP(entries.ip);
  if (!ip) return null;
  const loc = (entries.loc ?? '').toUpperCase();
  const warpRaw = (entries.warp ?? '').toLowerCase();
  const http = (entries.http ?? '').toLowerCase();
  return {
    ip,
    country: /^[A-Z]{2}$/.test(loc) && loc !== 'XX' ? loc : '',
    warp: warpRaw === 'on' || warpRaw === 'plus',
    http,
  };
}

async function fetchCfTraceUrl(url: string, timeoutMs = PROBE_TIMEOUT_MS): Promise<CfTraceParsed | null> {
  const resp = await fetch(url, {
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: timeoutSignal(timeoutMs),
  });
  if (!resp.ok) return null;
  return parseCfTrace(await resp.text());
}

async function probeTarget(target: SplitTarget): Promise<SplitProbeResult> {
  const failed: SplitProbeResult = { id: target.id, ok: false };
  const t0 = performance.now();
  try {
    if (target.kind === 'headip') {
      const resp = await fetch(target.url, {
        method: 'HEAD',
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: timeoutSignal(PROBE_TIMEOUT_MS),
      });
      if (!resp.ok) return failed;
      for (const h of target.headers ?? []) {
        const raw = resp.headers.get(h);
        if (!raw) continue;
        const ip = extractFirstPublicIP(raw);
        if (ip) return { id: target.id, ok: true, ip, latencyMs: elapsedMs(t0) };
      }
      return failed;
    }

    if (target.kind === 'plainip') {
      const resp = await fetch(target.url, {
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: timeoutSignal(PROBE_TIMEOUT_MS),
      });
      if (!resp.ok) return failed;
      const ip = extractFirstPublicIP(await resp.text());
      if (!ip) return failed;
      return { id: target.id, ok: true, ip, latencyMs: elapsedMs(t0) };
    }

    let trace = await fetchCfTraceUrl(target.url).catch(() => null);
    if (!trace && target.fallbackUrl) {
      trace = await fetchCfTraceUrl(target.fallbackUrl).catch(() => null);
    }
    if (!trace) return failed;
    return {
      id: target.id,
      ok: true,
      ip: trace.ip,
      country: trace.country,
      latencyMs: elapsedMs(t0),
      warp: trace.warp,
      http: trace.http,
    };
  } catch {
    return failed;
  }
}

export async function runSplitProbes(
  onResult: (result: SplitProbeResult) => void,
  onPhase?: (phase: 'primary' | 'h3') => void,
): Promise<void> {
  onPhase?.('primary');
  const firstPass = new Map<SplitTargetId, SplitProbeResult>();
  let cursor = 0;
  const worker = async () => {
    while (cursor < SPLIT_TARGETS.length) {
      const target = SPLIT_TARGETS[cursor++];
      const res = await probeTarget(target);
      firstPass.set(target.id, res);
      onResult(res);
    }
  };
  const count = Math.min(PROBE_CONCURRENCY, SPLIT_TARGETS.length);
  await Promise.all(Array.from({ length: count }, () => worker()));

  const followupTargets = SPLIT_TARGETS.filter((t) => {
    if (t.kind !== 'cftrace') return false;
    const prev = firstPass.get(t.id);
    return Boolean(prev?.ok && prev.ip && prev.http !== 'http/3');
  });
  if (followupTargets.length === 0) return;

  onPhase?.('h3');
  await new Promise<void>((resolve) => setTimeout(resolve, H3_FOLLOWUP_DELAY_MS));

  let fCursor = 0;
  const followupWorker = async () => {
    while (fCursor < followupTargets.length) {
      const target = followupTargets[fCursor++];
      const prev = firstPass.get(target.id);
      if (!prev?.ok || !prev.ip) continue;
      let trace = await fetchCfTraceUrl(target.url, H3_FOLLOWUP_TIMEOUT_MS).catch(() => null);
      if (!trace && target.fallbackUrl) {
        trace = await fetchCfTraceUrl(target.fallbackUrl, H3_FOLLOWUP_TIMEOUT_MS).catch(() => null);
      }
      if (!trace || trace.http !== 'http/3') continue;
      const tcpIp = canonicalIP(prev.ip);
      const h3Ip = canonicalIP(trace.ip);
      if (!tcpIp || !h3Ip || tcpIp === h3Ip) continue;
      onResult({
        ...prev,
        h3Bypass: {
          h3Ip,
          h3Country: trace.country,
          tcpIp,
          tcpCountry: prev.country,
        },
      });
    }
  };
  const fCount = Math.min(PROBE_CONCURRENCY, followupTargets.length);
  await Promise.all(Array.from({ length: fCount }, () => followupWorker()));
}

function joinPlace(parts: string[]): string {
  return parts.map((p) => p.trim()).filter(Boolean).join(' · ');
}

function formatASN(raw?: string): string {
  const s = (raw ?? '').trim().toUpperCase();
  if (!s) return '';
  const num = s.startsWith('AS') ? s.slice(2) : s;
  return /^\d+$/.test(num) ? `AS${num}` : s;
}

export function selfExitFromIntel(info: IPIntel, locale: Locale, latencyMs?: number): SelfExitInput {
  const cc = normalizeGeoBucket(info);
  const city = (info.city ?? '').trim();
  const countryLabel = cc ? countryName(cc, locale) : '';
  const loc = city && city !== countryLabel ? city : countryLabel;
  const op = dnsProvider(info.isp ?? '') || dnsProvider(info.org ?? '');
  return {
    ip: canonicalIP(info.ip),
    countryCode: cc,
    place: joinPlace([loc, op]) || getMessages(locale).split.unknownPlace,
    asn: formatASN(info.asn),
    latencyMs,
  };
}

function terminalPlace(ep: CompareEndpoint, locale: Locale): string {
  const loc = formatCompareLocation(ep, locale);
  const parts = loc.split(getLocaleConfig(locale).locationSeparator);
  const city = parts[parts.length - 1] ?? '';
  return joinPlace([city, formatCompareOperator(ep, locale)]);
}

function medianLatency(leaves: SplitLeaf[]): number | undefined {
  const nums = leaves
    .map((l) => l.latencyMs)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);
  if (nums.length === 0) return undefined;
  return nums[Math.floor(nums.length / 2)];
}

function resolvedExitPlace(geo: SplitExitGeo, locale: Locale): { countryCode: string; place: string; asn: string } {
  const cc = normalizeGeoBucket({
    country: geo.country ?? '',
    region: geo.region ?? '',
    country_name: geo.country_name ?? '',
    city: geo.city ?? '',
  });
  const city = (geo.city ?? '').trim();
  const region = (geo.region ?? '').trim();
  const countryLabel = cc ? countryName(cc, locale) : (geo.country_name ?? '').trim();
  const loc = city || (cc === 'CN' ? region : '') || countryLabel;
  const op = dnsProvider(geo.isp ?? '') || dnsProvider(geo.org ?? '');
  return {
    countryCode: cc,
    place: joinPlace([loc, op]),
    asn: formatASN(geo.asn),
  };
}

export function selectSplitExitsToResolve(
  results: SplitResults,
  selfIp: string | null | undefined,
  alreadyHandled: ReadonlySet<string>,
  limit = 8,
): string[] {
  if (limit <= 0) return [];
  const selfKey = canonicalIP(selfIp);
  const stats = new Map<string, { hasCountry: boolean; hits: number; order: number }>();
  let order = 0;

  const recordCandidate = (rawIp: string | undefined, hasCountry: boolean) => {
    if (!rawIp) return;
    const key = canonicalIP(rawIp);
    if (!key || key === selfKey || alreadyHandled.has(key) || !isPublicGlobalIP(key)) return;
    const existing = stats.get(key);
    if (existing) {
      existing.hits += 1;
      if (hasCountry) existing.hasCountry = true;
    } else {
      stats.set(key, { hasCountry, hits: 1, order: order++ });
    }
  };

  for (const r of Object.values(results)) {
    if (!r?.ok) continue;
    recordCandidate(r.ip, Boolean(r.country));
    if (r.h3Bypass?.h3Ip) {
      recordCandidate(r.h3Bypass.h3Ip, Boolean(r.h3Bypass.h3Country));
    }
  }

  return [...stats.entries()]
    .sort((a, b) => {
      // Prioritize exits lacking a probe-provided country code (domestic plainip/headip) first
      if (a[1].hasCountry !== b[1].hasCountry) return a[1].hasCountry ? 1 : -1;
      // Then prioritize primary exits serving the most sites
      if (a[1].hits !== b[1].hits) return b[1].hits - a[1].hits;
      return a[1].order - b[1].order;
    })
    .slice(0, limit)
    .map(([ip]) => ip);
}

export function buildSplitView(opts: {
  results: SplitResults;
  selfExit: SelfExitInput | null;
  terminal: CompareEndpoint | null;
  resolvedExits?: Record<string, SplitExitGeo>;
  resolving?: boolean;
  locale: Locale;
}): SplitView {
  const { results, selfExit, terminal, resolvedExits, resolving = false, locale } = opts;
  const s = getMessages(locale).split;
  const siteLabel = (id: SplitTargetId) => s.sites[id];

  const groups = new Map<string, SplitGroup>();
  const terminalByGroup = new Map<string, CompareEndpoint>();
  const failed: SplitLeaf[] = [];
  const pending: SplitLeaf[] = [];
  const selfKey = canonicalIP(selfExit?.ip);

  const newGroup = (key: string, countryCode = ''): SplitGroup => ({
    key,
    ip: key,
    countryCode,
    place: '',
    asn: '',
    isSelf: Boolean(selfKey) && key === selfKey,
    isIPv6: isIPv6Address(key),
    isWarp: false,
    terminalJoined: false,
    leaves: [],
    bypassLeaves: [],
    rows: [],
  });

  if (selfExit && selfKey) {
    const g = newGroup(selfKey, selfExit.countryCode);
    g.place = selfExit.place;
    g.asn = selfExit.asn;
    g.leaves.push({ key: 'self', label: s.selfLeaf, kind: 'self', latencyMs: selfExit.latencyMs });
    groups.set(selfKey, g);
  }

  const domesticIps = new Set<string>();
  for (const target of SPLIT_TARGETS) {
    if (target.category !== 'domestic') continue;
    const dr = results[target.id];
    if (dr?.ok && dr.ip) {
      const k = canonicalIP(dr.ip);
      if (k) domesticIps.add(k);
    }
  }

  const ensureGroup = (key: string, countryCode = ''): SplitGroup => {
    let g = groups.get(key);
    if (!g) {
      g = newGroup(key, countryCode);
      groups.set(key, g);
    } else if (!g.countryCode && countryCode) {
      g.countryCode = countryCode;
    }
    return g;
  };

  const terminalKey = canonicalIP(terminal?.ip);

  const resolveCountry = (ipKey: string, rawCountry?: string): string => {
    const resolved = resolvedExits?.[ipKey];
    if (resolved) {
      const cc = normalizeGeoBucket({
        country: resolved.country ?? '',
        region: resolved.region ?? '',
        country_name: resolved.country_name ?? '',
        city: resolved.city ?? '',
      });
      if (cc) return cc;
    }
    if (ipKey === selfKey && selfExit?.countryCode) return selfExit.countryCode;
    if (terminal && ipKey === terminalKey && terminal.country) {
      const cc = terminal.country.trim().toUpperCase();
      if (/^[A-Z]{2}$/.test(cc) && cc !== 'XX') return cc;
    }
    const raw = (rawCountry ?? '').trim().toUpperCase();
    return /^[A-Z]{2}$/.test(raw) && raw !== 'XX' ? raw : '';
  };

  const resolveASN = (ipKey: string): string => {
    const resolved = resolvedExits?.[ipKey];
    if (resolved?.asn) return formatASN(resolved.asn);
    if (ipKey === selfKey && selfExit?.asn) return formatASN(selfExit.asn);
    if (terminal && ipKey === terminalKey && terminal.asn) return formatASN(terminal.asn);
    return '';
  };

  const isDeterministicH3Bypass = (
    tcpKey: string,
    h3Key: string,
    rawTcpCountry?: string,
    rawH3Country?: string,
  ): { confirmed: boolean; tcpCountry: string; h3Country: string } => {
    const tcpCountry = resolveCountry(tcpKey, rawTcpCountry);
    const h3Country = resolveCountry(h3Key, rawH3Country);
    if (tcpCountry && h3Country && tcpCountry !== h3Country) {
      return { confirmed: true, tcpCountry, h3Country };
    }
    if (domesticIps.has(h3Key) && !domesticIps.has(tcpKey)) {
      return { confirmed: true, tcpCountry, h3Country };
    }
    const tcpASN = resolveASN(tcpKey);
    const h3ASN = resolveASN(h3Key);
    if (tcpASN && h3ASN && tcpASN !== h3ASN) {
      return { confirmed: true, tcpCountry, h3Country };
    }
    return { confirmed: false, tcpCountry, h3Country };
  };

  let done = selfKey ? 1 : 0;
  const bypassTargetIds = new Set<SplitTargetId>();

  for (const target of SPLIT_TARGETS) {
    const leaf: SplitLeaf = {
      key: target.id,
      label: siteLabel(target.id),
      kind: 'site',
      targetId: target.id,
      category: target.category,
    };
    const r = results[target.id];
    if (!r) {
      pending.push(leaf);
      continue;
    }
    done += 1;
    if (!r.ok || !r.ip) {
      failed.push(leaf);
      continue;
    }
    leaf.latencyMs = r.latencyMs;
    const key = canonicalIP(r.ip);

    const g = ensureGroup(key, r.country ?? '');
    if (r.warp) g.isWarp = true;
    g.leaves.push(leaf);

    if (r.h3Bypass?.h3Ip) {
      const h3Key = canonicalIP(r.h3Bypass.h3Ip);
      if (h3Key && h3Key !== key) {
        const verdict = isDeterministicH3Bypass(key, h3Key, r.h3Bypass.tcpCountry || r.country, r.h3Bypass.h3Country);
        if (verdict.confirmed) {
          const h3Group = ensureGroup(h3Key, verdict.h3Country);
          h3Group.bypassLeaves.push({
            ...leaf,
            h3Bypass: {
              ...r.h3Bypass,
              h3Country: verdict.h3Country || r.h3Bypass.h3Country,
              tcpCountry: verdict.tcpCountry || r.h3Bypass.tcpCountry,
            },
          });
          bypassTargetIds.add(target.id);
        }
      }
    }
  }

  let terminalGroup: SplitGroup | null = null;
  if (terminal && terminalKey) {
    const terminalLeaf: SplitLeaf = { key: 'terminal', label: s.terminalLeaf, kind: 'terminal' };
    const joined = groups.get(terminalKey);
    if (joined) {
      joined.terminalJoined = true;
      joined.leaves.push(terminalLeaf);
      terminalByGroup.set(terminalKey, terminal);
    } else {
      terminalGroup = newGroup(terminalKey, terminal.country ?? '');
      terminalGroup.terminalJoined = true;
      terminalGroup.leaves.push(terminalLeaf);
      terminalByGroup.set(terminalKey, terminal);
    }
  }

  const fallbackPlace = (countryCode: string, pendingGeo: boolean): string => {
    if (countryCode) return countryName(countryCode, locale);
    return pendingGeo ? s.resolvingPlace : s.unknownPlace;
  };

  const enrich = (g: SplitGroup) => {
    if (g.key === selfKey && g.place) return;
    const ep = terminalByGroup.get(g.key);
    const resolved = resolvedExits?.[g.key];
    if (ep) {
      g.place = terminalPlace(ep, locale);
      g.asn = formatASN(ep.asn);
      if (ep.country && /^[A-Z]{2}$/i.test(ep.country)) g.countryCode = ep.country.toUpperCase();
    } else if (resolved) {
      const info = resolvedExitPlace(resolved, locale);
      if (info.countryCode) g.countryCode = info.countryCode;
      if (info.asn) g.asn = info.asn;
      g.place = info.place || fallbackPlace(g.countryCode, false);
    } else {
      g.place = fallbackPlace(g.countryCode, resolving);
    }
    if (!g.place) g.place = fallbackPlace('', resolving && !resolved);
  };

  const buildRows = (g: SplitGroup) => {
    const rows: SplitCategoryRow[] = [];
    const byCat = new Map<SplitCategory, SplitLeaf[]>();
    for (const leaf of g.leaves) {
      if (leaf.kind !== 'site' || !leaf.targetId) continue;
      const cat = TARGET_CAT_MAP.get(leaf.targetId);
      if (!cat) continue;
      const list = byCat.get(cat) ?? [];
      list.push(leaf);
      byCat.set(cat, list);
    }

    const siteLeaves = g.leaves.filter((l) => l.kind === 'self' || l.kind === 'terminal');
    for (const cat of CATEGORY_ORDER) {
      const hits = byCat.get(cat);
      if (!hits || hits.length === 0) continue;
      rows.push({ key: cat, label: s.cat[cat], leaves: hits });
    }
    if (siteLeaves.length > 0) {
      rows.push({ key: 'site', label: s.catSite, leaves: siteLeaves });
    }

    g.rows = rows;
    g.avgLatencyMs = medianLatency(g.leaves) ?? medianLatency(g.bypassLeaves);
  };

  const ordered = [...groups.values()];
  ordered.forEach((g) => {
    enrich(g);
    buildRows(g);
  });
  if (terminalGroup) {
    enrich(terminalGroup);
    buildRows(terminalGroup);
  }

  const hasDomesticOnly = (g: SplitGroup) => {
    if (g.isSelf) return false;
    const browserRows = g.rows.filter(
      (r) => !(r.key === 'site' && r.leaves.every((l) => l.kind === 'terminal')),
    );
    return browserRows.length > 0 && browserRows.every((r) => r.key === 'domestic');
  };
  const browserLeafCount = (g: SplitGroup) => g.leaves.filter((l) => l.kind !== 'terminal').length;

  ordered.sort((a, b) => {
    const aDom = hasDomesticOnly(a) ? 0 : 1;
    const bDom = hasDomesticOnly(b) ? 0 : 1;
    if (aDom !== bDom) return aDom - bDom;
    if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
    const diff = browserLeafCount(b) - browserLeafCount(a);
    if (diff !== 0) return diff;
    return a.key.localeCompare(b.key);
  });

  const total = SPLIT_TARGETS.length + (selfKey ? 1 : 0);
  const exitCount = ordered.length + (terminalGroup ? 1 : 0);

  return { groups: ordered, terminalGroup, failed, pending, done, total, exitCount, bypassCount: bypassTargetIds.size };
}

export function buildSplitSnapshot(view: SplitView, time = Date.now()): SplitSnapshot {
  const targets: Record<string, SplitTargetRecord> = {};
  for (const g of view.groups) {
    for (const leaf of g.leaves) {
      if (leaf.kind === 'terminal') continue;
      targets[leaf.key] = {
        ip: g.ip,
        country: g.countryCode,
        place: g.place,
        ok: true,
      };
    }
  }
  for (const leaf of view.failed) {
    targets[leaf.key] = { ip: '', country: '', place: '', ok: false };
  }
  return {
    time,
    exitCount: view.groups.length,
    targets,
  };
}

export function computeSplitDiff(
  prev: SplitSnapshot | null,
  curr: SplitSnapshot | null,
  locale: Locale,
): SplitDiff | null {
  if (!prev || !curr) return null;
  const s = getMessages(locale).split;
  const labelOf = (key: string) => {
    if (key === 'self') return s.selfLeaf;
    return s.sites[key as SplitTargetId] ?? key;
  };

  const keys = ['self', ...SPLIT_TARGETS.map((t) => t.id)];
  const changes: SplitDrift[] = [];
  let unchanged = 0;
  let total = 0;

  for (const key of keys) {
    const p = prev.targets[key];
    const c = curr.targets[key];
    if (!p || !c) continue;
    total += 1;
    if (p.ok && c.ok) {
      if (p.ip === c.ip) {
        unchanged += 1;
      } else {
        changes.push({
          key,
          label: labelOf(key),
          kind: 'switched',
          prevCountry: p.country,
          prevPlace: p.place,
          prevIp: p.ip,
          currCountry: c.country,
          currPlace: c.place,
          currIp: c.ip,
        });
      }
    } else if (p.ok && !c.ok) {
      changes.push({
        key,
        label: labelOf(key),
        kind: 'failed',
        prevCountry: p.country,
        prevPlace: p.place,
        prevIp: p.ip,
        currCountry: '',
        currPlace: '',
        currIp: '',
      });
    } else if (!p.ok && c.ok) {
      changes.push({
        key,
        label: labelOf(key),
        kind: 'recovered',
        prevCountry: '',
        prevPlace: '',
        prevIp: '',
        currCountry: c.country,
        currPlace: c.place,
        currIp: c.ip,
      });
    } else {
      unchanged += 1;
    }
  }

  return { changes, unchanged, total, comparedAt: prev.time };
}

function readStoredSnapshot(storageKey: string): SplitSnapshot | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SplitSnapshot>;
    if (!parsed || typeof parsed.time !== 'number' || !parsed.targets || typeof parsed.targets !== 'object') {
      return null;
    }
    return {
      time: parsed.time,
      exitCount: typeof parsed.exitCount === 'number' ? parsed.exitCount : 0,
      targets: parsed.targets as Record<string, SplitTargetRecord>,
    };
  } catch {
    return null;
  }
}

function writeStoredSnapshot(storageKey: string, snap: SplitSnapshot): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(storageKey, JSON.stringify(snap));
  } catch {
  }
}

export function loadSplitBaseline(): SplitSnapshot | null {
  return readStoredSnapshot(BASELINE_STORAGE_KEY);
}

export function saveSplitBaseline(snap: SplitSnapshot): void {
  writeStoredSnapshot(BASELINE_STORAGE_KEY, snap);
}

export function clearSplitBaseline(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(BASELINE_STORAGE_KEY);
  } catch {
  }
}

export function loadSplitLast(): SplitSnapshot | null {
  return readStoredSnapshot(LAST_STORAGE_KEY);
}

export function saveSplitLast(snap: SplitSnapshot): void {
  writeStoredSnapshot(LAST_STORAGE_KEY, snap);
}
