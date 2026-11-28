import { countryName, getMessages, type Locale } from '../i18n';
import { formatCompareLocation, formatCompareOperator } from './comparePresentation';
import { canonicalIP, isIPv6Address } from './ip';
import type { IdentityReadout } from './report';
import type { CompareEndpoint } from './types';

export type SplitCategory = 'domestic' | 'ai' | 'global';
export type SplitTargetId = 'chatgpt' | 'claude' | 'perplexity' | 'x' | 'cloudflare' | 'ipip' | 'cfcn';
export type SplitStatus = 'idle' | 'running' | 'done';

interface SplitTarget {
  id: SplitTargetId;
  category: SplitCategory;
  kind: 'cftrace' | 'ipip';
  url: string;
}

export const SPLIT_TARGETS: readonly SplitTarget[] = [
  { id: 'chatgpt', category: 'ai', kind: 'cftrace', url: 'https://chatgpt.com/cdn-cgi/trace' },
  { id: 'claude', category: 'ai', kind: 'cftrace', url: 'https://claude.ai/cdn-cgi/trace' },
  { id: 'perplexity', category: 'ai', kind: 'cftrace', url: 'https://www.perplexity.ai/cdn-cgi/trace' },
  { id: 'x', category: 'global', kind: 'cftrace', url: 'https://x.com/cdn-cgi/trace' },
  { id: 'cloudflare', category: 'global', kind: 'cftrace', url: 'https://1.1.1.1/cdn-cgi/trace' },
  { id: 'ipip', category: 'domestic', kind: 'ipip', url: 'https://myip.ipip.net/json' },
  { id: 'cfcn', category: 'domestic', kind: 'cftrace', url: 'https://www.cloudflare-cn.com/cdn-cgi/trace' },
];

const CATEGORY_ORDER: SplitCategory[] = ['domestic', 'ai', 'global'];
const PROBE_TIMEOUT_MS = 6000;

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

async function probeTarget(target: SplitTarget): Promise<SplitProbeResult> {
  const failed: SplitProbeResult = { id: target.id, ok: false };
  try {
    const resp = await fetch(target.url, {
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: timeoutSignal(PROBE_TIMEOUT_MS),
    });
    if (!resp.ok) return failed;
    if (target.kind === 'ipip') {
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
    const text = await resp.text();
    const entries: Record<string, string> = {};
    for (const line of text.split('\n')) {
      const idx = line.indexOf('=');
      if (idx > 0) entries[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }
    const ip = canonicalIP(entries.ip);
    if (!ip) return failed;
    const loc = (entries.loc ?? '').toUpperCase();
    return { id: target.id, ok: true, ip, country: /^[A-Z]{2}$/.test(loc) && loc !== 'XX' ? loc : '' };
  } catch {
    return failed;
  }
}

export async function runSplitProbes(onResult: (result: SplitProbeResult) => void): Promise<void> {
  await Promise.all(
    SPLIT_TARGETS.map(async (target) => {
      onResult(await probeTarget(target));
    }),
  );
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

function joinSubjects(list: string[], and: string, listSep: string): string {
  const raw = list.length <= 1 ? (list[0] ?? '') : `${list.slice(0, -1).join(listSep)}${and}${list[list.length - 1]}`;
  return raw
    .replace(/([A-Za-z0-9])([\u4e00-\u9fff])/g, '$1 $2')
    .replace(/([\u4e00-\u9fff])([A-Za-z0-9])/g, '$1 $2');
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
  const selfIsIPv6 = isIPv6Address(selfKey);

  const newGroup = (key: string, countryCode = ''): SplitGroup => ({
    key,
    ip: key,
    countryCode,
    place: '',
    asn: '',
    isSelf: key === selfKey,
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
    if (g.isSelf) return;
    const ep = terminalByGroup.get(g.key);
    const ipip = ipipByGroup.get(g.key);
    if (ep) {
      g.place = terminalPlace(ep, locale);
      g.asn = ep.asn ?? '';
      if (ep.country && /^[A-Z]{2}$/i.test(ep.country)) g.countryCode = ep.country.toUpperCase();
    } else if (ipip) {
      g.place = ipipPlace(ipip, g.countryCode, locale);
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
    const resolvedByCat: Record<SplitCategory, SplitTargetId[]> = { domestic: [], ai: [], global: [] };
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
        .map((p) => s.partVia(joinSubjects(p.subjects, s.and, s.listSep), nodeText(p.group)))
        .join(s.partSep);
      if (failed.length) summary += s.failedTail(failed.map((l) => l.label).join(s.listSep));
    }
  }

  return { groups: ordered, terminalGroup, failed, pending, done, total, summary };
}
