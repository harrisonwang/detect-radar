import type { Locale } from '../i18n';
import { ApiError, assessWebRTCCandidates, getBrowserExit } from './api';
import { gatherRTCCandidates, type RTCCandidateDetail, type RTCGatherResult } from './collectors/leaks/webrtc';
import { browserExit } from './dnsPresentation';
import { canonicalIP, sameExitOrPrefix64 } from './ip';
import { recentHistory, type RecentHistory } from './recentHistory';
import type { DNSExit, WebRTCNetworkInfo } from './types';
import { dedupeCanonicalIPs, evaluateWebRTC, verdictFromAssessment, type WebRTCVerdict } from './webrtcVerdict';

export { compareWebRTC, getWebrtcStatus, localScopeLabel, webrtcVerdictNote } from './webrtcVerdict';

export type WebRTCVerdictState = 'leaked' | 'clear' | 'unknown';
type WebRTCPhase = 'gathering' | 'collected' | 'comparing';

export interface WebRTCProgress {
  phase: WebRTCPhase;
  exit: DNSExit | null;
  candidateCount: number;
  publicIPs: string[];
  localIPs: string[];
  mdnsHosts: string[];
  ipv6Global: string | null;
  apiSupported: boolean;
}

export type WebRTCVerdictReason =
  | 'public-leak'
  | 'reverse-split'
  | 'local-exposed'
  | 'matches-exit'
  | 'same-prefix'
  | 'dual-stack'
  | 'same-network'
  | 'mdns-protected'
  | 'no-candidates'
  | 'disabled'
  | 'missing-exit'
  | 'assessment-unavailable';

export interface WebRTCCheck {
  time: number;
  locale?: Locale;
  exit: DNSExit | null;
  apiSupported: boolean;
  publicIPs: string[];
  publicCandidates?: WebRTCNetworkInfo[];
  stunIPs: string[];
  localIPs: string[];
  mdnsHosts: string[];
  ipv6Global: string | null;
  candidates: RTCCandidateDetail[];
  verdict: WebRTCVerdict;
  exitError?: 'limited' | 'unavailable';
}

export type WebRTCHistory = RecentHistory<WebRTCCheck>;

export async function measureWebRTC(
  onExit?: (exit: DNSExit) => void,
  onProgress?: (progress: WebRTCProgress) => void,
  locale: Locale = 'zh-CN',
): Promise<WebRTCCheck> {
  let exit: DNSExit | null = null;
  let exitError: WebRTCCheck['exitError'];
  let phase: WebRTCPhase = 'gathering';
  let candidateCount = 0;
  let publicIPs: string[] = [];
  let localIPs: string[] = [];
  let mdnsHosts: string[] = [];
  let ipv6Global: string | null = null;
  let apiSupported = typeof RTCPeerConnection !== 'undefined';

  const emit = () => {
    onProgress?.({ phase, exit, candidateCount, publicIPs, localIPs, mdnsHosts, ipv6Global, apiSupported });
  };

  emit();

  const exitPromise = getBrowserExit(locale)
    .then((info) => {
      exit = browserExit(info);
      onExit?.(exit);
      emit();
    })
    .catch((err) => {
      exitError = err instanceof ApiError && err.status === 429 ? 'limited' : 'unavailable';
    });

  const [rtc] = await Promise.all([
    gatherRTCCandidates((snap) => {
      apiSupported = snap.apiSupported;
      candidateCount = snap.candidates.length;
      publicIPs = snap.publicIPs;
      localIPs = snap.localIPs;
      mdnsHosts = snap.mdnsHosts;
      ipv6Global = snap.ipv6Global;
      if (candidateCount > 0) phase = 'collected';
      emit();
    }),
    exitPromise,
  ]);

  phase = 'comparing';
  emit();

  const canonicalPublicIPs = dedupeCanonicalIPs(rtc.publicIPs);
  const canonicalStunIPs = dedupeCanonicalIPs(rtc.stunIPs);
  const canonicalIPv6 = rtc.ipv6Global ? canonicalIP(rtc.ipv6Global) : null;
  const canonicalRTC: RTCGatherResult = {
    ...rtc,
    publicIPs: canonicalPublicIPs,
    stunIPs: canonicalStunIPs,
    ipv6Global: canonicalIPv6,
    candidates: rtc.candidates.map((cand) => ({
      ...cand,
      address: cand.kind === 'mdns' ? cand.address : canonicalIP(cand.address),
    })),
  };

  let verdict: WebRTCVerdict;
  let publicCandidates: WebRTCNetworkInfo[] | undefined;
  let resolvedExit = exit as DNSExit | null;
  const resolvedExitIP = resolvedExit ? resolvedExit.ip : '';

  const needsAttribution =
    canonicalRTC.apiSupported &&
    canonicalPublicIPs.length > 0 &&
    Boolean(resolvedExitIP) &&
    canonicalPublicIPs.some((ip) => !sameExitOrPrefix64(ip, resolvedExitIP));

  if (needsAttribution) {
    try {
      const assessed = await assessWebRTCCandidates(canonicalPublicIPs, locale);
      publicCandidates = assessed.candidates;
      if (assessed.exit && assessed.exit.ip && resolvedExit) {
        resolvedExit = {
          ...resolvedExit,
          country: resolvedExit.country || assessed.exit.country || '',
          network: assessed.exit.network || resolvedExit.network,
        };
      }
      verdict = verdictFromAssessment(assessed, resolvedExit, locale);
    } catch {
      verdict = evaluateWebRTC(resolvedExit, canonicalRTC, locale);
    }
  } else {
    verdict = evaluateWebRTC(resolvedExit, canonicalRTC, locale);
  }

  return {
    time: Date.now(),
    locale,
    exit: resolvedExit,
    apiSupported: canonicalRTC.apiSupported,
    publicIPs: canonicalRTC.publicIPs,
    ...(publicCandidates ? { publicCandidates } : {}),
    stunIPs: canonicalRTC.stunIPs,
    localIPs: canonicalRTC.localIPs,
    mdnsHosts: canonicalRTC.mdnsHosts,
    ipv6Global: canonicalRTC.ipv6Global,
    candidates: canonicalRTC.candidates,
    verdict,
    ...(exitError ? { exitError } : {}),
  };
}

export const webrtcHistory = (
  next?: WebRTCCheck,
  lastInPage?: WebRTCCheck | null,
): Promise<WebRTCHistory> => recentHistory<WebRTCCheck>('detectradar-webrtc', next, lastInPage);
