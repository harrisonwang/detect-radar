import { apiLang, detectClientLocale, type Locale } from '../i18n';
import { browserExit } from './dnsPresentation';
import { evaluateIPv6, type IPv6Verdict } from './ipv6Verdict';
import { recentHistory, type RecentHistory } from './recentHistory';
import { USAGE_KIND, type DNSExit, type IPIntel, type TCPConnectionInfo, type UsageType } from './types';

export { compareIPv6, evaluateIPv6, getIPv6Status, ipv6MTUAsymmetry, ipv6VerdictNote, stackRegionLabel } from './ipv6Verdict';

const rawEnv = (import.meta as unknown as { env?: Record<string, string | boolean> }).env;
const ENV = rawEnv ? rawEnv : {};

function defaultStackURL(prefix: '4' | '6'): string {
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    const isLocal = !host || host === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':');
    if (!isLocal) {
      const bare = host.replace(/^(?:4|6)\./, '');
      const port = window.location.port ? `:${window.location.port}` : '';
      return `${window.location.protocol}//${prefix}.${bare}${port}/api/v1/ip`;
    }
  }
  return `/api/v1/ip?stack=${prefix}`;
}

export const hasExplicitStackEnv = Boolean(
  (typeof ENV.PUBLIC_V4_API_URL === 'string' && ENV.PUBLIC_V4_API_URL) ||
  (typeof ENV.PUBLIC_V6_API_URL === 'string' && ENV.PUBLIC_V6_API_URL),
);

export const V4_IP_URL =
  typeof ENV.PUBLIC_V4_API_URL === 'string' && ENV.PUBLIC_V4_API_URL
    ? ENV.PUBLIC_V4_API_URL
    : defaultStackURL('4');

export const V6_IP_URL =
  typeof ENV.PUBLIC_V6_API_URL === 'string' && ENV.PUBLIC_V6_API_URL
    ? ENV.PUBLIC_V6_API_URL
    : defaultStackURL('6');

export type IPv6VerdictState = 'leaked' | 'clear' | 'unknown';

export type IPv6VerdictReason =
  | 'isp-bypass'
  | 'proxy-isp-bypass'
  | 'mainland-bypass'
  | 'v4-only'
  | 'v6-only'
  | 'domestic-dual'
  | 'matched-dual'
  | 'overseas-split'
  | 'unclassified-dual'
  | 'missing-geo'
  | 'both-failed';

type IPv6Phase = 'probing' | 'comparing';

export interface StackExit extends DNSExit {
  region?: string;
  countryName?: string;
  city?: string;
  isHosting?: boolean;
  usageType?: UsageType;
  latencyMs?: number;
  connection?: TCPConnectionInfo;
}

export interface IPv6Progress {
  phase: IPv6Phase;
  v4Done: boolean;
  v6Done: boolean;
  v4: StackExit | null;
  v6: StackExit | null;
}

export interface IPv6Check {
  time: number;
  locale?: Locale;
  v4: StackExit | null;
  v6: StackExit | null;
  v4Error?: 'limited' | 'unreachable';
  v6Error?: 'limited' | 'unreachable';
  verdict: IPv6Verdict;
}

export type IPv6History = RecentHistory<IPv6Check>;

function toStackExit(info: IPIntel, latencyMs?: number): StackExit {
  const base = browserExit(info);
  const isHosting = Boolean(
    info.is_hosting ||
      info.usage_type === USAGE_KIND.HOSTING ||
      base.type === USAGE_KIND.HOSTING,
  );
  return {
    ...base,
    region: info.region || undefined,
    countryName: info.country_name || undefined,
    city: info.city || undefined,
    isHosting,
    usageType: info.usage_type || undefined,
    latencyMs,
    ...(info.connection && info.connection.est_mtu ? { connection: info.connection } : {}),
  };
}

class StackProbeError extends Error {
  constructor(readonly kind: 'limited' | 'unreachable') {
    super(kind);
  }
}

async function probeStackEndpoint(
  baseUrl: string,
  expectedFamily: 'v4' | 'v6',
  timeoutMs: number,
  locale: Locale,
): Promise<StackExit> {
  const sep = baseUrl.includes('?') ? '&' : '?';
  const url = `${baseUrl}${sep}lang=${apiLang(locale)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const t0 = performance.now();
  try {
    const res = await fetch(url, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) throw new StackProbeError(res.status === 429 ? 'limited' : 'unreachable');
    const info = (await res.json()) as IPIntel;
    const ip = info && info.ip ? info.ip.trim() : '';
    if (!ip) throw new StackProbeError('unreachable');
    const isV6 = ip.includes(':');
    if (expectedFamily === 'v6' ? !isV6 : isV6) throw new StackProbeError('unreachable');
    return toStackExit(info, Math.max(1, Math.round(performance.now() - t0)));
  } catch (err) {
    if (err instanceof StackProbeError) throw err;
    throw new StackProbeError('unreachable');
  } finally {
    clearTimeout(timer);
  }
}

export async function probeSingleStack(
  family: 'v4' | 'v6',
  timeoutMs?: number,
  locale?: Locale,
): Promise<StackExit | null> {
  const effectiveLocale = locale || detectClientLocale();
  const url = family === 'v6' ? V6_IP_URL : V4_IP_URL;
  const ms = timeoutMs || (family === 'v6' ? 3000 : 4500);
  try {
    return await probeStackEndpoint(url, family, ms, effectiveLocale);
  } catch {
    /* code-guard: allow-empty-catch -- optional single-stack probe reports null when unreachable */
    return null;
  }
}

export async function measureIPv6(
  onProgress?: (progress: IPv6Progress) => void,
  timeouts: { v4Ms?: number; v6Ms?: number } = {},
  locale?: Locale,
): Promise<IPv6Check> {
  const effectiveLocale = locale || detectClientLocale();
  const v4Ms = timeouts.v4Ms || 5000;
  const v6Ms = timeouts.v6Ms || 3500;

  let v4Done = false;
  let v6Done = false;
  let v4: StackExit | null = null;
  let v6: StackExit | null = null;
  let v4Error: IPv6Check['v4Error'];
  let v6Error: IPv6Check['v6Error'];
  let phase: IPv6Phase = 'probing';

  const emit = () => {
    onProgress?.({ phase, v4Done, v6Done, v4, v6 });
  };

  const runStack = (
    url: string,
    family: 'v4' | 'v6',
    ms: number,
    onResult: (res: StackExit) => void,
    onErr: (kind: 'limited' | 'unreachable') => void,
    onDone: () => void,
  ) =>
    probeStackEndpoint(url, family, ms, effectiveLocale)
      .then(onResult)
      .catch((err) => onErr(err instanceof StackProbeError ? err.kind : 'unreachable'))
      .finally(() => { onDone(); emit(); });

  emit();

  await Promise.all([
    runStack(V4_IP_URL, 'v4', v4Ms, (res) => { v4 = res; }, (k) => { v4Error = k; }, () => { v4Done = true; }),
    runStack(V6_IP_URL, 'v6', v6Ms, (res) => { v6 = res; }, (k) => { v6Error = k; }, () => { v6Done = true; }),
  ]);
  phase = 'comparing';
  emit();

  return {
    time: Date.now(),
    locale: effectiveLocale,
    v4,
    v6,
    ...(v4Error ? { v4Error } : {}),
    ...(v6Error ? { v6Error } : {}),
    verdict: evaluateIPv6(v4, v6, effectiveLocale),
  };
}

export const ipv6History = (
  next?: IPv6Check,
  lastInPage?: IPv6Check | null,
): Promise<IPv6History> => recentHistory<IPv6Check>('detectradar-ipv6', next, lastInPage);
