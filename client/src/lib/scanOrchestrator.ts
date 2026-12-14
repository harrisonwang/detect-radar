import { getMessages, type Locale } from '../i18n';
import * as api from './api';
import { collectEnvironment } from './collectors/environment';
import { collectFingerprints } from './collectors/fingerprint';
import { collectFingerprintAudit } from './collectors/fingerprintAudit';
import { collectLeaks } from './collectors/leaks';
import { collectRTT } from './collectors/network/rtt';
import type { AllCollectorResults } from './collectors/types';
import type { IdentityReadout } from './report';
import type { ScanRequest, ScanScenario } from './types';

export type ScanStage = 'identity' | 'consistency' | 'leak' | 'environment' | 'analysis' | 'complete';
export type DimensionKey = Exclude<ScanStage, 'analysis' | 'complete'>;

export const STAGE_ORDER: ScanStage[] = ['identity', 'consistency', 'leak', 'environment', 'analysis'];
export const ALL_DIMENSIONS: DimensionKey[] = ['identity', 'consistency', 'environment', 'leak'];

export interface ScanSignals {
  collectors: AllCollectorResults;
  fpjs: Awaited<ReturnType<typeof collectFingerprintAudit>>;
}

export function createEmptyIdentity(locale: Locale): IdentityReadout {
  return {
    ip: '',
    masked: '···.···.···.···',
    geo: '—',
    countryCode: '',
    asn: '—',
    org: '—',
    ipType: 'unknown',
    status: 'loading',
    usageLabel: getMessages(locale).common.scanning,
    state: 'unknown',
    flags: [],
    fraudScore: 0,
    fraudScoreAvailable: false,
    blacklist: [],
    present: false,
  };
}

export async function collectScanSignals(
  locale: Locale,
  onStageComplete?: (stage: DimensionKey) => void,
): Promise<ScanSignals> {
  const fingerprintPromise = collectFingerprints();
  const environmentPromise = collectEnvironment().then((value) => {
    onStageComplete?.('consistency');
    return value;
  });
  const fpjsPromise = collectFingerprintAudit();
  const [fingerprint, environment, fpjs] = await Promise.all([
    fingerprintPromise,
    environmentPromise,
    fpjsPromise,
  ]);
  onStageComplete?.('environment');

  let resolveFamily!: (family: '4' | '6' | null) => void;
  const primaryFamilyPromise = new Promise<'4' | '6' | null>((resolve) => {
    resolveFamily = resolve;
  });
  const rttPromise = collectRTT({
    onIPFamily: (family) => resolveFamily(family),
  }).finally(() => resolveFamily(null));

  const leaksPromise = collectLeaks(locale, primaryFamilyPromise).then((value) => {
    onStageComplete?.('leak');
    return value;
  });

  const [rtt, leaks] = await Promise.all([rttPromise, leaksPromise]);
  return { collectors: { fingerprint, environment, leaks, network: { rtt } }, fpjs };
}

export function buildScanRequest(signals: ScanSignals, scenario: ScanScenario): ScanRequest {
  const rawIpv6 = signals.collectors.leaks.ipv6;
  const wireIpv6 = rawIpv6?.data
    ? {
        ...rawIpv6,
        data: {
          leaked: rawIpv6.data.leaked,
          ipv6_address: rawIpv6.data.ipv6_address,
          ipv4_address: rawIpv6.data.ipv4_address,
          leaked_carrier: rawIpv6.data.leaked_carrier,
        },
      }
    : rawIpv6;
  return {
    scan_id: crypto?.randomUUID ? crypto.randomUUID() : `scan_${Date.now()}`,
    scenario,
    create_dns_test: true,
    fingerprint: signals.collectors.fingerprint as Record<string, unknown>,
    environment: signals.collectors.environment as Record<string, unknown>,
    leaks: {
      ...signals.collectors.leaks,
      ipv6: wireIpv6,
    } as Record<string, unknown>,
    fpjs_audit: signals.fpjs,
    network: { rtt: signals.collectors.network?.rtt },
  };
}

export function friendlyScanError(err: unknown, locale: Locale): string {
  const e = getMessages(locale).home.errors;
  if (err instanceof api.ApiError) {
    if (err.status === 0) return e.network;
    if (err.status === 429) return e.limited;
    if (err.status >= 500) return e.server;
    return e.rejected;
  }
  return e.generic;
}
