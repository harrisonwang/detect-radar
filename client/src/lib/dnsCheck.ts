import type { Locale } from '../i18n';
import { ApiError, assessDNSObservation, getBrowserExit } from './api';
import { sampleDNSRound } from './collectors/leaks/dns';
import { browserExit, DNS_POLICY_VERSION, dnsProvider } from './dnsPresentation';
import type { DNSECSSubnet, DNSExit, DNSResolver, DNSVerdict } from './types';

export { compareDNS, dnsNetworks, dnsProviderGroups } from './dnsCompare';

const DNS_ROUNDS = 3;
type DNSPhase = 'probing' | 'collecting' | 'assessing';

export interface DNSProgress {
  phase: DNSPhase;
  startedRounds: number;
  completedRounds: number;
  totalRounds: number;
  exit: DNSExit | null;
  resolvers: DNSResolver[];
}

export interface DNSCheck {
  time: number;
  locale?: Locale;
  exit: DNSExit | null;
  resolvers: DNSResolver[];
  observedRounds: number;
  totalRounds: number;
  verdict?: DNSVerdict;
}

type FailureKind = 'empty' | 'limited' | 'unavailable';

export class DNSCheckError extends Error {
  constructor(readonly kind: FailureKind) {
    super(kind);
  }
}

export async function withDNSAssessment(check: DNSCheck, locale?: Locale): Promise<DNSCheck> {
  const needsLocale = Boolean(locale && check.locale !== locale);
  if (check.verdict && check.verdict.policy_version === DNS_POLICY_VERSION && !needsLocale) return check;
  try {
    const result = await assessDNSObservation({
      exit: check.exit
        ? {
            ip: check.exit.ip,
            country: check.exit.country,
            network: check.exit.network,
            ...(check.exit.asn ? { asn: check.exit.asn } : {}),
            ...(check.exit.type ? { type: check.exit.type } : {}),
          }
        : null,
      resolvers: check.resolvers,
      observed_rounds: check.observedRounds,
      total_rounds: check.totalRounds,
    }, locale);
    if (result.verdict.policy_version === DNS_POLICY_VERSION) {
      const priorUsage = check.exit ? check.exit.usageKind : undefined;
      const mergedExit = result.exit
        ? { ...result.exit, ...(priorUsage ? { usageKind: priorUsage } : {}) }
        : check.exit;
      return { ...check, ...result, exit: mergedExit, ...(locale ? { locale } : {}) };
    }
  } catch { /* code-guard: allow-empty-catch -- preserve prior check state if assessment API fails */ }
  const fallbackVerdict: DNSVerdict = check.verdict ? check.verdict : { state: 'unknown', reason: 'assessment-unavailable' };
  return { ...check, verdict: fallbackVerdict };
}

function mergeECS(incoming?: DNSECSSubnet, prev?: DNSECSSubnet): DNSECSSubnet | undefined {
  if (!incoming || !incoming.subnet) return prev;
  if (!prev || !prev.subnet) return incoming;
  if (incoming.subnet === prev.subnet) {
    const isp = incoming.isp ? incoming.isp : '';
    return {
      subnet: incoming.subnet,
      country: (incoming.country || prev.country || '').trim().toUpperCase() || undefined,
      isp: dnsProvider(isp) || prev.isp || undefined,
      asn: incoming.asn || prev.asn,
      network_type: incoming.network_type || prev.network_type,
      suspect: incoming.suspect || prev.suspect || undefined,
    };
  }
  if (prev.suspect && !incoming.suspect) return prev;
  if (!incoming.country && !incoming.isp && (prev.country || prev.isp)) return prev;
  return incoming;
}

export async function measureDNS(
  onExit: (exit: DNSExit) => void,
  onProgress?: (progress: DNSProgress) => void,
  locale?: Locale,
): Promise<DNSCheck> {
  let exit: DNSExit | null = null;
  const resolvers = new Map<string, DNSResolver>();
  let phase: DNSPhase = 'probing';
  let startedRounds = 0;
  let completedRounds = 0;
  let observedRounds = 0;

  const emit = () => {
    onProgress?.({
      phase,
      startedRounds,
      completedRounds,
      totalRounds: DNS_ROUNDS,
      exit,
      resolvers: [...resolvers.values()],
    });
  };

  emit();

  const exitRequest = getBrowserExit(locale).then((info) => {
    exit = browserExit(info);
    onExit(exit);
    emit();
  }).catch(() => {});

  const rounds = Array.from({ length: DNS_ROUNDS }, async (_, index) => {
    if (index) await new Promise<void>((resolve) => setTimeout(resolve, index * 1000));
    startedRounds++;
    emit();
    const batch = await sampleDNSRound(locale);
    const seen = new Set<string>();
    for (const { ip, country, isp, asn, network_type, ecs } of batch) {
      if (!ip || seen.has(ip)) continue;
      seen.add(ip);
      const stored = resolvers.get(ip);
      const prevCountry = stored ? stored.country : '';
      const prevIsp = stored ? stored.isp : '';
      const prevAsn = stored ? stored.asn : undefined;
      const prevType = stored ? stored.network_type : undefined;
      const prevEcs = stored ? stored.ecs : undefined;
      const prevRounds = stored ? stored.rounds : 0;
      resolvers.set(ip, {
        ip,
        country: (country || prevCountry || '').trim().toUpperCase(),
        isp: dnsProvider(isp) || prevIsp || '',
        asn: asn || prevAsn,
        network_type: network_type || prevType,
        ecs: mergeECS(ecs, prevEcs),
        rounds: prevRounds + 1,
      });
    }
    completedRounds++;
    if (seen.size) {
      observedRounds++;
      phase = 'collecting';
    }
    emit();
    return batch;
  });

  const [results] = await Promise.all([Promise.allSettled(rounds), exitRequest]);

  if (!observedRounds) {
    const errors = results.filter((round) => round.status === 'rejected');
    if (errors.some((round) => round.reason instanceof ApiError && round.reason.status === 429)) {
      throw new DNSCheckError('limited');
    }
    throw new DNSCheckError(errors.length === DNS_ROUNDS ? 'unavailable' : 'empty');
  }

  phase = 'assessing';
  emit();

  return withDNSAssessment({
    time: Date.now(), exit, resolvers: [...resolvers.values()], observedRounds, totalRounds: DNS_ROUNDS,
  }, locale);
}
