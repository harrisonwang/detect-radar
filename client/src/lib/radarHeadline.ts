import { getMessages, joinConjunction, joinList, type Locale } from '../i18n';
import type { RadarBlip } from './radarSolver';
import type { ChannelState, IPUsageKind, RadarGrade, ScanAnalysis } from './types';

interface RadarHeadlineInput {
  locale: Locale;
  isDaily: boolean;
  grade: RadarGrade;
  verdictState: 'coherent' | 'contradiction' | 'leak' | 'unknown';
  channels: { d1: ChannelState; d2: ChannelState; d4: ChannelState };
  blips: RadarBlip[];
  analysis: ScanAnalysis;
  ipType: IPUsageKind;
  isICloudRelay: boolean;
  hasTorFlag: boolean;
  hasNonTorProxyFlag: boolean;
  leakCount: number;
  leakedItems: string[];
  blIsRed: boolean;
  blIsYellow: boolean;
  fraudWarn: boolean;
  isMobile: boolean;
  highAutoCloud: boolean;
  hardSpoof: boolean;
  softHook: boolean;
  autoSuspicious: boolean;
  tzFail: boolean;
  langFail: boolean;
  isDc: boolean;
  isRelayExit: boolean;
}

export function buildRadarHeadline(input: RadarHeadlineInput): { headline: string; sub: string } {
  const {
    locale, isDaily, grade, verdictState, channels, blips, analysis: a,
    ipType, isICloudRelay, hasTorFlag, hasNonTorProxyFlag, leakCount, leakedItems,
    blIsRed, blIsYellow, fraudWarn, isMobile, highAutoCloud, hardSpoof,
    softHook, autoSuspicious, tzFail, langFail, isDc, isRelayExit,
  } = input;
  const m = getMessages(locale).home;
  const sm = m.channels.summary;
  const sp = sm.parts;
  const leaksText = joinConjunction(leakedItems, locale);
  const repIssueItems: string[] = [];
  if (blIsRed || blIsYellow) repIssueItems.push(sp.blocklist);
  if (hasNonTorProxyFlag) repIssueItems.push(sp.proxyFlag);
  if (hasTorFlag) repIssueItems.push(sp.torExit);
  if (fraudWarn) repIssueItems.push(sp.fraudScore);
  const repIssuesText = joinConjunction(repIssueItems, locale);

  if (grade === '?') {
    return { headline: m.verdict.unknown.headline, sub: m.verdict.unknown.sub };
  }
  if (leakCount > 0) {
    const hasRepFlags = channels.d2 === 'leak' || blIsYellow || fraudWarn;
    return {
      headline: sm.leakHeadline,
      sub:
        hasRepFlags && repIssuesText
          ? sm.leakSubDirty(leaksText, leakedItems.length, repIssuesText)
          : sm.leakSub(leaksText, leakedItems.length),
    };
  }
  if (channels.d2 === 'leak') {
    const isRes = a.identity.verdict === 'residential_pass' && ipType !== 'unknown';
    const exitLabel =
      m.diagnosis.cleanChecks.exitLabels[ipType] || m.diagnosis.cleanChecks.exitLabels.unknown;
    return {
      headline: sm.reputationHeadline,
      sub: isRes
        ? sm.reputationSubResidential(exitLabel, repIssuesText)
        : sm.reputationSubDefault(repIssuesText),
    };
  }
  if (hardSpoof) {
    const gpuMismatch = a.fingerprint.webgl.status === 'mismatch';
    return {
      headline: sm.spoofHeadline,
      sub:
        a.automation.webdriver_detected && gpuMismatch
          ? sm.spoofSubBoth
          : a.automation.webdriver_detected
            ? sm.spoofSubWebdriver
            : sm.spoofSubGpu,
    };
  }
  if (verdictState === 'contradiction') {
    if ((blIsYellow || fraudWarn) && channels.d1 !== 'contradiction' && channels.d4 !== 'contradiction') {
      const cautionItems: string[] = [];
      if (blIsYellow) {
        cautionItems.push(isMobile ? sp.cautionBlocklistMobile : sp.cautionBlocklistSingle);
      }
      if (fraudWarn) cautionItems.push(sp.cautionFraud);
      return {
        headline: sm.reputationCautionHeadline,
        sub: sm.reputationCautionSub(cautionItems.join(sp.cautionJoin)),
      };
    }
    const mismatchItems: string[] = [];
    if (channels.d1 === 'contradiction') {
      if (isRelayExit) mismatchItems.push(sp.icloudRelay);
      else if (isDc) mismatchItems.push(sp.datacenter);
    }
    if (channels.d2 === 'contradiction') {
      if (blIsYellow) mismatchItems.push(sp.blocklist);
      if (fraudWarn) mismatchItems.push(sp.fraudScore);
      if (highAutoCloud && !isDaily) mismatchItems.push(sp.lowHumanAsn);
    }
    if (channels.d4 === 'contradiction') {
      if (tzFail && langFail) mismatchItems.push(sp.tzLangMismatch);
      else if (tzFail) mismatchItems.push(sp.tzMismatch);
      else if (langFail) mismatchItems.push(sp.langMismatch);
      if (softHook) mismatchItems.push(sp.fpModified);
      else if (autoSuspicious) mismatchItems.push(sp.apiModified);
    }
    return {
      headline: sm.mismatchHeadline,
      sub: mismatchItems.length > 0 ? sm.mismatchSub(joinList(mismatchItems, locale)) : sm.mismatchSubFallback,
    };
  }
  if (verdictState === 'unknown') {
    return { headline: m.verdict.unknown.headline, sub: m.verdict.unknown.sub };
  }
  if (highAutoCloud && !isDaily && !isICloudRelay) {
    return { headline: m.verdict.coherent.headline, sub: sm.cloudSub };
  }
  if (!isDaily) {
    if (grade === 'A') {
      return { headline: m.verdict.coherent.headline, sub: m.verdict.coherent.subPartial };
    }
    if (grade === 'S') {
      const hasConnHint = blips.some((b) => b.id.startsWith('conn_'));
      const hasBroadcastHint = blips.some((b) => b.id === 'broadcast_ip');
      const sub =
        hasConnHint && hasBroadcastHint
          ? m.verdict.coherent.subConnAndBroadcastHint
          : hasConnHint
            ? m.verdict.coherent.subConnHint
            : hasBroadcastHint
              ? m.verdict.coherent.subBroadcastHint
              : m.verdict.coherent.subConnUnknown;
      return { headline: m.verdict.coherent.headline, sub };
    }
  }
  return {
    headline: m.verdict.coherent.headline,
    sub: isDaily ? m.verdict.coherent.subDaily : m.verdict.coherent.subStrict,
  };
}
