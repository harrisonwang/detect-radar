
import type { Locale } from '../../../i18n';
import type { DNSLeakResult, DNSLeakTestResponse, ScanResponse, ScanScenario } from '../../types';
import type { CollectorResult, DNSLeakData } from '../types';
import { createDNSLeakTest, getDNSLeakResult } from '../../api';
import { dnsProvider } from '../../dnsPresentation';

let probeSeq = 0;

function nextProbeLabel(): string {
  probeSeq = (probeSeq + 1) % 10000;
  let rand = '';
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(3);
      crypto.getRandomValues(bytes);
      rand = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {
    /* code-guard: allow-empty-catch -- fall back to Math.random nonce when crypto unavailable */
  }
  if (!rand) {
    rand = Math.floor(Math.random() * 0xffffff)
      .toString(16)
      .padStart(6, '0');
  }
  return `p${probeSeq.toString(36)}${rand}`;
}

const PROBE_FETCH_TIMEOUT_MS = 4000;

function triggerResolution(testDomain: string, transport: 'fetch' | 'image' = 'fetch'): void {
  const url = `https://${nextProbeLabel()}-${testDomain}/`;
  if (transport === 'image') {
    try {
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.src = url;
    } catch {
      /* code-guard: allow-empty-catch -- fire-and-forget DNS beacon image fallback */
    }
    return;
  }

  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer =
      controller && typeof setTimeout === 'function'
        ? setTimeout(() => controller.abort(), PROBE_FETCH_TIMEOUT_MS)
        : null;
    fetch(url, {
      mode: 'no-cors',
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      ...(controller ? { signal: controller.signal } : {}),
    })
      .catch(() => {})
      .finally(() => {
        if (timer !== null) clearTimeout(timer);
      });
  } catch {
    /* code-guard: allow-empty-catch -- fire-and-forget DNS beacon fetch */
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const PROBE_GAP_MS = 150;
const LONG_POLL_ROUNDS: Array<{ waitMs: number; settleMs: number }> = [
  { waitMs: 3000, settleMs: 350 },
  { waitMs: 2500, settleMs: 350 },
  { waitMs: 2500, settleMs: 350 },
];

interface DNSObserveOptions {
  scanId?: string;
  locale?: Locale;
  initialTest?: DNSLeakTestResponse;
  scenario?: ScanScenario;
  includeScan?: boolean;
}

interface DNSLeakCollectorResult extends CollectorResult<DNSLeakData> {
  scan?: ScanResponse;
}

async function startDNSProbe(opts: DNSObserveOptions) {
  const test = opts.initialTest ?? (await createDNSLeakTest(opts.scanId, opts.locale));
  triggerResolution(test.test_domain, 'fetch');
  await sleep(PROBE_GAP_MS);
  triggerResolution(test.test_domain, 'fetch');
  return { id: test.id, testDomain: test.test_domain };
}

async function observeDNS(opts: DNSObserveOptions): Promise<DNSLeakResult> {
  const { id, testDomain } = await startDNSProbe(opts);
  let lastResult: DNSLeakResult | null = null;

  for (let i = 0; i < LONG_POLL_ROUNDS.length; i++) {
    if (i > 0) {
      triggerResolution(testDomain, 'fetch');
      triggerResolution(testDomain, 'image');
    }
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
        if (lastResult) {
          return lastResult;
        }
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
    const publicProviders = Array.from(
      new Set(
        result.dns_servers
          .filter((server) => server.network_type === 'public' && !server.ecs?.suspect)
          .map((server) => dnsProvider(server.isp || ''))
          .filter(Boolean),
      ),
    );
    return {
      status: 'success',
      data: {
        test_id: result.id,
        resolvers: result.dns_servers.map((server) => server.ip).filter(Boolean),
        ...(publicProviders.length > 0 ? { public_providers: publicProviders } : {}),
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
