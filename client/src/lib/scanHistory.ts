import type { IdentityReadout, ReportModel, SignalState } from './report';
import type { RiskLevel, ScanScenario } from './types';

export interface ScanSnapshot {
  id: string;
  ts: number;
  label?: string;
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
    ipv6Carrier?: string;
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
const BASELINE_KEY = 'detectradar:history:baseline:v1';
export const MAX_SNAPSHOTS = 12;
const MAX_LABEL_LEN = 24;

const VALID_SIGNAL_STATES = new Set<string>(['coherent', 'contradiction', 'leak', 'unknown']);

export function sanitizeSnapshotLabel(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL_LEN);
}

export function loadBaselineId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(BASELINE_KEY);
    return raw && raw.trim() ? raw.trim() : null;
  } catch {
    return null;
  }
}

export function saveBaselineId(id: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (id && id.trim()) {
      window.localStorage.setItem(BASELINE_KEY, id.trim());
    } else {
      window.localStorage.removeItem(BASELINE_KEY);
    }
  } catch {
  }
}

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
      ipv6Carrier: report.leaks.find((r) => r.key === 'ipv6')?.meta?.ipv6Carrier || undefined,
    },
    estMTU: report.rtt?.estMTU,
    rttMinMS: report.rtt?.clientMinMS,
    rttDeltaMS: report.rtt?.deltaMS,
  };
}

function isValidSnapshot(item: unknown): item is ScanSnapshot {
  if (!item || typeof item !== 'object') return false;
  const s = item as Record<string, unknown>;
  if (
    typeof s.id !== 'string' ||
    s.id.length === 0 ||
    typeof s.ts !== 'number' ||
    !Number.isFinite(s.ts) ||
    typeof s.ip !== 'string' ||
    s.ip.length === 0 ||
    typeof s.score !== 'number' ||
    !Number.isFinite(s.score) ||
    typeof s.fraudScore !== 'number' ||
    !Number.isFinite(s.fraudScore) ||
    typeof s.blacklistCount !== 'number' ||
    !Number.isFinite(s.blacklistCount) ||
    !Array.isArray(s.findingIds)
  ) {
    return false;
  }
  if (!s.leaks || typeof s.leaks !== 'object') return false;
  const leaks = s.leaks as Record<string, unknown>;
  return (
    typeof leaks.dns === 'string' &&
    VALID_SIGNAL_STATES.has(leaks.dns) &&
    typeof leaks.webrtc === 'string' &&
    VALID_SIGNAL_STATES.has(leaks.webrtc) &&
    typeof leaks.ipv6 === 'string' &&
    VALID_SIGNAL_STATES.has(leaks.ipv6)
  );
}

function trimSnapshots(list: ScanSnapshot[], pinnedId?: string | null): ScanSnapshot[] {
  if (list.length <= MAX_SNAPSHOTS) return list;
  const trimmed = list.slice(0, MAX_SNAPSHOTS);
  if (pinnedId && !trimmed.some((item) => item.id === pinnedId)) {
    const pinned = list.find((item) => item.id === pinnedId);
    if (pinned) {
      trimmed[trimmed.length - 1] = pinned;
    }
  }
  return trimmed;
}

export function loadScanHistory(): ScanSnapshot[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isValidSnapshot)
      .slice(0, MAX_SNAPSHOTS)
      .map((item) => {
        if (typeof item.label !== 'string') return item;
        const clean = sanitizeSnapshotLabel(item.label);
        if (!clean) {
          const { label: _removed, ...rest } = item;
          return rest;
        }
        return { ...item, label: clean };
      });
  } catch {
    return [];
  }
}

export function saveScanHistory(list: ScanSnapshot[], pinnedId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(trimSnapshots(list, pinnedId)));
  } catch {
  }
}

export function upsertScanSnapshot(
  list: ScanSnapshot[],
  next: ScanSnapshot,
  pinnedId?: string | null,
): ScanSnapshot[] {
  const existingIdx = list.findIndex((item) => item.id === next.id);
  const inheritedLabel =
    next.label ??
    (existingIdx >= 0 ? list[existingIdx].label : undefined) ??
    list.find((item) => item.ip === next.ip && item.label)?.label;
  const enriched: ScanSnapshot = inheritedLabel ? { ...next, label: inheritedLabel } : next;
  let updated: ScanSnapshot[];
  if (existingIdx >= 0) {
    const prevTs = list[existingIdx].ts;
    updated = [...list];
    updated[existingIdx] = { ...enriched, ts: prevTs };
  } else {
    updated = trimSnapshots([enriched, ...list], pinnedId);
  }
  saveScanHistory(updated, pinnedId);
  return updated;
}

export function updateScanLabel(list: ScanSnapshot[], id: string, rawLabel: string): ScanSnapshot[] {
  const target = list.find((item) => item.id === id);
  if (!target) return list;
  const clean = sanitizeSnapshotLabel(rawLabel);
  const updated = list.map((item) => {
    if (item.id !== id && item.ip !== target.ip) return item;
    if (!clean) {
      const { label: _removed, ...rest } = item;
      return rest;
    }
    return { ...item, label: clean };
  });
  saveScanHistory(updated);
  return updated;
}

export function removeScanSnapshot(list: ScanSnapshot[], id: string): ScanSnapshot[] {
  const target = list.find((item) => item.id === id);
  const updated = target
    ? list.filter((item) => item.id !== id && item.ip !== target.ip)
    : list.filter((item) => item.id !== id);
  saveScanHistory(updated);
  return updated;
}

export function clearScanHistory(): ScanSnapshot[] {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(HISTORY_KEY);
      window.localStorage.removeItem(BASELINE_KEY);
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
  if (t === 'datacenter') return 2;
  if (t === 'unknown') return 1;
  return 0;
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
