import { countryName, getLocaleConfig, getMessages, type Locale } from '../i18n';
import { formatCompareLocation, formatCompareOperator } from './comparePresentation';
import { pickOwn } from './recordLookup';
import { countryFlag } from './countryFlag';
import { dnsProvider, normalizeGeoBucket } from './dnsPresentation';
import { canonicalIP, isIPv6Address, isPublicGlobalIP } from './ip';
import {
  SPLIT_TARGETS,
  TARGET_CAT_MAP,
  CATEGORY_ORDER,
  type SplitCategory,
  type SplitH3BypassInfo,
  type SplitProbeResult,
  type SplitTargetId,
} from './splitRouteTargets';
import type { CompareEndpoint, IPIntel, SplitExitGeo } from './types';

export { countryFlag };
export { CATEGORY_ORDER, runSplitProbes, type SplitCategory } from './splitRouteTargets';
export {
  buildSplitSnapshot,
  computeSplitDiff,
  loadSplitLast,
  saveSplitLast,
  type SplitDrift,
  type SplitSnapshot,
} from './splitRouteHistory';

type SplitRowKey = 'site' | SplitCategory;
export type SplitStatus = 'idle' | 'running' | 'done';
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

function joinPlace(parts: string[]): string {
  return parts.map((p) => p.trim()).filter(Boolean).join(' · ');
}

function formatASN(raw?: string): string {
  const s = (raw || '').trim().toUpperCase();
  if (!s) return '';
  const num = s.startsWith('AS') ? s.slice(2) : s;
  return /^\d+$/.test(num) ? `AS${num}` : s;
}

function toGeoBucket(geo: SplitExitGeo): string {
  return normalizeGeoBucket({
    country: geo.country || '',
    region: geo.region || '',
    country_name: geo.country_name || '',
    city: geo.city || '',
  });
}

export function selfExitFromIntel(info: IPIntel, locale: Locale, latencyMs?: number): SelfExitInput {
  const cc = normalizeGeoBucket(info);
  const city = (info.city || '').trim();
  const countryLabel = cc ? countryName(cc, locale) : '';
  const loc = city && city !== countryLabel ? city : countryLabel;
  const op = dnsProvider(info.isp || '') || dnsProvider(info.org || '');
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
  return joinPlace([parts[parts.length - 1] || '', formatCompareOperator(ep, locale)]);
}

function medianLatency(leaves: SplitLeaf[]): number | undefined {
  const nums = leaves
    .map((l) => l.latencyMs)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0)
    .sort((a, b) => a - b);
  return nums.length > 0 ? nums[Math.floor(nums.length / 2)] : undefined;
}

function resolvedExitPlace(geo: SplitExitGeo, locale: Locale): { countryCode: string; place: string; asn: string } {
  const cc = toGeoBucket(geo);
  const city = (geo.city || '').trim();
  const region = (geo.region || '').trim();
  const countryLabel = cc ? countryName(cc, locale) : (geo.country_name || '').trim();
  const loc = city || (cc === 'CN' ? region : '') || countryLabel;
  const op = dnsProvider(geo.isp || '') || dnsProvider(geo.org || '');
  return { countryCode: cc, place: joinPlace([loc, op]), asn: formatASN(geo.asn) };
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
    if (!r || !r.ok) continue;
    recordCandidate(r.ip, Boolean(r.country));
    if (r.h3Bypass && r.h3Bypass.h3Ip) recordCandidate(r.h3Bypass.h3Ip, Boolean(r.h3Bypass.h3Country));
  }

  return [...stats.entries()]
    .sort((a, b) => {
      if (a[1].hasCountry !== b[1].hasCountry) return a[1].hasCountry ? 1 : -1;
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
  const groups = new Map<string, SplitGroup>();
  const terminalByGroup = new Map<string, CompareEndpoint>();
  const failed: SplitLeaf[] = [];
  const pending: SplitLeaf[] = [];
  const selfKey = canonicalIP(selfExit ? selfExit.ip : '');
  const terminalKey = canonicalIP(terminal ? terminal.ip : '');
  const lookupGeo = (ipKey: string): SplitExitGeo | undefined =>
    resolvedExits ? pickOwn<SplitExitGeo | undefined>(resolvedExits, ipKey, undefined) : undefined;

  const newGroup = (key: string, countryCode = ''): SplitGroup => ({
    key, ip: key, countryCode, place: '', asn: '',
    isSelf: Boolean(selfKey) && key === selfKey,
    isIPv6: isIPv6Address(key), isWarp: false, terminalJoined: false,
    leaves: [], bypassLeaves: [], rows: [],
  });

  const domesticIps = new Set<string>();
  for (const target of SPLIT_TARGETS) {
    if (target.category !== 'domestic') continue;
    const dr = results[target.id];
    if (dr && dr.ok && dr.ip) {
      const k = canonicalIP(dr.ip);
      if (k) domesticIps.add(k);
    }
  }

  const ensureGroup = (key: string, countryCode = ''): SplitGroup => {
    let g = groups.get(key);
    if (!g) { g = newGroup(key, countryCode); groups.set(key, g); }
    else if (!g.countryCode && countryCode) g.countryCode = countryCode;
    return g;
  };

  const resolveCountry = (ipKey: string, rawCountry?: string): string => {
    const resolved = lookupGeo(ipKey);
    if (resolved) {
      const cc = toGeoBucket(resolved);
      if (cc) return cc;
    }
    if (ipKey === selfKey && selfExit && selfExit.countryCode) return selfExit.countryCode;
    if (terminal && ipKey === terminalKey && terminal.country) {
      const cc = terminal.country.trim().toUpperCase();
      if (/^[A-Z]{2}$/.test(cc) && cc !== 'XX') return cc;
    }
    const raw = (rawCountry || '').trim().toUpperCase();
    return /^[A-Z]{2}$/.test(raw) && raw !== 'XX' ? raw : '';
  };

  const resolveASN = (ipKey: string): string => {
    const resolved = lookupGeo(ipKey);
    if (resolved && resolved.asn) return formatASN(resolved.asn);
    if (ipKey === selfKey && selfExit && selfExit.asn) return formatASN(selfExit.asn);
    if (terminal && ipKey === terminalKey && terminal.asn) return formatASN(terminal.asn);
    return '';
  };

  const isDeterministicH3Bypass = (tcpKey: string, h3Key: string, rawTcp?: string, rawH3?: string) => {
    const tcpCountry = resolveCountry(tcpKey, rawTcp);
    const h3Country = resolveCountry(h3Key, rawH3);
    const confirmed =
      Boolean(tcpCountry && h3Country && tcpCountry !== h3Country) ||
      (domesticIps.has(h3Key) && !domesticIps.has(tcpKey)) ||
      (() => {
        const ta = resolveASN(tcpKey);
        const ha = resolveASN(h3Key);
        return Boolean(ta && ha && ta !== ha);
      })();
    return { confirmed, tcpCountry, h3Country };
  };

  let done = 0;
  const bypassTargetIds = new Set<SplitTargetId>();

  for (const target of SPLIT_TARGETS) {
    const leaf: SplitLeaf = { key: target.id, label: s.sites[target.id], kind: 'site', targetId: target.id, category: target.category };
    const r = results[target.id];
    if (!r) { pending.push(leaf); continue; }
    done += 1;
    if (!r.ok || !r.ip) { failed.push(leaf); continue; }
    leaf.latencyMs = r.latencyMs;
    const key = canonicalIP(r.ip);
    const g = ensureGroup(key, r.country || '');
    if (r.warp) g.isWarp = true;
    g.leaves.push(leaf);

    const bypass = r.h3Bypass;
    if (bypass && bypass.h3Ip) {
      const h3Key = canonicalIP(bypass.h3Ip);
      if (h3Key && h3Key !== key) {
        const verdict = isDeterministicH3Bypass(key, h3Key, bypass.tcpCountry || r.country, bypass.h3Country);
        if (verdict.confirmed) {
          const h3Group = ensureGroup(h3Key, verdict.h3Country);
          h3Group.bypassLeaves.push({
            ...leaf,
            h3Bypass: { ...bypass, h3Country: verdict.h3Country || bypass.h3Country, tcpCountry: verdict.tcpCountry || bypass.tcpCountry },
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
      terminalGroup = newGroup(terminalKey, terminal.country || '');
      terminalGroup.terminalJoined = true;
      terminalGroup.leaves.push(terminalLeaf);
      terminalByGroup.set(terminalKey, terminal);
    }
  }

  const fallbackPlace = (cc: string, pendingGeo: boolean): string => (cc ? countryName(cc, locale) : pendingGeo ? s.resolvingPlace : s.unknownPlace);

  const enrich = (g: SplitGroup) => {
    if (g.key === selfKey && selfExit && selfExit.place) {
      if (selfExit.countryCode) g.countryCode = selfExit.countryCode;
      g.place = selfExit.place;
      if (selfExit.asn) g.asn = formatASN(selfExit.asn);
      return;
    }
    const ep = terminalByGroup.get(g.key);
    const resolved = lookupGeo(g.key);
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
      const list = byCat.get(cat) || [];
      list.push(leaf);
      byCat.set(cat, list);
    }
    const siteLeaves = g.leaves.filter((l) => l.kind === 'self' || l.kind === 'terminal');
    for (const cat of CATEGORY_ORDER) {
      const hits = byCat.get(cat);
      if (hits && hits.length > 0) rows.push({ key: cat, label: s.cat[cat], leaves: hits });
    }
    if (siteLeaves.length > 0) rows.push({ key: 'site', label: s.catSite, leaves: siteLeaves });
    g.rows = rows;
    g.avgLatencyMs = medianLatency(g.leaves) || medianLatency(g.bypassLeaves);
  };

  const ordered = [...groups.values()];
  ordered.forEach((g) => { enrich(g); buildRows(g); });
  if (terminalGroup) { enrich(terminalGroup); buildRows(terminalGroup); }

  const hasDomesticOnly = (g: SplitGroup) => {
    if (g.bypassLeaves.length > 0) return false;
    const browserRows = g.rows.filter((r) => !(r.key === 'site' && r.leaves.every((l) => l.kind === 'terminal')));
    return browserRows.length > 0 && browserRows.every((r) => r.key === 'domestic');
  };
  const browserLeafCount = (g: SplitGroup) => g.leaves.filter((l) => l.kind !== 'terminal').length;

  ordered.sort((a, b) => {
    const domDiff = (hasDomesticOnly(a) ? 0 : 1) - (hasDomesticOnly(b) ? 0 : 1);
    if (domDiff !== 0) return domDiff;
    if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
    const diff = browserLeafCount(b) - browserLeafCount(a);
    return diff !== 0 ? diff : a.key.localeCompare(b.key);
  });

  return {
    groups: ordered,
    terminalGroup,
    failed,
    pending,
    done,
    total: SPLIT_TARGETS.length,
    exitCount: ordered.length + (terminalGroup ? 1 : 0),
    bypassCount: bypassTargetIds.size,
  };
}
