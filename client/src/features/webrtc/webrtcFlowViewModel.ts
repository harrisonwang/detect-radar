import { getMessages, type Locale } from '../../i18n';
import { displayIP } from '../../lib/ipDisplay';
import type { WebRTCProgress, WebRTCVerdictReason, WebRTCVerdictState } from '../../lib/webrtcCheck';

interface WebrtcFlowViewInput {
  locale: Locale;
  busy: boolean;
  isIdle: boolean;
  hasResult: boolean;
  verdictState: WebRTCVerdictState;
  verdictReason?: WebRTCVerdictReason;
  verdictNote: string;
  activePublicIPs: string[];
  activeLocalIPs: string[];
  activeMdnsHosts: string[];
  suspectIPs: string[];
  activeCandidateCount: number;
  revealExit: boolean;
  liveProgress: WebRTCProgress | null;
  exitName: string;
  exitDisplayIP: string;
  exitAsn?: string;
}

export function buildWebrtcFlowView(input: WebrtcFlowViewInput) {
  const {
    locale, busy, isIdle, hasResult, verdictState, verdictReason, verdictNote,
    activePublicIPs, activeLocalIPs, activeMdnsHosts, suspectIPs, activeCandidateCount,
    revealExit, liveProgress, exitName, exitDisplayIP, exitAsn,
  } = input;
  const m = getMessages(locale);
  const fl = m.webrtc.flow;
  const fmt = (ip: string) => displayIP(ip, revealExit);

  const stunTitle = (() => {
    if (isIdle) return fl.titleProbe;
    if (busy) {
      if (activePublicIPs.length > 0) return fl.titlePublic;
      if (activeLocalIPs.length > 0) return fl.titleLocal;
      if (activeMdnsHosts.length > 0) return fl.titleMdns;
      return fl.titleProbe;
    }
    switch (verdictReason) {
      case 'disabled': return fl.titleDisabled;
      case 'no-candidates': return fl.titleNoCands;
      case 'mdns-protected': return fl.titleMdns;
      case 'local-exposed': return fl.titleLocal;
      case 'same-prefix': return fl.titleIPv6;
      case 'same-network': return fl.titleSameNet;
      default: return fl.titlePublic;
    }
  })();

  const stunSub = (() => {
    if (isIdle) return m.common.idle;
    if (busy) {
      if (activePublicIPs[0]) return fmt(activePublicIPs[0]);
      if (activeLocalIPs[0]) return fmt(activeLocalIPs[0]);
      return activeCandidateCount > 0 ? fl.subCount(activeCandidateCount) : fl.subGathering;
    }
    switch (verdictReason) {
      case 'disabled': return fl.subDisabled;
      case 'no-candidates': return fl.subNoCands;
      case 'mdns-protected': return fl.subMdns(activeMdnsHosts.length);
      case 'local-exposed': {
        const ip = activeLocalIPs[0];
        if (!ip) return fl.subLocalFallback;
        return activeLocalIPs.length > 1
          ? fl.subLocalMore(fmt(ip), activeLocalIPs.length)
          : fl.subLocalSingle(fmt(ip));
      }
      case 'reverse-split': {
        const ip = suspectIPs[0] || activePublicIPs[0];
        if (!ip) return fl.subReverseSplitFallback;
        return suspectIPs.length > 1
          ? fl.subReverseSplitMore(fmt(ip), suspectIPs.length)
          : fl.subReverseSplitSingle(fmt(ip));
      }
      case 'public-leak': {
        const ip = suspectIPs[0] || activePublicIPs[0];
        if (!ip) return fl.subLeakFallback;
        return suspectIPs.length > 1
          ? fl.subLeakMore(fmt(ip), suspectIPs.length)
          : fl.subLeakSingle(fmt(ip));
      }
      case 'dual-stack': return fl.subDual(activePublicIPs[0] ? fmt(activePublicIPs[0]) : undefined);
      case 'same-prefix': return fl.subPrefix(activePublicIPs[0] ? fmt(activePublicIPs[0]) : undefined);
      case 'same-network': return fl.subSameNet(activePublicIPs[0] ? fmt(activePublicIPs[0]) : undefined);
      case 'assessment-unavailable': return fl.subUnavail(activePublicIPs[0] ? fmt(activePublicIPs[0]) : undefined);
      case 'missing-exit': return activePublicIPs[0] ? fmt(activePublicIPs[0]) : fl.subMissingExit;
      default: {
        const ip = activePublicIPs[0] || activeLocalIPs[0];
        return fl.subMatch(ip ? fmt(ip) : undefined);
      }
    }
  })();

  const stunSubCompact = (() => {
    if (isIdle) return m.common.idle;
    if (busy) return stunSub;
    switch (verdictReason) {
      case 'mdns-protected': return fl.subMdnsCompact(activeMdnsHosts.length);
      case 'local-exposed': return activeLocalIPs[0] ? fmt(activeLocalIPs[0]) : fl.subLocalCompactFallback;
      case 'reverse-split': {
        const ip = suspectIPs[0] || activePublicIPs[0];
        return ip ? fmt(ip) : fl.subReverseSplitFallback;
      }
      case 'public-leak': {
        const ip = suspectIPs[0] || activePublicIPs[0];
        return ip ? fmt(ip) : fl.subLeakFallback;
      }
      default: {
        const ip = activePublicIPs[0] || activeLocalIPs[0];
        return ip ? fmt(ip) : stunSub;
      }
    }
  })();

  const verdictTitleText = isIdle
    ? m.common.idle
    : busy
      ? liveProgress && liveProgress.phase === 'comparing' ? fl.verdictComparing : fl.verdictBusy
      : m.webrtc.status[verdictState];

  const statusText = !busy
    ? ''
    : !liveProgress || liveProgress.phase === 'gathering'
      ? fl.statusGathering
      : liveProgress.phase === 'collected'
        ? fl.statusCollected(liveProgress.candidateCount)
        : fl.statusComparing;

  const ariaSummary = isIdle
    ? fl.ariaIdle
    : busy && !hasResult
      ? fl.ariaBusy
      : fl.ariaResult(stunTitle, stunSub, exitName, exitDisplayIP, verdictTitleText);

  const inspectorFor = (node: 'browser' | 'stun' | 'exit' | 'judge' | null) => {
    if (!node) return null;
    if (node === 'browser') return fl.inspectorBrowser;
    if (node === 'stun') return fl.inspectorStun(stunTitle, stunSub);
    if (node === 'exit') return fl.inspectorExit(exitName, exitDisplayIP, exitAsn);
    const cleanNote = verdictNote ? verdictNote.replace(/[。；.;]+$/, '') : '';
    return fl.inspectorJudge(verdictTitleText, cleanNote && !busy ? cleanNote : '');
  };

  return {
    stunTitle,
    stunSub,
    stunSubCompact,
    stunSubIsIP: /^(?:\d{1,3}\.){2}|^[0-9a-fA-F]{1,4}:/.test(stunSub),
    verdictTitleText,
    statusText,
    ariaSummary,
    inspectorFor,
  };
}
