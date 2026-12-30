import type { Locale } from '../i18n';
import { ApiError, lookupIPProfile } from './api';
import type { NormalizedIPLookupResponse } from './apiNormalize';
import { dnsProvider, normalizeGeoBucket } from './dnsPresentation';
import { USAGE_KIND } from './types';
import { evaluateIPv6, type IPv6Check, type IPv6Progress, type StackExit } from './ipv6Check';

export type IPv6DevDemoId = 'matched-dual' | 'isp-bypass' | 'v4-only' | 'v6-only';

interface IPv6DevDemoPreset {
  id: IPv6DevDemoId;
  shortZh: string;
  shortEn: string;
  v4Ip: string | null;
  v6Ip: string | null;
}

export const IPV6_DEV_DEMO_PRESETS: readonly IPv6DevDemoPreset[] = [
  { id: 'matched-dual', shortZh: '双栈一致', shortEn: 'Matched', v4Ip: '73.162.10.5', v6Ip: '2601:647:4800::1' },
  { id: 'isp-bypass', shortZh: 'IPv6 泄露', shortEn: 'IPv6 Leak', v4Ip: '104.21.2.1', v6Ip: '240e:390:100::1' },
  { id: 'v4-only', shortZh: '仅 IPv4', shortEn: 'IPv4 Only', v4Ip: '73.162.10.5', v6Ip: null },
  { id: 'v6-only', shortZh: '纯 IPv6', shortEn: 'IPv6 Only', v4Ip: null, v6Ip: '2601:647:4800::1' },
];

export function resolveIpv6DevDemoId(raw?: string | null): IPv6DevDemoId | null {
  const norm = (raw || '').trim().toLowerCase();
  if (!norm) return null;
  const match = IPV6_DEV_DEMO_PRESETS.find((p) => p.id === norm);
  return match ? match.id : null;
}

function lookupToStackExit(res: NormalizedIPLookupResponse, latencyMs: number): StackExit {
  const p = res.privacy;
  const isProxy = p.is_vpn || p.is_proxy || p.is_residential_proxy || p.is_tor || p.is_relay;
  const isHosting = res.usage_type === USAGE_KIND.HOSTING;
  return {
    ip: res.ip,
    country: normalizeGeoBucket(res),
    network: dnsProvider(res.isp) || dnsProvider(res.org),
    asn: res.asn && res.asn.number > 0 ? `AS${res.asn.number}` : undefined,
    type: isProxy ? 'proxy' : isHosting ? USAGE_KIND.HOSTING : 'access',
    usageKind: res.usage_type,
    region: res.region || undefined,
    countryName: res.country_name || undefined,
    city: res.city || undefined,
    isHosting,
    usageType: res.usage_type,
    latencyMs,
  };
}

export async function measureIpv6DevDemo(
  id: IPv6DevDemoId,
  onProgress: ((progress: IPv6Progress) => void) | undefined,
  locale: Locale,
): Promise<IPv6Check> {
  const preset = IPV6_DEV_DEMO_PRESETS.find((p) => p.id === id);
  if (!preset) throw new Error(`Unknown IPv6 dev preset: ${id}`);

  let v4Done = false;
  let v6Done = false;
  let v4: StackExit | null = null;
  let v6: StackExit | null = null;
  let v4Error: IPv6Check['v4Error'];
  let v6Error: IPv6Check['v6Error'];
  let phase: IPv6Progress['phase'] = 'probing';
  const emit = () => onProgress?.({ phase, v4Done, v6Done, v4, v6 });

  const runLookup = async (
    ip: string | null,
    onResult: (res: StackExit) => void,
    onErr: (kind: 'limited' | 'unreachable') => void,
    onDone: () => void,
  ) => {
    if (ip === null) {
      onErr('unreachable');
      onDone();
      emit();
      return;
    }
    const t0 = performance.now();
    try {
      const res = await lookupIPProfile(ip, locale);
      onResult(lookupToStackExit(res, Math.max(1, Math.round(performance.now() - t0))));
    } catch (err) {
      onErr(err instanceof ApiError && err.status === 429 ? 'limited' : 'unreachable');
    } finally {
      onDone();
      emit();
    }
  };

  emit();
  await Promise.all([
    runLookup(preset.v4Ip, (res) => { v4 = res; }, (k) => { v4Error = k; }, () => { v4Done = true; }),
    runLookup(preset.v6Ip, (res) => { v6 = res; }, (k) => { v6Error = k; }, () => { v6Done = true; }),
  ]);
  phase = 'comparing';
  emit();

  return {
    time: Date.now(),
    locale,
    v4,
    v6,
    ...(v4Error ? { v4Error } : {}),
    ...(v6Error ? { v6Error } : {}),
    verdict: evaluateIPv6(v4, v6, locale),
  };
}
