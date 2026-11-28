import type { IdentityReadout, ReportModel, SignalState } from './report';
import type { RiskLevel, ScanScenario } from './types';

export interface ScanSnapshot {
  id: string;
  ts: number;
  scenario: ScanScenario;
  score: number;
  riskLevel: RiskLevel;
  verdictState: SignalState;
  ip: string;
  geo: string;
  countryCode: string;
  asn: string;
  org: string;
  ipType: IdentityReadout['ipType'];
  fraudScore: number;
  blacklistCount: number;
  humanRatio?: number;
  findingIds: string[];
  findingCount: number;
  leaks: {
    dns: SignalState;
    webrtc: SignalState;
    ipv6: SignalState;
  };
  estMTU?: number;
  rttMinMS?: number;
  rttDeltaMS?: number;
}

export interface ScanDiff {
  prev: ScanSnapshot;
  ipChanged: boolean;
  scoreDelta: number;
  resolvedFindings: string[];
  newFindings: string[];
  hasMeaningfulChange: boolean;
}

export type HistorySortKey = 'best' | 'latest';

const HISTORY_KEY = 'detectradar:history:v1';
const MAX_SNAPSHOTS = 12;

export function buildSnapshot(report: ReportModel): ScanSnapshot | null {
  if (!report.identity.present || !report.identity.ip) return null;
  const leakState = (key: string): SignalState =>
    report.leaks.find((r) => r.key === key)?.state ?? 'unknown';

  return {
    id: report.meta.scanId,
    ts: Date.now(),
    scenario: report.scenario,
    score: report.score,
    riskLevel: report.riskLevel,
    verdictState: report.verdict.state,
    ip: report.identity.ip,
    geo: report.identity.geo,
    countryCode: report.identity.countryCode,
    asn: report.identity.asn,
    org: report.identity.org,
    ipType: report.identity.ipType,
    fraudScore: report.identity.fraudScore,
    blacklistCount: report.identity.blacklist.length,
    humanRatio: report.identity.humanRatio,
    findingIds: report.findings.filter((f) => f.severity !== 'info').map((f) => f.id),
    findingCount: report.findings.filter((f) => f.severity !== 'info').length,
    leaks: {
      dns: leakState('dns'),
      webrtc: leakState('webrtc'),
      ipv6: leakState('ipv6'),
    },
    estMTU: report.rtt?.estMTU,
    rttMinMS: report.rtt?.clientMinMS,
    rttDeltaMS: report.rtt?.deltaMS,
  };
}

function isValidSnapshot(item: unknown): item is ScanSnapshot {
  if (!item || typeof item !== 'object') return false;
  const s = item as Record<string, unknown>;
  return (
    typeof s.id === 'string' &&
    typeof s.ts === 'number' &&
    typeof s.ip === 'string' &&
    s.ip.length > 0 &&
    typeof s.score === 'number' &&
    Array.isArray(s.findingIds)
  );
}

export function loadScanHistory(): ScanSnapshot[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidSnapshot).slice(0, MAX_SNAPSHOTS);
  } catch {
    return [];
  }
}

export function saveScanHistory(list: ScanSnapshot[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, MAX_SNAPSHOTS)));
  } catch {
  }
}

export function upsertScanSnapshot(list: ScanSnapshot[], next: ScanSnapshot): ScanSnapshot[] {
  const existingIdx = list.findIndex((item) => item.id === next.id);
  let updated: ScanSnapshot[];
  if (existingIdx >= 0) {
    const prevTs = list[existingIdx].ts;
    updated = [...list];
    updated[existingIdx] = { ...next, ts: prevTs };
  } else {
    updated = [next, ...list].slice(0, MAX_SNAPSHOTS);
  }
  saveScanHistory(updated);
  return updated;
}

export function removeScanSnapshot(list: ScanSnapshot[], id: string): ScanSnapshot[] {
  const updated = list.filter((item) => item.id !== id);
  saveScanHistory(updated);
  return updated;
}

export function clearScanHistory(): ScanSnapshot[] {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(HISTORY_KEY);
    } catch {
    }
  }
  return [];
}

export function computeScanDiff(current: ScanSnapshot | null, list: ScanSnapshot[]): ScanDiff | null {
  if (!current) return null;
  const prev = list.find((item) => item.id !== current.id);
  if (!prev) return null;

  const curSet = new Set(current.findingIds);
  const prevSet = new Set(prev.findingIds);
  const resolvedFindings = prev.findingIds.filter((id) => !curSet.has(id));
  const newFindings = current.findingIds.filter((id) => !prevSet.has(id));
  const ipChanged = current.ip !== prev.ip;
  const scoreDelta = current.score - prev.score;

  return {
    prev,
    ipChanged,
    scoreDelta,
    resolvedFindings,
    newFindings,
    hasMeaningfulChange:
      ipChanged || resolvedFindings.length > 0 || newFindings.length > 0 || scoreDelta !== 0,
  };
}

function stateRank(state: SignalState): number {
  switch (state) {
    case 'coherent':
      return 0;
    case 'unknown':
      return 1;
    case 'contradiction':
      return 2;
    case 'leak':
      return 3;
  }
}

function leakCount(s: ScanSnapshot): number {
  return (
    (s.leaks.dns === 'leak' ? 1 : 0) +
    (s.leaks.webrtc === 'leak' ? 1 : 0) +
    (s.leaks.ipv6 === 'leak' ? 1 : 0)
  );
}

function ipTypeRank(t: ScanSnapshot['ipType']): number {
  if (t === 'residential' || t === 'mobile') return 0;
  if (t === 'unknown') return 1;
  return 2;
}

export function sortSnapshots(
  list: ScanSnapshot[],
  sortBy: HistorySortKey,
): ScanSnapshot[] {
  const seen = new Set<string>();
  const items: ScanSnapshot[] = [];
  for (const s of list) {
    if (seen.has(s.ip)) continue;
    seen.add(s.ip);
    items.push(s);
  }

  if (sortBy === 'latest') {
    return items.sort((a, b) => b.ts - a.ts);
  }
  return items.sort((a, b) => {
    const lc = leakCount(a) - leakCount(b);
    if (lc !== 0) return lc;
    const sr = stateRank(a.verdictState) - stateRank(b.verdictState);
    if (sr !== 0) return sr;
    if (a.blacklistCount !== b.blacklistCount) return a.blacklistCount - b.blacklistCount;
    if (b.score !== a.score) return b.score - a.score;
    if (a.fraudScore !== b.fraudScore) return a.fraudScore - b.fraudScore;
    const tr = ipTypeRank(a.ipType) - ipTypeRank(b.ipType);
    if (tr !== 0) return tr;
    const ra = a.rttMinMS ?? Number.POSITIVE_INFINITY;
    const rb = b.rttMinMS ?? Number.POSITIVE_INFINITY;
    return ra - rb;
  });
}
