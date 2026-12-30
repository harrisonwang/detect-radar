import { getMessages, joinConjunction, joinList, type Locale } from '../i18n';
import { DNS_POLICY_VERSION } from './dnsPresentation';
import type { RadarBlip, RadarQuadrantId } from './radarSolver';
import type {
  ChannelState,
  ConnectionCharacteristic,
  HumanTrafficTier,
  IPIntel,
  IPOrigin,
  IPUsageKind,
  IdentityAnalysis,
  RadarChannelKey,
  RadarGrade,
  ScanAnalysis,
  ScanScenario,
} from './types';

export interface RadarChannel {
  key: RadarChannelKey;
  state: ChannelState;
}

export interface RadarGradeInfo {
  grade: RadarGrade;
  title: string;
  subtitle: string;
  blips: RadarBlip[];
  anomalyCount: number;
  middleYellowCount: number;
  outerHintCount: number;
  outerUnknownCount: number;
  connClean: boolean;
  emojiBar: string;
  cleanQuadrants: RadarQuadrantId[];
}

export interface RadarSummary {
  verdictState: 'coherent' | 'contradiction' | 'leak' | 'unknown';
  grade: RadarGradeInfo;
  headline: string;
  sub: string;
  hardSpoof: boolean;
}

export interface RadarProjection {
  channels: RadarChannel[];
  summary: RadarSummary;
}

export interface IdentityProjectionInput {
  present: boolean;
  ipType: IPUsageKind;
  usageLabel: string;
  ipOrigin?: IPOrigin;
  humanRatio?: number;
  humanTier?: HumanTrafficTier;
  flags: string[];
  isICloudRelay?: boolean;
  blacklist: string[];
  fraudScore: number;
  fraudScoreAvailable: boolean;
}

export const GRADE_HEX: Record<RadarGrade, string> = {
  SS: '#4ade80',
  S: '#4ade80',
  A: '#4ade80',
  B: '#fbbf24',
  C: '#f87171',
  D: '#f87171',
  '?': '#94a3b8',
};

export const GRADE_RGB: Record<RadarGrade, string> = {
  SS: '74, 222, 128',
  S: '74, 222, 128',
  A: '74, 222, 128',
  B: '251, 191, 36',
  C: '248, 113, 113',
  D: '248, 113, 113',
  '?': '148, 163, 184',
};

export function gradeHex(grade: RadarGrade): string {
  return GRADE_HEX[grade];
}

export function classifyHumanTraffic(
  ipType: IPUsageKind,
  humanRatio?: number,
): HumanTrafficTier | undefined {
  if (typeof humanRatio !== 'number' || !Number.isFinite(humanRatio)) return undefined;
  if ((ipType === 'hosting' || ipType === 'datacenter') && humanRatio < 10) return 'high_auto_cloud';
  if (humanRatio >= 60) return 'high_human';
  return 'neutral';
}

export function hasRealFraudScore(intel?: IPIntel, identity?: IdentityAnalysis): boolean {
  if (identity?.fraud_score_known || intel?.fraud_score_known) return true;
  if ((identity?.fraud_score ?? 0) > 0 || (intel?.fraud_score ?? 0) > 0) return true;
  return false;
}

function dnsIsSuspected(dns: ScanAnalysis['privacy']['dns']): boolean {
  if (dns.assessment?.policy_version === DNS_POLICY_VERSION) {
    return dns.assessment.state === 'suspected';
  }
  return dns.status === 'danger';
}

function dnsIsUncertain(dns: ScanAnalysis['privacy']['dns']): boolean {
  if (dns.assessment?.policy_version === DNS_POLICY_VERSION) {
    return dns.assessment.state === 'unknown' || dns.assessment.state === 'unobserved';
  }
  return dns.status === 'blocked' || dns.status === 'unknown';
}

export function projectRadar(opts: {
  analysis: ScanAnalysis;
  intel?: IPIntel;
  identity: IdentityProjectionInput;
  scenario: ScanScenario;
  locale: Locale;
}): RadarProjection {
  const { analysis: a, intel, identity, scenario, locale } = opts;
  const fullMessages = getMessages(locale);
  const m = fullMessages.home;
  const ch = m.channels;
  const gr = m.grade;
  const bl = gr.blips;
  const isDaily = scenario === 'daily';

  const isICloudRelay = Boolean(identity.isICloudRelay);
  const humanTier =
    identity.humanTier ??
    (isICloudRelay ? undefined : classifyHumanTraffic(identity.ipType, identity.humanRatio));
  const highAutoCloud = humanTier === 'high_auto_cloud';

  const blips: RadarBlip[] = [];
  const pushBlip = (
    id: string,
    quadrant: RadarQuadrantId,
    label: string,
    ring: RadarBlip['ring'],
  ) => {
    blips.push({ id, quadrant, label, ring });
  };

  // ---------------------------------------------------------------------------
  // 1. Exit & Link (BL: 90°~180°) — Exit type + RTT/MTU connection traits
  // ---------------------------------------------------------------------------
  const isRelayExit = identity.present && isICloudRelay;
  const isDc = identity.present && !isRelayExit && a.identity.verdict === 'datacenter_fail';
  const isGray = identity.present && !isRelayExit && a.identity.verdict === 'gray_unknown';

  let d1State: ChannelState = 'coherent';
  if (!identity.present) {
    d1State = isDaily ? 'exempt' : 'unknown';
  } else if (isDaily) {
    d1State = 'exempt';
  } else if (isRelayExit || isDc) {
    d1State = 'contradiction';
  } else if (isGray) {
    d1State = 'unknown';
  }

  if (isRelayExit) {
    pushBlip('icloud_relay', 'BL', bl.icloudRelay, isDaily ? 'outer_hint' : 'middle');
  } else if (isDc) {
    pushBlip('datacenter', 'BL', bl.datacenter, isDaily ? 'outer_hint' : 'middle');
  } else if (isGray && !isDaily) {
    pushBlip('exit_unknown', 'BL', bl.exitUnknown, 'outer_unknown');
  }

  // Connection traits (RTT / MTU) — Strict outer hint only; never downgrades S
  const rawRttChars =
    a.rtt && a.rtt.status !== 'unavailable' ? (a.rtt.characteristics ?? []) : [];
  const normalizedRttChars: ConnectionCharacteristic[] = (() => {
    const filtered = rawRttChars.filter((c) => c !== 'low_mtu' && c !== 'pppoe');
    if (filtered.length > 0) return filtered;
    return rawRttChars.length > 0 ? ['no_obvious_anomalies'] : [];
  })();

  const hasTunnelChar = normalizedRttChars.includes('suspected_tunneling');
  const hasRelayChar = normalizedRttChars.includes('suspected_proxy_relay');
  const connClean =
    !hasTunnelChar &&
    !hasRelayChar &&
    normalizedRttChars.includes('no_obvious_anomalies');

  if (!isDaily) {
    if (hasTunnelChar && hasRelayChar) {
      pushBlip('conn_proxy_vpn', 'BL', bl.suspectedProxyVpn, 'outer_hint');
    } else if (hasRelayChar) {
      pushBlip('conn_proxy', 'BL', bl.suspectedProxy, 'outer_hint');
    } else if (hasTunnelChar) {
      pushBlip('conn_vpn', 'BL', bl.suspectedVpn, 'outer_hint');
    }

    const origin = identity.ipOrigin ?? intel?.ip_origin;
    if (
      identity.present &&
      (origin?.status === 'broadcast' || origin?.status === 'cloud_region')
    ) {
      pushBlip('broadcast_ip', 'BL', bl.broadcastIp, 'outer_hint');
    }
  }

  // ---------------------------------------------------------------------------
  // 2. IP Reputation (TR: 270°~360°) — Blocklists, Proxy/Tor flags, Fraud, Bot ASN
  //    (Open port probing intentionally excluded per site principles)
  // ---------------------------------------------------------------------------
  let d2State: ChannelState = 'coherent';
  const isMobile = Boolean(
    intel?.is_mobile ||
      intel?.usage_type === 'cellular' ||
      identity.ipType === 'cellular' ||
      identity.ipType === 'mobile',
  );
  const blCount = identity.blacklist.length;
  const hasProxyOrTor =
    identity.flags.length > 0 ||
    Boolean(
      intel?.is_vpn ||
        intel?.is_proxy ||
        intel?.is_residential_proxy ||
        intel?.is_tor ||
        (!isICloudRelay && (intel?.is_relay || intel?.is_anonymous)) ||
        a.identity.is_vpn ||
        a.identity.is_proxy ||
        a.identity.is_tor ||
        a.identity.is_tor_exit,
    );
  const blIsRed = blCount > 0 && !isMobile && (blCount >= 2 || !isDaily);
  const blIsYellow = blCount > 0 && !blIsRed;
  const effectiveFraud = Math.max(identity.fraudScore, a.identity.fraud_score ?? 0, intel?.fraud_score ?? 0);
  const fraudWarn = identity.fraudScoreAvailable && effectiveFraud > 50;

  if (!identity.present) {
    d2State = 'unknown';
  } else {
    if (blIsRed) {
      pushBlip('blacklist', 'TR', bl.blacklist, 'inner');
    } else if (blIsYellow) {
      pushBlip('blacklist', 'TR', bl.blacklist, 'middle');
    }

    if (hasProxyOrTor) {
      pushBlip('proxy_flag', 'TR', bl.proxyFlag, 'inner');
    }

    if (fraudWarn) {
      pushBlip('fraud_score', 'TR', bl.fraudScore, 'middle');
    }

    if (highAutoCloud && !isDaily) {
      pushBlip('bot_traffic', 'TR', bl.botTraffic, 'middle');
    }

    if (blIsRed || hasProxyOrTor) {
      d2State = 'leak';
    } else if (blIsYellow || fraudWarn || (highAutoCloud && !isDaily)) {
      d2State = 'contradiction';
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Leaks (TL: 180°~270°) — WebRTC, DNS, IPv6
  // ---------------------------------------------------------------------------
  const pv = a.privacy;
  let leakCount = 0;
  let leakUnknownCount = 0;

  if (pv.webrtc.status === 'danger') {
    leakCount++;
    pushBlip('webrtc', 'TL', bl.webrtc, 'inner');
  } else if (pv.webrtc.status === 'warning') {
    leakUnknownCount++;
    pushBlip('webrtc', 'TL', bl.webrtc, 'outer_unknown');
  }

  if (dnsIsSuspected(pv.dns)) {
    leakCount++;
    pushBlip('dns', 'TL', bl.dns, 'inner');
  } else if (dnsIsUncertain(pv.dns)) {
    leakUnknownCount++;
    pushBlip('dns', 'TL', bl.dns, 'outer_unknown');
  }

  if (pv.ipv6.status === 'danger') {
    leakCount++;
    pushBlip('ipv6', 'TL', bl.ipv6, 'inner');
  } else if (pv.ipv6.status === 'unknown') {
    leakUnknownCount++;
    pushBlip('ipv6', 'TL', bl.ipv6, 'outer_unknown');
  }

  const d3State: ChannelState =
    leakCount > 0 ? 'leak' : leakUnknownCount > 0 ? 'unknown' : 'coherent';

  // ---------------------------------------------------------------------------
  // 4. Browser Environment (BR: 0°~90°) — Locale (smart-merged), GPU, FP, Auto
  // ---------------------------------------------------------------------------
  const fp = a.fingerprint;
  const auto = a.automation;
  const gpuMismatch = fp.webgl.status === 'mismatch';
  const hardSpoof = Boolean(auto.webdriver_detected || gpuMismatch);
  const softHook = Boolean(fp.canvas.is_hooked || fp.audio.is_hooked);
  const autoSuspicious = !auto.webdriver_detected && auto.overall_status === 'suspicious';
  const tzUnknown = ['unknown', '-', ''].includes(a.consistency.timezone.expected);
  const tzFail = !tzUnknown && !a.consistency.timezone.passed;
  const langUnknown =
    !a.consistency.language.ip_country ||
    ['unknown', '-', 'LOCAL', ''].includes(a.consistency.language.ip_country);
  const langFail = !langUnknown && !a.consistency.language.passed;

  if (!isDaily) {
    if (tzFail && langFail) {
      pushBlip('tz_lang', 'BR', bl.tzLang, 'middle');
    } else if (tzFail) {
      pushBlip('timezone', 'BR', bl.timezone, 'middle');
    } else if (langFail) {
      pushBlip('language', 'BR', bl.language, 'middle');
    } else if (tzUnknown && identity.present) {
      pushBlip('timezone', 'BR', bl.timezone, 'outer_unknown');
    }
  }

  if (gpuMismatch) {
    pushBlip('gpu', 'BR', bl.gpu, 'inner');
  }
  if (softHook && !isDaily) {
    pushBlip('fingerprint', 'BR', bl.fingerprint, 'middle');
  }
  if (auto.webdriver_detected) {
    pushBlip('automation', 'BR', bl.automation, 'inner');
  } else if (autoSuspicious && !isDaily) {
    pushBlip('automation', 'BR', bl.automation, 'middle');
  }

  let d4State: ChannelState = 'coherent';
  if (hardSpoof) {
    d4State = 'leak';
  } else if (isDaily) {
    d4State = 'scoped_pass';
  } else if (tzFail || langFail || softHook || autoSuspicious) {
    d4State = 'contradiction';
  } else if (tzUnknown) {
    d4State = 'unknown';
  }

  const channels: RadarChannel[] = [
    { key: 'exit_class', state: d1State },
    { key: 'exit_reputation', state: d2State },
    { key: 'leak', state: d3State },
    { key: 'browser', state: d4State },
  ];

  // ---------------------------------------------------------------------------
  // Pure Color-Tier Grade Engine (? -> D -> C -> B -> A -> S -> SS)
  //   - Daily mode caps at S
  //   - Unmeasured RTT caps at S (never downgrades S to A)
  // ---------------------------------------------------------------------------
  const innerRedCount = blips.filter((b) => b.ring === 'inner').length;
  const middleYellowCount = blips.filter((b) => b.ring === 'middle').length;
  const outerHintCount = blips.filter((b) => b.ring === 'outer_hint').length;
  const outerUnknownCount = blips.filter((b) => b.ring === 'outer_unknown').length;
  const anomalyCount = innerRedCount + middleYellowCount;
  const coreExitFailed = !identity.present;

  let grade: RadarGrade;
  if (coreExitFailed || outerUnknownCount >= 3) {
    grade = '?';
  } else if (innerRedCount >= 2) {
    grade = 'D';
  } else if (innerRedCount === 1) {
    grade = 'C';
  } else if (middleYellowCount >= 1) {
    grade = 'B';
  } else if (outerUnknownCount >= 1) {
    grade = 'A';
  } else if (isDaily || outerHintCount >= 1 || !connClean) {
    grade = 'S';
  } else {
    grade = 'SS';
  }

  const gradeTitle = grade === '?' ? gr.titles.unknown : gr.titles[grade];
  const gradeSubtitle =
    grade === '?'
      ? outerUnknownCount > 0
        ? gr.radarSub.limitedCount(outerUnknownCount)
        : gr.radarSub.limitedExit
      : `${gr.radarSub.anomalies(anomalyCount)}${outerHintCount > 0 ? gr.radarSub.hintSuffix(outerHintCount) : ''}${outerUnknownCount > 0 ? gr.radarSub.unknownSuffix(outerUnknownCount) : ''}`;

  // Clockwise 4-quadrant Wordle emoji summary (TL -> TR -> BR -> BL)
  const quadrantOrder: RadarQuadrantId[] = ['TL', 'TR', 'BR', 'BL'];
  const emojiBar = quadrantOrder
    .map((qid) => {
      if (coreExitFailed && (qid === 'BL' || qid === 'TR')) return '⚪';
      const qBlips = blips.filter((b) => b.quadrant === qid);
      if (qBlips.some((b) => b.ring === 'inner')) return '🔴';
      if (qBlips.some((b) => b.ring === 'middle')) return '🟡';
      if (qBlips.some((b) => b.ring === 'outer_unknown')) return '⚪';
      if (qBlips.some((b) => b.ring === 'outer_hint')) return '🔵';
      return '🟢';
    })
    .join('');

  // Quadrants with zero blips and fully measured inputs (exit core present; Strict BL also needs RTT traits)
  const cleanQuadrants = quadrantOrder.filter((qid) => {
    if (coreExitFailed && (qid === 'BL' || qid === 'TR')) return false;
    if (qid === 'BL' && !isDaily && !connClean) return false;
    return !blips.some((b) => b.quadrant === qid);
  });

  // ---------------------------------------------------------------------------
  // Summary & Editorial Headlines (DiagnosisCard)
  // ---------------------------------------------------------------------------
  const hasLeak = channels.some((c) => c.state === 'leak');
  const hasContradiction = channels.some((c) => c.state === 'contradiction');
  const unknownChannelCount = channels.filter((c) => c.state === 'unknown').length;

  let verdictState: RadarSummary['verdictState'] = 'coherent';
  if (grade === '?') verdictState = 'unknown';
  else if (hasLeak) verdictState = 'leak';
  else if (hasContradiction) verdictState = 'contradiction';
  else if (unknownChannelCount >= 2) verdictState = 'unknown';

  const sm = ch.summary;
  const sp = sm.parts;
  let headline = m.verdict.coherent.headline;
  let sub = isDaily ? m.verdict.coherent.subDaily : m.verdict.coherent.subStrict;

  const leakedItems: string[] = [];
  if (pv.webrtc.status === 'danger') leakedItems.push(bl.webrtc);
  if (dnsIsSuspected(pv.dns)) leakedItems.push(bl.dns);
  if (pv.ipv6.status === 'danger') leakedItems.push(bl.ipv6);
  const leaksText = joinConjunction(leakedItems, locale);

  const torFlagLabel = fullMessages.common.privacyFlags.tor;
  const hasTorFlag = Boolean(
    intel?.is_tor ||
      a.identity.is_tor ||
      a.identity.is_tor_exit ||
      identity.flags.includes(torFlagLabel),
  );
  const hasNonTorProxyFlag = Boolean(
    intel?.is_vpn ||
      intel?.is_proxy ||
      intel?.is_residential_proxy ||
      (!isICloudRelay && (intel?.is_relay || intel?.is_anonymous)) ||
      a.identity.is_vpn ||
      a.identity.is_proxy ||
      identity.flags.some((flag) => flag !== torFlagLabel),
  );

  const repIssueItems: string[] = [];
  if (blIsRed || blIsYellow) repIssueItems.push(sp.blocklist);
  if (hasNonTorProxyFlag) repIssueItems.push(sp.proxyFlag);
  if (hasTorFlag) repIssueItems.push(sp.torExit);
  if (fraudWarn) repIssueItems.push(sp.fraudScore);
  const repIssuesText = joinConjunction(repIssueItems, locale);

  if (grade === '?') {
    headline = m.verdict.unknown.headline;
    sub = m.verdict.unknown.sub;
  } else if (leakCount > 0) {
    headline = sm.leakHeadline;
    const hasRepFlags = d2State === 'leak' || blIsYellow || fraudWarn;
    sub =
      hasRepFlags && repIssuesText
        ? sm.leakSubDirty(leaksText, leakedItems.length, repIssuesText)
        : sm.leakSub(leaksText, leakedItems.length);
  } else if (d2State === 'leak') {
    headline = sm.reputationHeadline;
    const isRes = a.identity.verdict === 'residential_pass' && identity.ipType !== 'unknown';
    const exitLabel =
      m.diagnosis.cleanChecks.exitLabels[identity.ipType] ?? m.diagnosis.cleanChecks.exitLabels.unknown;
    sub = isRes
      ? sm.reputationSubResidential(exitLabel, repIssuesText)
      : sm.reputationSubDefault(repIssuesText);
  } else if (hardSpoof) {
    headline = sm.spoofHeadline;
    sub =
      auto.webdriver_detected && gpuMismatch
        ? sm.spoofSubBoth
        : auto.webdriver_detected
          ? sm.spoofSubWebdriver
          : sm.spoofSubGpu;
  } else if (verdictState === 'contradiction') {
    if (
      (blIsYellow || fraudWarn) &&
      d1State !== 'contradiction' &&
      d4State !== 'contradiction'
    ) {
      headline = sm.reputationCautionHeadline;
      const cautionItems: string[] = [];
      if (blIsYellow) {
        cautionItems.push(isMobile ? sp.cautionBlocklistMobile : sp.cautionBlocklistSingle);
      }
      if (fraudWarn) cautionItems.push(sp.cautionFraud);
      sub = sm.reputationCautionSub(cautionItems.join(sp.cautionJoin));
    } else {
      headline = sm.mismatchHeadline;
      const mismatchItems: string[] = [];
      if (d1State === 'contradiction') {
        if (isRelayExit) mismatchItems.push(sp.icloudRelay);
        else if (isDc) mismatchItems.push(sp.datacenter);
      }
      if (d2State === 'contradiction') {
        if (blIsYellow) mismatchItems.push(sp.blocklist);
        if (fraudWarn) mismatchItems.push(sp.fraudScore);
        if (highAutoCloud && !isDaily) mismatchItems.push(sp.lowHumanAsn);
      }
      if (d4State === 'contradiction') {
        if (tzFail && langFail) mismatchItems.push(sp.tzLangMismatch);
        else if (tzFail) mismatchItems.push(sp.tzMismatch);
        else if (langFail) mismatchItems.push(sp.langMismatch);
        if (softHook) mismatchItems.push(sp.fpModified);
        else if (autoSuspicious) mismatchItems.push(sp.apiModified);
      }
      sub = mismatchItems.length > 0 ? sm.mismatchSub(joinList(mismatchItems, locale)) : sm.mismatchSubFallback;
    }
  } else if (verdictState === 'unknown') {
    headline = m.verdict.unknown.headline;
    sub = m.verdict.unknown.sub;
  } else if (highAutoCloud && !isDaily) {
    sub = sm.cloudSub;
  } else if (!isDaily) {
    if (grade === 'A') {
      sub = m.verdict.coherent.subPartial;
    } else if (grade === 'S') {
      const hasConnHint = blips.some((b) => b.id.startsWith('conn_'));
      const hasBroadcastHint = blips.some((b) => b.id === 'broadcast_ip');
      if (hasConnHint && hasBroadcastHint) {
        sub = m.verdict.coherent.subConnAndBroadcastHint;
      } else if (hasConnHint) {
        sub = m.verdict.coherent.subConnHint;
      } else if (hasBroadcastHint) {
        sub = m.verdict.coherent.subBroadcastHint;
      } else {
        sub = m.verdict.coherent.subConnUnknown;
      }
    }
  }

  return {
    channels,
    summary: {
      verdictState,
      grade: {
        grade,
        title: gradeTitle,
        subtitle: gradeSubtitle,
        blips,
        anomalyCount,
        middleYellowCount,
        outerHintCount,
        outerUnknownCount,
        connClean,
        emojiBar,
        cleanQuadrants,
      },
      headline,
      sub,
      hardSpoof,
    },
  };
}

export function channelStateVar(state: ChannelState): string {
  switch (state) {
    case 'coherent':
    case 'scoped_pass':
      return 'var(--sig)';
    case 'contradiction':
      return 'var(--warn)';
    case 'leak':
      return 'var(--leak)';
    case 'exempt':
      return 'var(--slate-500)';
    default:
      return 'var(--unknown)';
  }
}

export function channelStateSoft(state: ChannelState): string {
  switch (state) {
    case 'coherent':
    case 'scoped_pass':
      return 'var(--sig-soft)';
    case 'contradiction':
      return 'var(--warn-soft)';
    case 'leak':
      return 'var(--leak-soft)';
    case 'exempt':
      return 'transparent';
    default:
      return 'var(--unknown-soft)';
  }
}
