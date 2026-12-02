
import type { Locale } from '../../../i18n';
import type { DNSLeakResult, DNSLeakTestResponse, ScanResponse, ScanScenario } from '../../types';
import type { CollectorResult, DNSLeakData } from '../types';
import { createDNSLeakTest, getDNSLeakResult } from '../../api';

function triggerResolution(testDomain: string): void {
  const label = `r${Math.floor(performance.now())}${Math.floor(performance.now() * 7) % 9973}`;
  const url = `https://${label}-${testDomain}/pixel.gif?t=${Date.now()}`;
  try {
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.src = url;
  } catch {
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const PROBE_GAP_MS = 150;
const LONG_POLL_ROUNDS: Array<{ waitMs: number; settleMs: number }> = [
  { waitMs: 3000, settleMs: 350 },
  { waitMs: 2500, settleMs: 350 },
];

export interface DNSObserveOptions {
  scanId?: string;
  locale?: Locale;
  initialTest?: DNSLeakTestResponse;
  scenario?: ScanScenario;
  includeScan?: boolean;
}

export interface DNSLeakCollectorResult extends CollectorResult<DNSLeakData> {
  scan?: ScanResponse;
}

async function startDNSProbe(opts: DNSObserveOptions) {
  const test = opts.initialTest ?? (await createDNSLeakTest(opts.scanId, opts.locale));
  triggerResolution(test.test_domain);
  await sleep(PROBE_GAP_MS);
  triggerResolution(test.test_domain);
  return test.id;
}

async function observeDNS(opts: DNSObserveOptions): Promise<DNSLeakResult> {
  const id = await startDNSProbe(opts);
  let lastResult: DNSLeakResult | null = null;

  for (let i = 0; i < LONG_POLL_ROUNDS.length; i++) {
    try {
      const result = await getDNSLeakResult(id, opts.locale, {
        ...LONG_POLL_ROUNDS[i],
        includeScan: opts.includeScan,
        scenario: opts.scenario,
      });
      lastResult = result;
      if ((result.dns_servers?.length ?? 0) > 0) {
        return result;
      }
    } catch (err) {
      if (lastResult && (lastResult.dns_servers?.length ?? 0) > 0) {
        return lastResult;
      }
      if (i === LONG_POLL_ROUNDS.length - 1) {
        throw err;
      }
    }
  }
  return lastResult!;
}

export async function sampleDNSRound(locale?: Locale) {
  return (await observeDNS({ locale })).dns_servers;
}

export async function collectDNSLeak(
  scanId?: string,
  locale?: Locale,
  options?: Omit<DNSObserveOptions, 'scanId' | 'locale'>,
): Promise<DNSLeakCollectorResult> {
  const start = performance.now();
  try {
    const result = await observeDNS({
      scanId,
      locale,
      ...options,
    });
    return {
      status: 'success',
      data: {
        test_id: result.id,
        resolvers: result.dns_servers.map((server) => server.ip).filter(Boolean),
      },
      scan: result.scan,
      timing: performance.now() - start,
    };
  } catch (err) {
    return {
      status: 'unsupported',
      error: err instanceof Error ? err.message : 'dns leak test unavailable',
      timing: performance.now() - start,
    };
  }
}
