import { countryName, getMessages, type Locale } from '../i18n';
import { formatCompareLocation, formatCompareOperator } from './comparePresentation';
import { canonicalIP, isIPv6Address } from './ip';
import type { IdentityReadout } from './report';
import type { CompareEndpoint } from './types';

export type SplitCategory =
  | 'domestic'
  | 'ai'
  | 'community'
  | 'dev'
  | 'payment'
  | 'social'
  | 'crypto';

export type SplitTargetId =
  | 'bytedance'
  | 'netease'
  | 'ipip'
  | 'chatgpt'
  | 'claude'
  | 'grok'
  | 'perplexity'
  | 'linuxdo'
  | 'nodeseek'
  | 'v2ex'
  | 'producthunt'
  | 'npm'
  | 'aws'
  | 'notion'
  | 'paypal'
  | 'wise'
  | 'x'
  | 'discord'
  | 'okx'
  | 'coinbase'
  | 'polymarket';

export type SplitStatus = 'idle' | 'running' | 'done';

interface SplitTarget {
  id: SplitTargetId;
  category: SplitCategory;
  kind: 'cftrace' | 'ipip' | 'headip' | 'plainip';
  url: string;
  fallbackUrl?: string;
  headers?: string[];
}

export const SPLIT_TARGETS: readonly SplitTarget[] = [
  // 国内日常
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
  { id: 'ipip', category: 'domestic', kind: 'ipip', url: 'https://myip.ipip.net/json' },
  // AI 服务
  { id: 'chatgpt', category: 'ai', kind: 'cftrace', url: 'https://chatgpt.com/cdn-cgi/trace' },
  { id: 'claude', category: 'ai', kind: 'cftrace', url: 'https://claude.ai/cdn-cgi/trace' },
  { id: 'grok', category: 'ai', kind: 'cftrace', url: 'https://grok.com/cdn-cgi/trace' },
  { id: 'perplexity', category: 'ai', kind: 'cftrace', url: 'https://www.perplexity.ai/cdn-cgi/trace' },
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
  // 开发效率
  { id: 'npm', category: 'dev', kind: 'cftrace', url: 'https://registry.npmjs.org/cdn-cgi/trace' },
  { id: 'aws', category: 'dev', kind: 'plainip', url: 'https://checkip.amazonaws.com/' },
  {
    id: 'notion',
    category: 'dev',
    kind: 'cftrace',
    url: 'https://www.notion.so/cdn-cgi/trace',
    fallbackUrl: 'https://notion.so/cdn-cgi/trace',
  },
  // 支付风控
  { id: 'paypal', category: 'payment', kind: 'cftrace', url: 'https://www.paypal.com/cdn-cgi/trace' },
  { id: 'wise', category: 'payment', kind: 'cftrace', url: 'https://wise.com/cdn-cgi/trace' },
  // 社媒与加密
  { id: 'x', category: 'social', kind: 'cftrace', url: 'https://x.com/cdn-cgi/trace' },
  { id: 'discord', category: 'social', kind: 'cftrace', url: 'https://gateway.discord.gg/cdn-cgi/trace' },
  { id: 'okx', category: 'crypto', kind: 'cftrace', url: 'https://www.okx.com/cdn-cgi/trace' },
  { id: 'coinbase', category: 'crypto', kind: 'cftrace', url: 'https://coinbase.com/cdn-cgi/trace' },
  { id: 'polymarket', category: 'crypto', kind: 'cftrace', url: 'https://polymarket.com/cdn-cgi/trace' },
];

const CATEGORY_ORDER: SplitCategory[] = [
  'domestic',
  'ai',
  'community',
  'dev',
  'payment',
  'social',
  'crypto',
];
const PROBE_TIMEOUT_MS = 6000;
const PROBE_CONCURRENCY = 6;

export interface SplitPlace {
  country: string;
  region: string;
  city: string;
  isp: string;
}

export interface SplitProbeResult {
  id: SplitTargetId;
  ok: boolean;
  ip?: string;
  country?: string;
  place?: SplitPlace;
}

export type SplitResults = Partial<Record<SplitTargetId, SplitProbeResult>>;

export interface SplitLeaf {
  key: string;
  label: string;
  kind: 'site' | 'self' | 'terminal';
  targetId?: SplitTargetId;
}

export interface SplitGroup {
  key: string;
  ip: string;
  countryCode: string;
  place: string;
  asn: string;
  isSelf: boolean;
  isIPv6: boolean;
  terminalJoined: boolean;
  leaves: SplitLeaf[];
}

export interface SplitView {
  groups: SplitGroup[];
  terminalGroup: SplitGroup | null;
  failed: SplitLeaf[];
  pending: SplitLeaf[];
  done: number;
  total: number;
  summary: string;
}

export function countryFlag(code?: string): string {
  if (!code || code.length !== 2) return '';
  const cc = code.toUpperCase();
  if (!/^[A-Z]{2}$/.test(cc)) return '';
  return String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

function timeoutSignal(ms: number): AbortSignal | undefined {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  if (typeof AbortController === 'undefined') return undefined;
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

function ipipCountryCode(loc: string[]): string {
  if (loc[0] !== '中国') return '';
  if (loc[1] === '香港') return 'HK';
  if (loc[1] === '澳门') return 'MO';
  if (loc[1] === '台湾') return 'TW';
  return 'CN';
}

function parseCfTrace(text: string): { ip: string; country: string } | null {
  const entries: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const idx = line.indexOf('=');
    if (idx > 0) entries[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  const ip = canonicalIP(entries.ip);
  if (!ip) return null;
  const loc = (entries.loc ?? '').toUpperCase();
  return { ip, country: /^[A-Z]{2}$/.test(loc) && loc !== 'XX' ? loc : '' };
}

async function fetchCfTraceUrl(url: string): Promise<{ ip: string; country: string } | null> {
  const resp = await fetch(url, {
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: timeoutSignal(PROBE_TIMEOUT_MS),
  });
  if (!resp.ok) return null;
  return parseCfTrace(await resp.text());
}

async function probeTarget(target: SplitTarget): Promise<SplitProbeResult> {
  const failed: SplitProbeResult = { id: target.id, ok: false };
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
        const ip = canonicalIP(raw.split(',')[0]);
        if (ip) return { id: target.id, ok: true, ip };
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
      const ip = canonicalIP((await resp.text()).trim().split(/\s+/)[0]);
      if (!ip) return failed;
      return { id: target.id, ok: true, ip };
    }

    if (target.kind === 'ipip') {
      const resp = await fetch(target.url, {
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: timeoutSignal(PROBE_TIMEOUT_MS),
      });
      if (!resp.ok) return failed;
      const body = (await resp.json()) as { data?: { ip?: string; location?: string[] } };
      const ip = canonicalIP(body?.data?.ip);
      if (!ip) return failed;
      const loc = Array.isArray(body.data?.location) ? body.data.location.map((v) => String(v ?? '').trim()) : [];
      return {
        id: target.id,
        ok: true,
        ip,
        country: ipipCountryCode(loc),
        place: { country: loc[0] ?? '', region: loc[1] ?? '', city: loc[2] ?? '', isp: loc[4] ?? '' },
      };
    }

    let trace = await fetchCfTraceUrl(target.url).catch(() => null);
    if (!trace && target.fallbackUrl) {
      trace = await fetchCfTraceUrl(target.fallbackUrl).catch(() => null);
    }
    if (!trace) return failed;
    return { id: target.id, ok: true, ip: trace.ip, country: trace.country };
  } catch {
    return failed;
  }
}

export async function runSplitProbes(onResult: (result: SplitProbeResult) => void): Promise<void> {
  let cursor = 0;
  const worker = async () => {
    while (cursor < SPLIT_TARGETS.length) {
      const target = SPLIT_TARGETS[cursor++];
      onResult(await probeTarget(target));
    }
  };
  const count = Math.min(PROBE_CONCURRENCY, SPLIT_TARGETS.length);
  await Promise.all(Array.from({ length: count }, () => worker()));
}

const ISP_ZH: Record<string, string> = { 移动: '中国移动', 电信: '中国电信', 联通: '中国联通', 广电: '中国广电' };
const ISP_EN: Record<string, string> = { 移动: 'China Mobile', 电信: 'China Telecom', 联通: 'China Unicom', 广电: 'China Broadnet' };

function joinPlace(parts: string[]): string {
  return parts.map((p) => p.trim()).filter(Boolean).join(' · ');
}

function selfPlace(identity: IdentityReadout, locale: Locale): string {
  const unknown = getMessages(locale).common.unknownLocation;
  const geo = identity.geo && identity.geo !== '—' && identity.geo !== unknown ? identity.geo.split(' · ')[0] : '';
  const org = identity.org && identity.org !== '—' ? identity.org : '';
  return joinPlace([geo, org]);
}

function terminalPlace(ep: CompareEndpoint, locale: Locale): string {
  const loc = formatCompareLocation(ep, locale);
  const parts = loc.split(locale === 'en' ? ', ' : ' · ');
  const city = parts[parts.length - 1] ?? '';
  return joinPlace([city, formatCompareOperator(ep, locale)]);
}

function ipipPlace(place: SplitPlace, countryCode: string, locale: Locale): string {
  if (locale === 'en') {
    return joinPlace([countryCode ? countryName(countryCode, 'en') : '', ISP_EN[place.isp] ?? '']);
  }
  return joinPlace([place.city || place.region || place.country, ISP_ZH[place.isp] ?? place.isp]);
}

function spaceCjkAscii(text: string): string {
  return text
    .replace(/([A-Za-z0-9])([\u4e00-\u9fff])/g, '$1 $2')
    .replace(/([\u4e00-\u9fff])([A-Za-z0-9])/g, '$1 $2');
}

function joinSubjects(list: string[], and: string, listSep: string): string {
  const raw = list.length <= 1 ? (list[0] ?? '') : `${list.slice(0, -1).join(listSep)}${and}${list[list.length - 1]}`;
  return spaceCjkAscii(raw);
}

export function buildSplitView(opts: {
  results: SplitResults;
  identity: IdentityReadout;
  terminal: CompareEndpoint | null;
  locale: Locale;
  finished: boolean;
}): SplitView {
  const { results, identity, terminal, locale, finished } = opts;
  const s = getMessages(locale).home.identity.split;
  const siteLabel = (id: SplitTargetId) => s.sites[id];

  const groups = new Map<string, SplitGroup>();
  const ipipByGroup = new Map<string, SplitPlace>();
  const terminalByGroup = new Map<string, CompareEndpoint>();
  const failed: SplitLeaf[] = [];
  const pending: SplitLeaf[] = [];
  const selfKey = canonicalIP(identity.ip);
  const selfSecondaryKey =
    identity.secondaryIp && !identity.secondaryLeaked ? canonicalIP(identity.secondaryIp) : '';
  const selfIsIPv6 = isIPv6Address(selfKey);

  const newGroup = (key: string, countryCode = ''): SplitGroup => ({
    key,
    ip: key,
    countryCode,
    place: '',
    asn: '',
    isSelf: key === selfKey || (Boolean(selfSecondaryKey) && key === selfSecondaryKey),
    isIPv6: isIPv6Address(key),
    terminalJoined: false,
    leaves: [],
  });

  if (selfKey) {
    const g = newGroup(selfKey, identity.countryCode);
    g.place = selfPlace(identity, locale);
    g.asn = identity.asn && identity.asn !== '—' ? identity.asn : '';
    g.leaves.push({ key: 'self', label: s.selfLeaf, kind: 'self' });
    groups.set(selfKey, g);
  }

  let done = selfKey ? 1 : 0;
  for (const target of SPLIT_TARGETS) {
    const leaf: SplitLeaf = { key: target.id, label: siteLabel(target.id), kind: 'site', targetId: target.id };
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
    const key = canonicalIP(r.ip);
    let g = groups.get(key);
    if (!g) {
      g = newGroup(key, r.country ?? '');
      groups.set(key, g);
    } else if (!g.countryCode && r.country) {
      g.countryCode = r.country;
    }
    if (r.place) ipipByGroup.set(key, r.place);
    g.leaves.push(leaf);
  }

  let terminalGroup: SplitGroup | null = null;
  const terminalKey = canonicalIP(terminal?.ip);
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

  const enrich = (g: SplitGroup) => {
    if (g.key === selfKey) return;
    const ep = terminalByGroup.get(g.key);
    const ipip = ipipByGroup.get(g.key);
    if (ep) {
      g.place = terminalPlace(ep, locale);
      g.asn = ep.asn ?? '';
      if (ep.country && /^[A-Z]{2}$/i.test(ep.country)) g.countryCode = ep.country.toUpperCase();
    } else if (ipip) {
      g.place = ipipPlace(ipip, g.countryCode, locale);
    } else if (selfSecondaryKey && g.key === selfSecondaryKey) {
      g.countryCode ||= identity.countryCode;
      g.place = selfPlace(identity, locale);
      g.asn = identity.asn && identity.asn !== '—' ? identity.asn : '';
    } else {
      g.place = g.countryCode ? countryName(g.countryCode, locale) : s.unknownPlace;
    }
    if (!g.place) g.place = s.unknownPlace;
    if (g.isIPv6 && !selfIsIPv6) g.place = `${g.place} · IPv6`;
  };

  const ordered = [...groups.values()];
  ordered.forEach(enrich);
  if (terminalGroup) enrich(terminalGroup);

  const total = SPLIT_TARGETS.length + (selfKey ? 1 : 0);
  let summary = '';
  if (finished) {
    const resolvedByCat: Record<SplitCategory, SplitTargetId[]> = {
      domestic: [],
      ai: [],
      community: [],
      dev: [],
      payment: [],
      social: [],
      crypto: [],
    };
    for (const target of SPLIT_TARGETS) {
      if (results[target.id]?.ok) resolvedByCat[target.category].push(target.id);
    }
    const resolvedCount = CATEGORY_ORDER.reduce((n, c) => n + resolvedByCat[c].length, 0);
    const nodeText = (g: SplitGroup) => `${countryFlag(g.countryCode)} ${g.place}`.trim();
    const parts: { group: SplitGroup; subjects: string[] }[] = [];
    for (const g of [...ordered, ...(terminalGroup ? [terminalGroup] : [])]) {
      const subjects: string[] = [];
      const inGroup = new Set(g.leaves.map((l) => l.targetId).filter(Boolean) as SplitTargetId[]);
      for (const cat of CATEGORY_ORDER) {
        const ids = resolvedByCat[cat];
        if (ids.length === 0) continue;
        const hits = ids.filter((id) => inGroup.has(id));
        if (hits.length === 0) continue;
        if (hits.length === ids.length) subjects.push(s.cat[cat]);
        else subjects.push(...hits.map(siteLabel));
      }
      if (g.terminalJoined) subjects.push(s.terminal);
      if (subjects.length) parts.push({ group: g, subjects });
    }

    if (resolvedCount === 0) {
      summary = s.allFailed;
    } else if (parts.length === 1 && failed.length === 0) {
      summary = s.allVia(nodeText(parts[0].group), parts[0].group.terminalJoined);
    } else {
      parts.sort((a, b) => Number(a.group.isSelf) - Number(b.group.isSelf));
      summary = parts
        .map((p) => spaceCjkAscii(s.partVia(joinSubjects(p.subjects, s.and, s.listSep), nodeText(p.group))))
        .join(s.partSep);
      if (failed.length) summary += s.failedTail(failed.map((l) => l.label).join(s.listSep));
    }
  }

  return { groups: ordered, terminalGroup, failed, pending, done, total, summary };
}
