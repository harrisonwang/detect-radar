import { getMessages, type Locale } from '../../i18n';
import { formatBgpFootprint, formatRirLabel, type IPCheckProfile, type IPCheckTone, type LedgerTone } from '../../lib/ipCheck';
import { safeSessionGet, safeSessionSet, safeUpdateCurrentUrl } from '../../lib/safeBrowser';

export interface RoutingRow {
  id: string;
  label: string;
  value: string;
  sub?: string;
  mono?: boolean;
  tone?: LedgerTone;
}

export const TONE_COLOR: Record<IPCheckTone, string> = {
  clean: 'var(--sig)',
  neutral: 'var(--text-secondary)',
  caution: 'var(--warn)',
  flagged: 'var(--leak)',
};

export const TONE_SOFT: Record<IPCheckTone, string> = {
  clean: 'var(--sig-soft)',
  neutral: 'var(--unknown-soft)',
  caution: 'var(--warn-soft)',
  flagged: 'var(--leak-soft)',
};

export const LEDGER_TONE_CLASS: Record<LedgerTone, string> = {
  neutral: 'text-(--text-primary) font-medium',
  muted: 'text-(--text-muted) font-normal',
  good: 'text-(--sig) font-medium',
  warn: 'text-(--warn) font-medium',
  leak: 'text-(--leak) font-medium',
  info: 'text-(--info) font-medium',
};

const RECENT_KEY = 'detectradar:ip_check_recent:v1';
export const MAX_RECENT = 6;

export function loadRecentFromSession(): IPCheckProfile[] {
  try {
    const raw = safeSessionGet(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is IPCheckProfile => Boolean(x && typeof x.ip === 'string')).slice(0, MAX_RECENT);
  } catch {
    /* code-guard: allow-empty-catch -- corrupted recent session JSON falls back to empty */
    return [];
  }
}

export function persistRecent(list: IPCheckProfile[]): void {
  safeSessionSet(RECENT_KEY, JSON.stringify(list.slice(0, MAX_RECENT)));
}

export function syncQueryParam(targetIP?: string): void {
  safeUpdateCurrentUrl((url) => {
    if (targetIP) {
      url.searchParams.set('q', targetIP);
      url.searchParams.delete('demo');
    } else {
      url.searchParams.delete('q');
    }
  });
}

export function buildRoutingRows(profile: IPCheckProfile, locale: Locale): RoutingRow[] {
  const dt = getMessages(locale).ipCheck.detail;
  const rows: RoutingRow[] = [];
  if (profile.cidr) {
    rows.push({ id: 'cidr', label: dt.cidrLabel, value: profile.cidr, mono: true, tone: 'neutral' });
  }
  if (profile.asn || profile.orgName || profile.operator) {
    const org = profile.orgName || profile.operator;
    rows.push({
      id: 'asn',
      label: dt.asnLabel,
      value: profile.asn ? (org ? `${profile.asn} · ${org}` : profile.asn) : org,
      sub: profile.asnDomain || undefined,
      tone: 'neutral',
    });
  }
  if (profile.asnRole && profile.asnRole !== 'unknown') {
    rows.push({ id: 'role', label: dt.roleLabel, value: dt.roles[profile.asnRole] || dt.roles.unknown, tone: 'neutral' });
  }
  const reg = profile.registrant;
  if (reg && reg.name) {
    const same = Boolean(reg.sameAsAsn);
    const regMeta = [reg.domain, reg.country].filter(Boolean).join(' · ');
    rows.push({
      id: 'registrant',
      label: dt.registrantLabel,
      value: same ? dt.sameAsAsn : reg.name,
      sub: regMeta || undefined,
      tone: same ? 'muted' : profile.origin === 'leased' ? 'warn' : 'neutral',
    });
  }
  const rirLabel = formatRirLabel(profile.rir);
  const regCC = (profile.registryCountry || '').trim().toUpperCase();
  if (rirLabel || regCC) {
    rows.push({
      id: 'rir',
      label: dt.rirLabel,
      value: [rirLabel, regCC ? dt.rirRegCountry(regCC) : ''].filter(Boolean).join(' · '),
      tone: 'neutral',
    });
  }
  const bgpText = formatBgpFootprint(profile.bgp, locale);
  if (bgpText) {
    rows.push({ id: 'bgp', label: dt.bgpScaleLabel, value: bgpText, mono: true, tone: 'muted' });
  }
  return rows;
}
