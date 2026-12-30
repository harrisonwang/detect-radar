import { getMessages, type Locale } from '../i18n';
import { safeLocalGet, safeLocalSet } from './safeBrowser';
import type { SplitView } from './splitRoute';
import { SPLIT_TARGETS, type SplitTargetId } from './splitRouteTargets';

interface SplitTargetRecord {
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

interface SplitDiff {
  changes: SplitDrift[];
  unchanged: number;
  total: number;
  comparedAt: number;
}

const LAST_STORAGE_KEY = 'detectradar:split:last:v1';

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
    const sites: Record<string, string> = s.sites;
    return Object.hasOwn(sites, key) ? sites[key as SplitTargetId] : key;
  };

  const keys = SPLIT_TARGETS.map((t) => t.id);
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

export function loadSplitLast(): SplitSnapshot | null {
  const raw = safeLocalGet(LAST_STORAGE_KEY);
  if (!raw) return null;
  try {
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
    /* code-guard: allow-empty-catch -- corrupted split snapshot JSON falls back to null */
    return null;
  }
}

export function saveSplitLast(snap: SplitSnapshot): void {
  safeLocalSet(LAST_STORAGE_KEY, JSON.stringify(snap));
}
