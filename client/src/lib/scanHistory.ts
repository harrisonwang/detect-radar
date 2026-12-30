import type { RadarQuadrantId, RadarRing } from './radarSolver';
import type { IdentityReadout, ReportModel, SignalState } from './report';
import type { RadarGrade, ScanScenario } from './types';

export interface SnapshotBlip {
  id: string;
  quadrant: RadarQuadrantId;
  ring: RadarRing;
}

export interface ScanSnapshot {
  id: string;
  ts: number;
  label?: string;
  scenario: ScanScenario;
  grade: RadarGrade;
  grades?: Record<ScanScenario, RadarGrade>;
  verdictState: SignalState;
  ip: string;
  geo: string;
  countryCode: string;
  asn: string;
  org: string;
  ipType: IdentityReadout['ipType'];
  fraudScore: number;
  fraudScoreAvailable?: boolean;
  blacklistCount: number;
  humanRatio?: number;
  findingIds: string[];
  findingsByMode?: Record<ScanScenario, string[]>;
  blipsByMode?: Record<ScanScenario, SnapshotBlip[]>;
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
  prevGrade: RadarGrade;
  currentGrade: RadarGrade;
  gradeChanged: boolean;
  gradeImproved: boolean;
  gradeWorsened: boolean;
  resolvedFindings: string[];
  newFindings: string[];
  persistedLeakFindings: string[];
  hasMeaningfulChange: boolean;
}

export type HistorySortKey = 'best' | 'latest';

const HISTORY_KEY = 'detectradar:history:v2';
const BASELINE_KEY = 'detectradar:history:baseline:v2';
export const MAX_SNAPSHOTS = 12;
const MAX_LABEL_LEN = 24;

const VALID_SIGNAL_STATES = new Set<string>(['coherent', 'contradiction', 'leak', 'unknown']);
const VALID_QUADRANTS = new Set<string>(['TL', 'TR', 'BL', 'BR']);
const VALID_RINGS = new Set<string>(['inner', 'middle', 'outer_hint', 'outer_unknown']);

function isValidSnapshotBlip(v: unknown): v is SnapshotBlip {
  if (!v || typeof v !== 'object') return false;
  const b = v as Record<string, unknown>;
  return (
    typeof b.id === 'string' &&
    b.id.length > 0 &&
    typeof b.quadrant === 'string' &&
    VALID_QUADRANTS.has(b.quadrant) &&
    typeof b.ring === 'string' &&
    VALID_RINGS.has(b.ring)
  );
}

export const GRADE_RANK: Readonly<Record<RadarGrade, number>> = {
  SS: 0,
  S: 1,
  A: 2,
  B: 3,
  C: 4,
  D: 5,
  '?': 6,
};

export function isValidGrade(v: unknown): v is RadarGrade {
  return typeof v === 'string' && Object.hasOwn(GRADE_RANK, v);
}

export function gradeRank(grade: RadarGrade): number {
  return Object.hasOwn(GRADE_RANK, grade) ? GRADE_RANK[grade] : GRADE_RANK['?'];
}

export function snapshotGrade(s: ScanSnapshot, scenario?: ScanScenario): RadarGrade {
  const g = scenario ? s.grades?.[scenario] : undefined;
  return isValidGrade(g) ? g : s.grade;
}

export function snapshotFindings(s: ScanSnapshot, scenario?: ScanScenario): string[] {
  const list = scenario ? s.findingsByMode?.[scenario] : undefined;
  return Array.isArray(list) ? list : s.findingIds;
}

export function snapshotBlips(s: ScanSnapshot, scenario?: ScanScenario): SnapshotBlip[] {
  const mode: ScanScenario = scenario ?? s.scenario;
  const stored = s.blipsByMode?.[mode];
  if (Array.isArray(stored)) {
    return stored.filter(isValidSnapshotBlip);
  }
  const fset = new Set(snapshotFindings(s, mode));
  const out: SnapshotBlip[] = [];
  const push = (id: string, quadrant: RadarQuadrantId, ring: RadarRing) =>
    out.push({ id, quadrant, ring });

  if (mode === 'daily') {
    if (s.ipType === 'relay') push('icloud_relay', 'BL', 'outer_hint');
    else if (s.ipType === 'hosting' || s.ipType === 'datacenter') push('datacenter', 'BL', 'outer_hint');
  } else {
    if (fset.has('icloud-relay')) push('icloud_relay', 'BL', 'middle');
    else if (fset.has('datacenter')) push('datacenter', 'BL', 'middle');
  }
  if (fset.has('blacklist')) {
    const yellow = s.ipType === 'cellular' || s.ipType === 'mobile' || (mode === 'daily' && s.blacklistCount === 1);
    push('blacklist', 'TR', yellow ? 'middle' : 'inner');
  }
  if (fset.has('proxy-flag') || fset.has('tor-exit')) push('proxy_flag', 'TR', 'inner');
  if (fset.has('fraud-score')) push('fraud_score', 'TR', 'middle');
  if (mode === 'strict' && fset.has('high-auto-cloud')) push('bot_traffic', 'TR', 'middle');
  if (fset.has('webrtc-leak')) push('webrtc', 'TL', 'inner');
  else if (s.leaks.webrtc === 'unknown') push('webrtc', 'TL', 'outer_unknown');
  if (fset.has('dns-leak')) push('dns', 'TL', 'inner');
  else if (s.leaks.dns === 'unknown') push('dns', 'TL', 'outer_unknown');
  if (fset.has('ipv6-leak')) push('ipv6', 'TL', 'inner');
  else if (s.leaks.ipv6 === 'unknown') push('ipv6', 'TL', 'outer_unknown');
  if (mode === 'strict') {
    const tz = fset.has('tz-mismatch');
    const lang = fset.has('lang-mismatch');
    if (tz && lang) push('tz_lang', 'BR', 'middle');
    else if (tz) push('timezone', 'BR', 'middle');
    else if (lang) push('language', 'BR', 'middle');
  }
  if (fset.has('webgl-mismatch')) push('gpu', 'BR', 'inner');
  if (mode === 'strict' && fset.has('fp-hooked')) push('fingerprint', 'BR', 'middle');
  if (fset.has('webdriver')) push('automation', 'BR', 'inner');
  return out;
}

export function hasMeasuredFraudScore(s: ScanSnapshot): boolean {
  return s.fraudScoreAvailable === true || (s.fraudScoreAvailable === undefined && s.fraudScore > 0);
}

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
  const activeFindings = report.findings.filter((f) => f.severity !== 'info').map((f) => f.id);

  return {
    id: report.meta.scanId,
    ts: Date.now(),
    scenario: report.scenario,
    grade: report.radarSummary.grade.grade,
    grades: {
      strict: report.modes.strict.grade,
      daily: report.modes.daily.grade,
    },
    verdictState: report.verdict.state,
    ip: report.identity.ip,
    geo: report.identity.geo,
    countryCode: report.identity.countryCode,
    asn: report.identity.asn,
    org: report.identity.org,
    ipType: report.identity.ipType,
    fraudScore: report.identity.fraudScore,
    fraudScoreAvailable: report.identity.fraudScoreAvailable,
    blacklistCount: report.identity.blacklist.length,
    humanRatio: report.identity.humanRatio,
    findingIds: activeFindings,
    findingsByMode: {
      strict: report.modes.strict.findingIds,
      daily: report.modes.daily.findingIds,
    },
    blipsByMode: {
      strict: report.modes.strict.blips,
      daily: report.modes.daily.blips,
    },
    findingCount: activeFindings.length,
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
    !isValidGrade(s.grade) ||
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

/**
 * Keeps up to MAX_SNAPSHOTS distinct IPs (newest snapshot per IP), plus at most
 * one immediate predecessor snapshot of list[0].ip so same-IP before/after diff
 * keeps working without ever evicting other saved exit nodes.
 */
function trimSnapshots(list: ScanSnapshot[], pinnedId?: string | null): ScanSnapshot[] {
  const headIp = list[0]?.ip;
  const seenIps = new Set<string>();
  let keptHeadPrev = false;
  const compact: ScanSnapshot[] = [];

  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!seenIps.has(item.ip)) {
      seenIps.add(item.ip);
      compact.push(item);
    } else if (i > 0 && item.ip === headIp && !keptHeadPrev) {
      keptHeadPrev = true;
      compact.push(item);
    }
  }

  const distinct: ScanSnapshot[] = [];
  const distinctIps = new Set<string>();
  let headPrev: ScanSnapshot | null = null;
  for (let i = 0; i < compact.length; i++) {
    const item = compact[i];
    if (!distinctIps.has(item.ip)) {
      distinctIps.add(item.ip);
      distinct.push(item);
    } else if (!headPrev && item.ip === headIp) {
      headPrev = item;
    }
  }

  let kept = distinct;
  if (distinct.length > MAX_SNAPSHOTS) {
    kept = distinct.slice(0, MAX_SNAPSHOTS);
    if (pinnedId && !kept.some((item) => item.id === pinnedId)) {
      const pinned = distinct.find((item) => item.id === pinnedId);
      if (pinned) {
        kept[kept.length - 1] = pinned;
      }
    }
  }

  if (headPrev && kept.length > 0 && kept[0].ip === headPrev.ip && kept[0].id !== headPrev.id) {
    return [kept[0], headPrev, ...kept.slice(1)];
  }
  return kept;
}

export function loadScanHistory(): ScanSnapshot[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return trimSnapshots(
      parsed
        .filter(isValidSnapshot)
        .map((item) => {
          if (typeof item.label !== 'string') return item;
          const clean = sanitizeSnapshotLabel(item.label);
          if (!clean) {
            const { label: _removed, ...rest } = item;
            return rest;
          }
          return { ...item, label: clean };
        }),
    );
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

export function computeScanDiff(
  current: ScanSnapshot | null,
  list: ScanSnapshot[],
  scenario?: ScanScenario,
): ScanDiff | null {
  if (!current) return null;
  const mode = scenario ?? current.scenario;
  const prev = list.find((item) => item.id !== current.id);
  if (!prev) return null;

  const curFindings = snapshotFindings(current, mode);
  const prevFindings = snapshotFindings(prev, mode);
  const curSet = new Set(curFindings);
  const prevSet = new Set(prevFindings);
  const resolvedFindings = prevFindings.filter((id) => !curSet.has(id));
  const newFindings = curFindings.filter((id) => !prevSet.has(id));
  const persistedLeakFindings = curFindings.filter(
    (id) => (id === 'dns-leak' || id === 'webrtc-leak' || id === 'ipv6-leak') && prevSet.has(id),
  );
  const ipChanged = current.ip !== prev.ip;
  const curGrade = snapshotGrade(current, mode);
  const prevGrade = snapshotGrade(prev, mode);
  const gradeChanged = curGrade !== prevGrade;
  const bothRanked = curGrade !== '?' && prevGrade !== '?';
  const gradeImproved = bothRanked && gradeRank(curGrade) < gradeRank(prevGrade);
  const gradeWorsened = bothRanked && gradeRank(curGrade) > gradeRank(prevGrade);

  return {
    prev,
    ipChanged,
    prevGrade,
    currentGrade: curGrade,
    gradeChanged,
    gradeImproved,
    gradeWorsened,
    resolvedFindings,
    newFindings,
    persistedLeakFindings,
    hasMeaningfulChange:
      ipChanged || resolvedFindings.length > 0 || newFindings.length > 0 || gradeChanged,
  };
}

export function isPositiveScanImprovement(diff: ScanDiff | null | undefined): diff is ScanDiff {
  return Boolean(
    diff &&
      (diff.gradeImproved ||
        (diff.resolvedFindings.length > 0 &&
          diff.newFindings.length === 0 &&
          !diff.gradeWorsened)),
  );
}

function leakCount(s: ScanSnapshot): number {
  return (
    (s.leaks.dns === 'leak' ? 1 : 0) +
    (s.leaks.webrtc === 'leak' ? 1 : 0) +
    (s.leaks.ipv6 === 'leak' ? 1 : 0)
  );
}

function ipTypeRank(t: ScanSnapshot['ipType']): number {
  if (t === 'hosting' || t === 'datacenter' || t === 'relay') return 2;
  if (t === 'unknown') return 1;
  return 0;
}

export function sortSnapshots(
  list: ScanSnapshot[],
  sortBy: HistorySortKey,
  scenario?: ScanScenario,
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
    const gr = gradeRank(snapshotGrade(a, scenario)) - gradeRank(snapshotGrade(b, scenario));
    if (gr !== 0) return gr;
    const lc = leakCount(a) - leakCount(b);
    if (lc !== 0) return lc;
    if (a.blacklistCount !== b.blacklistCount) return a.blacklistCount - b.blacklistCount;
    const aFraud = hasMeasuredFraudScore(a) ? a.fraudScore : 50;
    const bFraud = hasMeasuredFraudScore(b) ? b.fraudScore : 50;
    if (aFraud !== bFraud) return aFraud - bFraud;
    const tr = ipTypeRank(a.ipType) - ipTypeRank(b.ipType);
    if (tr !== 0) return tr;
    const ra = a.rttMinMS ?? Number.POSITIVE_INFINITY;
    const rb = b.rttMinMS ?? Number.POSITIVE_INFINITY;
    return ra - rb;
  });
}
