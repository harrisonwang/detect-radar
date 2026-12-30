import { getMessages, type Locale } from '../i18n';
import { emptyNormalizedIPIntel, normalizeIPIntel } from './apiNormalize';
import { DNS_POLICY_VERSION } from './dnsPresentation';
import { buildRadarHeadline } from './radarHeadline';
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

interface RadarGradeInfo {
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

interface RadarProjection {
  channels: RadarChannel[];
  summary: RadarSummary;
}

interface IdentityProjectionInput {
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
  if (identity && (identity.fraud_score_known || (identity.fraud_score || 0) > 0)) return true;
  if (intel && (intel.fraud_score_known || (intel.fraud_score || 0) > 0)) return true;
  return false;
}

function dnsStateOf(dns: ScanAnalysis['privacy']['dns']): 'suspected' | 'uncertain' | 'clear' {
  const assessment = dns.assessment;
  if (assessment && assessment.policy_version === DNS_POLICY_VERSION) {
    if (assessment.state === 'suspected') return 'suspected';
    if (assessment.state === 'unknown' || assessment.state === 'unobserved') return 'uncertain';
    return 'clear';
  }
  if (dns.status === 'danger') return 'suspected';
  if (dns.status === 'blocked' || dns.status === 'unknown') return 'uncertain';
  return 'clear';
}

export function projectRadar(opts: {
  analysis: ScanAnalysis;
  intel?: IPIntel;
  identity: IdentityProjectionInput;
  scenario: ScanScenario;
  locale: Locale;
}): RadarProjection {
  const { analysis: a, identity, scenario, locale } = opts;
  const srcIntel = opts.intel ? normalizeIPIntel(opts.intel) : emptyNormalizedIPIntel();
  const fullMessages = getMessages(locale);
  const gr = fullMessages.home.grade;
  const bl = gr.blips;
  const isDaily = scenario === 'daily';

  const isICloudRelay = Boolean(identity.isICloudRelay);
  const humanTier =
    identity.humanTier ||
    (isICloudRelay ? undefined : classifyHumanTraffic(identity.ipType, identity.humanRatio));
  const highAutoCloud = humanTier === 'high_auto_cloud';

  const blips: RadarBlip[] = [];
  const pushBlip = (id: string, quadrant: RadarQuadrantId, label: string, ring: RadarBlip['ring']) => {
    blips.push({ id, quadrant, label, ring });
  };

  // 1. Exit & Link (BL)
  const isRelayExit = identity.present && isICloudRelay;
  const isDc = identity.present && !isRelayExit && a.identity.verdict === 'datacenter_fail';
  const isGray = identity.present && !isRelayExit && a.identity.verdict === 'gray_unknown';

  let d1State: ChannelState = 'coherent';
  if (!identity.present) d1State = isDaily ? 'exempt' : 'unknown';
  else if (isDaily) d1State = 'exempt';
  else if (isRelayExit || isDc) d1State = 'contradiction';
  else if (isGray) d1State = 'unknown';

  if (isRelayExit) pushBlip('icloud_relay', 'BL', bl.icloudRelay, isDaily ? 'outer_hint' : 'middle');
  else if (isDc) pushBlip('datacenter', 'BL', bl.datacenter, isDaily ? 'outer_hint' : 'middle');
  else if (isGray && !isDaily) pushBlip('exit_unknown', 'BL', bl.exitUnknown, 'outer_unknown');

  const rawRttChars = a.rtt && a.rtt.status !== 'unavailable' ? (a.rtt.characteristics || []) : [];
  const filteredRtt = rawRttChars.filter((c) => c !== 'low_mtu' && c !== 'pppoe');
  const normalizedRttChars: ConnectionCharacteristic[] =
    filteredRtt.length > 0 ? filteredRtt : rawRttChars.length > 0 ? ['no_obvious_anomalies'] : [];
  const hasTunnelChar = normalizedRttChars.includes('suspected_tunneling');
  const hasRelayChar = normalizedRttChars.includes('suspected_proxy_relay');
  const connClean = !hasTunnelChar && !hasRelayChar && normalizedRttChars.includes('no_obvious_anomalies');

  if (!isDaily) {
    if (hasTunnelChar && hasRelayChar) pushBlip('conn_proxy_vpn', 'BL', bl.suspectedProxyVpn, 'outer_hint');
    else if (hasRelayChar) pushBlip('conn_proxy', 'BL', bl.suspectedProxy, 'outer_hint');
    else if (hasTunnelChar) pushBlip('conn_vpn', 'BL', bl.suspectedVpn, 'outer_hint');

    const origin = identity.ipOrigin || srcIntel.ip_origin;
    if (identity.present && origin && (origin.status === 'broadcast' || origin.status === 'cloud_region')) {
      pushBlip('broadcast_ip', 'BL', bl.broadcastIp, 'outer_hint');
    }
  }

  // 2. IP Reputation (TR)
  let d2State: ChannelState = 'coherent';
  const isMobile = Boolean(
    srcIntel.is_mobile || srcIntel.usage_type === 'cellular' ||
      identity.ipType === 'cellular' || identity.ipType === 'mobile',
  );
  const blCount = identity.blacklist.length;
  const torFlagLabel = fullMessages.common.privacyFlags.tor;
  const hasTorFlag = Boolean(
    srcIntel.is_tor || a.identity.is_tor || a.identity.is_tor_exit || identity.flags.includes(torFlagLabel),
  );
  const hasNonTorProxyFlag = Boolean(
    srcIntel.is_vpn || srcIntel.is_proxy || srcIntel.is_residential_proxy ||
      (!isICloudRelay && (srcIntel.is_relay || srcIntel.is_anonymous)) ||
      a.identity.is_vpn || a.identity.is_proxy || identity.flags.some((flag) => flag !== torFlagLabel),
  );
  const hasProxyOrTor = identity.flags.length > 0 || hasTorFlag || hasNonTorProxyFlag;
  const blIsRed = blCount > 0 && !isMobile && (blCount >= 2 || !isDaily);
  const blIsYellow = blCount > 0 && !blIsRed;
  const effectiveFraud = Math.max(identity.fraudScore, a.identity.fraud_score || 0, srcIntel.fraud_score);
  const fraudWarn = identity.fraudScoreAvailable && effectiveFraud > 50;

  if (!identity.present) {
    d2State = 'unknown';
  } else {
    if (blIsRed) pushBlip('blacklist', 'TR', bl.blacklist, 'inner');
    else if (blIsYellow) pushBlip('blacklist', 'TR', bl.blacklist, 'middle');
    if (hasProxyOrTor) pushBlip('proxy_flag', 'TR', bl.proxyFlag, 'inner');
    if (fraudWarn) pushBlip('fraud_score', 'TR', bl.fraudScore, 'middle');
    if (highAutoCloud && !isDaily) pushBlip('bot_traffic', 'TR', bl.botTraffic, 'middle');

    if (blIsRed || hasProxyOrTor) d2State = 'leak';
    else if (blIsYellow || fraudWarn || (highAutoCloud && !isDaily)) d2State = 'contradiction';
  }

  // 3. Leaks (TL)
  const pv = a.privacy;
  let leakCount = 0;
  let leakUnknownCount = 0;
  const leakedItems: string[] = [];

  if (pv.webrtc.status === 'danger') {
    leakCount++;
    leakedItems.push(bl.webrtc);
    pushBlip('webrtc', 'TL', bl.webrtc, 'inner');
  } else if (pv.webrtc.status === 'warning') {
    leakUnknownCount++;
    pushBlip('webrtc', 'TL', bl.webrtc, 'outer_unknown');
  }

  const dState = dnsStateOf(pv.dns);
  if (dState === 'suspected') {
    leakCount++;
    leakedItems.push(bl.dns);
    pushBlip('dns', 'TL', bl.dns, 'inner');
  } else if (dState === 'uncertain') {
    leakUnknownCount++;
    pushBlip('dns', 'TL', bl.dns, 'outer_unknown');
  }

  if (pv.ipv6.status === 'danger') {
    leakCount++;
    leakedItems.push(bl.ipv6);
    pushBlip('ipv6', 'TL', bl.ipv6, 'inner');
  } else if (pv.ipv6.status === 'unknown') {
    leakUnknownCount++;
    pushBlip('ipv6', 'TL', bl.ipv6, 'outer_unknown');
  }

  const d3State: ChannelState = leakCount > 0 ? 'leak' : leakUnknownCount > 0 ? 'unknown' : 'coherent';

  // 4. Browser Environment (BR)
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
    if (tzFail && langFail) pushBlip('tz_lang', 'BR', bl.tzLang, 'middle');
    else if (tzFail) pushBlip('timezone', 'BR', bl.timezone, 'middle');
    else if (langFail) pushBlip('language', 'BR', bl.language, 'middle');
    else if (tzUnknown && identity.present) pushBlip('timezone', 'BR', bl.timezone, 'outer_unknown');
  }
  if (gpuMismatch) pushBlip('gpu', 'BR', bl.gpu, 'inner');
  if (softHook && !isDaily) pushBlip('fingerprint', 'BR', bl.fingerprint, 'middle');
  if (auto.webdriver_detected) pushBlip('automation', 'BR', bl.automation, 'inner');
  else if (autoSuspicious && !isDaily) pushBlip('automation', 'BR', bl.automation, 'middle');

  let d4State: ChannelState = 'coherent';
  if (hardSpoof) d4State = 'leak';
  else if (isDaily) d4State = 'scoped_pass';
  else if (tzFail || langFail || softHook || autoSuspicious) d4State = 'contradiction';
  else if (tzUnknown) d4State = 'unknown';

  const channels: RadarChannel[] = [
    { key: 'exit_class', state: d1State },
    { key: 'exit_reputation', state: d2State },
    { key: 'leak', state: d3State },
    { key: 'browser', state: d4State },
  ];

  // Pure Color-Tier Grade Engine
  const innerRedCount = blips.filter((b) => b.ring === 'inner').length;
  const middleYellowCount = blips.filter((b) => b.ring === 'middle').length;
  const outerHintCount = blips.filter((b) => b.ring === 'outer_hint').length;
  const outerUnknownCount = blips.filter((b) => b.ring === 'outer_unknown').length;
  const anomalyCount = innerRedCount + middleYellowCount;
  const coreExitFailed = !identity.present;

  let grade: RadarGrade;
  if (coreExitFailed || outerUnknownCount >= 3) grade = '?';
  else if (innerRedCount >= 2) grade = 'D';
  else if (innerRedCount === 1) grade = 'C';
  else if (middleYellowCount >= 1) grade = 'B';
  else if (outerUnknownCount >= 1) grade = 'A';
  else if (isDaily || outerHintCount >= 1 || !connClean) grade = 'S';
  else grade = 'SS';

  const gradeTitle = grade === '?' ? gr.titles.unknown : gr.titles[grade];
  const gradeSubtitle =
    grade === '?'
      ? outerUnknownCount > 0
        ? gr.radarSub.limitedCount(outerUnknownCount)
        : gr.radarSub.limitedExit
      : `${gr.radarSub.anomalies(anomalyCount)}${outerHintCount > 0 ? gr.radarSub.hintSuffix(outerHintCount) : ''}${outerUnknownCount > 0 ? gr.radarSub.unknownSuffix(outerUnknownCount) : ''}`;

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

  const cleanQuadrants = quadrantOrder.filter((qid) => {
    if (coreExitFailed && (qid === 'BL' || qid === 'TR')) return false;
    if (qid === 'BL' && !isDaily && !connClean) return false;
    return !blips.some((b) => b.quadrant === qid);
  });

  const hasLeak = channels.some((c) => c.state === 'leak');
  const hasContradiction = channels.some((c) => c.state === 'contradiction');
  const unknownChannelCount = channels.filter((c) => c.state === 'unknown').length;
  let verdictState: RadarSummary['verdictState'] = 'coherent';
  if (grade === '?') verdictState = 'unknown';
  else if (hasLeak) verdictState = 'leak';
  else if (hasContradiction) verdictState = 'contradiction';
  else if (unknownChannelCount >= 2) verdictState = 'unknown';

  const { headline, sub } = buildRadarHeadline({
    locale, isDaily, grade, verdictState,
    channels: { d1: d1State, d2: d2State, d4: d4State },
    blips, analysis: a, ipType: identity.ipType, isICloudRelay,
    hasTorFlag, hasNonTorProxyFlag, leakCount, leakedItems,
    blIsRed, blIsYellow, fraudWarn, isMobile, highAutoCloud,
    hardSpoof, softHook, autoSuspicious, tzFail, langFail, isDc, isRelayExit,
  });

  return {
    channels,
    summary: {
      verdictState,
      grade: {
        grade, title: gradeTitle, subtitle: gradeSubtitle, blips, anomalyCount,
        middleYellowCount, outerHintCount, outerUnknownCount, connClean, emojiBar, cleanQuadrants,
      },
      headline, sub, hardSpoof,
    },
  };
}
