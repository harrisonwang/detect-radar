import { countryName, getMessages, type Locale } from '../i18n';
import {
  emptyNormalizedIPIntel,
  normalizeIPIntel,
  normalizeReportCollectors,
  normalizeScanResponse,
  type NormalizedIPIntel,
} from './apiNormalize';
import type { AllCollectorResults } from './collectors/types';
import { browserExit, dnsProvider } from './dnsPresentation';
import { canonicalIP, isIPv6Address, sameIP } from './ip';
import { maskIP } from './ipDisplay';
import { evaluateIPv6, type StackExit } from './ipv6Check';
import { classifyHumanTraffic, hasRealFraudScore, projectRadar } from './radarProjection';
import { buildFindings } from './reportFindings';
import { browserSummaryRows, consistencyRows, environmentRows, leakRows } from './reportRows';
import {
  stateSoft,
  stateVar,
  type Finding,
  type IdentityReadout,
  type ReadoutRow,
  type ReportModel,
  type RTTReadout,
  type Severity,
  type SignalState,
} from './reportTypes';
import {
  USAGE_KIND,
  type ConnectionCharacteristic,
  type IdentityAnalysis,
  type ScanAnalysis,
  type ScanResponse,
  type ScanScenario,
} from './types';

export {
  stateSoft,
  stateVar,
  type Finding,
  type IdentityReadout,
  type ReadoutRow,
  type ReportModel,
  type RTTReadout,
  type Severity,
  type SignalState,
};

function normalizeHumanRatio(v?: number): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  return Math.max(0, Math.min(100, v));
}

function posNum(x?: number): number | undefined {
  return typeof x === 'number' && x > 0 ? x : undefined;
}

function buildIdentity(
  a: IdentityAnalysis,
  intel: NormalizedIPIntel | undefined,
  locale: Locale,
): IdentityReadout {
  const m = getMessages(locale);
  const src = intel ? intel : emptyNormalizedIPIntel();
  const hasIntel = Boolean(intel && intel.ip);
  const rawCountry = src.country;
  const present = Boolean(
    hasIntel &&
      rawCountry.toUpperCase() !== 'LOCAL' &&
      !(a.verdict === 'gray_unknown' && !rawCountry && !src.asn && !src.org),
  );
  const isICloudRelay =
    src.relay_provider === 'icloud_private_relay' || a.relay_provider === 'icloud_private_relay';
  let exitTag: IdentityReadout['exitTag'];
  if (isICloudRelay) exitTag = { kind: 'icloud_private_relay' };
  else if (src.is_warp) exitTag = { kind: 'warp' };
  else if (src.is_cdn) exitTag = { kind: 'cdn' };
  else if (src.isp_class === 'dual_isp' || src.isp_class === 'single_isp') {
    exitTag = { kind: src.isp_class, asnType: src.asn_type, companyType: src.company_type };
  }
  const flags: string[] = [];
  if (src.is_vpn || a.is_vpn) flags.push(m.common.privacyFlags.vpn);
  if (src.is_residential_proxy) flags.push(m.common.privacyFlags.residentialProxy);
  else if (src.is_proxy || a.is_proxy) flags.push(m.common.privacyFlags.proxy);
  if (src.is_tor || a.is_tor || a.is_tor_exit) flags.push(m.common.privacyFlags.tor);
  if (src.is_relay && !isICloudRelay) flags.push(m.common.privacyFlags.relay);
  if (src.is_anonymous && !isICloudRelay) flags.push(m.common.privacyFlags.anonymous);

  const primaryPlace = src.city || src.region;
  const countryPlace =
    rawCountry && rawCountry.toUpperCase() !== 'LOCAL' && rawCountry !== '-'
      ? countryName(rawCountry, locale)
      : src.country_name || rawCountry;
  const geoParts: string[] = [];
  if (primaryPlace && primaryPlace !== '-') geoParts.push(primaryPlace);
  if (countryPlace && countryPlace !== '-' && countryPlace.toLowerCase() !== primaryPlace.toLowerCase()) {
    geoParts.push(countryPlace);
  }
  const ipType: IdentityReadout['ipType'] = isICloudRelay ? 'relay' : (a.ip_type || 'unknown');
  const humanRatio = normalizeHumanRatio(src.human_ratio !== undefined ? src.human_ratio : a.human_ratio);
  const humanTier = isICloudRelay ? undefined : classifyHumanTraffic(ipType, humanRatio);
  const fraudScore = Math.max(a.fraud_score || 0, src.fraud_score);
  const fraudScoreAvailable = hasRealFraudScore(intel, a);

  return {
    ip: src.ip,
    masked: maskIP(src.ip),
    geo: geoParts.join(' · ') || m.common.unknownLocation,
    countryCode: /^[A-Za-z]{2}$/.test(rawCountry) ? rawCountry.toUpperCase() : '',
    ipOrigin: src.ip_origin,
    asn: src.asn || '—',
    org: dnsProvider(src.isp) || dnsProvider(src.org) || '—',
    ipType,
    status: 'ready',
    usageLabel: m.common.usageType[ipType] || ipType,
    confidence: src.confidence,
    tier: src.tier,
    method: src.detect_method,
    humanRatio,
    humanTier,
    flags,
    isICloudRelay,
    exitTag,
    fraudScore,
    fraudScoreAvailable,
    blacklist: a.blacklist_hits || [],
    present,
  };
}

function intelToStackExit(intel: NormalizedIPIntel | undefined): StackExit | null {
  if (!intel || !intel.ip || intel.country === 'LOCAL') return null;
  const base = browserExit(intel);
  const isHosting =
    intel.is_hosting ||
    intel.usage_type === USAGE_KIND.HOSTING ||
    base.type === USAGE_KIND.HOSTING;
  return {
    ...base,
    region: intel.region || undefined,
    countryName: intel.country_name || undefined,
    city: intel.city || undefined,
    isHosting,
    usageType: intel.usage_type || undefined,
  };
}

function buildRTT(a: ScanAnalysis): RTTReadout | undefined {
  const r = a.rtt;
  if (!r || r.status === 'unavailable') return undefined;
  const deltaMS =
    typeof r.delta_min_ms === 'number' && Number.isFinite(r.delta_min_ms)
      ? Math.max(0, r.delta_min_ms)
      : undefined;
  const clientMinMS = posNum(r.client_min_ms);
  const serverTCPMS = posNum(r.server_tcp_min_ms) || posNum(r.server_tcp_ms);
  const estMTU = posNum(r.est_mtu);
  const ipVersion = r.ip_version === 4 || r.ip_version === 6 ? r.ip_version : undefined;
  if (clientMinMS === undefined && serverTCPMS === undefined && estMTU === undefined) return undefined;
  const characteristics: ConnectionCharacteristic[] =
    Array.isArray(r.characteristics) && r.characteristics.length > 0 ? r.characteristics : ['inconclusive'];
  return {
    clientMinMS,
    serverTCPMS,
    deltaMS,
    jitterMS: posNum(r.client_jitter_ms),
    peerMSS: posNum(r.peer_mss),
    estMTU,
    serverMTU: posNum(r.server_mtu),
    mtuClamped: r.mtu_clamped === true ? true : undefined,
    ipVersion,
    characteristics,
  };
}

export function buildReport(
  rawResp: ScanResponse,
  collectors: AllCollectorResults,
  locale: Locale = 'zh-CN',
): ReportModel {
  const resp = normalizeScanResponse(rawResp);
  const normCol = normalizeReportCollectors(collectors);
  const a = resp.analysis;
  const scenario: ScanScenario = resp.scenario === 'daily' ? 'daily' : 'strict';
  const intel = resp.server_data.ip_intel ? normalizeIPIntel(resp.server_data.ip_intel) : undefined;
  const identity = buildIdentity(a.identity, intel, locale);
  const primaryIp = canonicalIP(identity.ip);
  const primaryIsV6 = isIPv6Address(primaryIp);
  const observedV4 = !primaryIsV6 ? primaryIp : canonicalIP(normCol.ipv4Address);
  const observedV6 = primaryIsV6 ? primaryIp : canonicalIP(normCol.ipv6Address || a.privacy.ipv6.address);
  if (observedV4 && observedV6 && !sameIP(observedV4, observedV6)) {
    const secIp = primaryIsV6 ? observedV4 : observedV6;
    identity.primaryLeaked = primaryIsV6 && a.privacy.ipv6.status === 'danger';
    identity.secondaryIp = secIp;
    identity.secondaryMasked = maskIP(secIp);
    identity.secondaryFamily = primaryIsV6 ? 'IPv4' : 'IPv6';
    identity.secondaryLeaked = !primaryIsV6 && a.privacy.ipv6.status === 'danger';
    identity.stackPreference = primaryIsV6 ? 'ipv6' : 'ipv4';
  } else if (primaryIsV6 && a.privacy.ipv6.status === 'danger') {
    identity.primaryLeaked = true;
  }

  const exit = intel ? browserExit(intel) : null;
  const projection = projectRadar({ analysis: a, intel, identity, scenario, locale });
  const otherScenario: ScanScenario = scenario === 'strict' ? 'daily' : 'strict';
  const otherProjection = projectRadar({ analysis: a, intel, identity, scenario: otherScenario, locale });
  const findings = buildFindings(a, identity, intel, scenario, locale, normCol.dnsPublicProviders);
  const otherFindings = buildFindings(a, identity, intel, otherScenario, locale, normCol.dnsPublicProviders);
  const nonInfoIds = (list: Finding[]) => list.filter((f) => f.severity !== 'info').map((f) => f.id);
  const stripBlips = (list: typeof projection.summary.grade.blips) =>
    list.map(({ id, quadrant, ring }) => ({ id, quadrant, ring }));
  const modes = {
    [scenario]: {
      grade: projection.summary.grade.grade,
      verdictState: projection.summary.verdictState,
      findingIds: nonInfoIds(findings),
      blips: stripBlips(projection.summary.grade.blips),
    },
    [otherScenario]: {
      grade: otherProjection.summary.grade.grade,
      verdictState: otherProjection.summary.verdictState,
      findingIds: nonInfoIds(otherFindings),
      blips: stripBlips(otherProjection.summary.grade.blips),
    },
  } as ReportModel['modes'];

  const exitStack = intelToStackExit(intel);
  const v4Stack = normCol.v4Exit || (!primaryIsV6 ? exitStack : null);
  const v6Stack = normCol.v6Exit || (primaryIsV6 ? exitStack : null);
  const clientV6Verdict = v4Stack || v6Stack ? evaluateIPv6(v4Stack, v6Stack, locale) : undefined;
  const leakedCarrier =
    (clientV6Verdict && clientV6Verdict.leakedCarrier) ||
    normCol.leakedCarrier ||
    (a.privacy.ipv6.status === 'danger' && v6Stack && v6Stack.network ? v6Stack.network : undefined);
  const ipv6Reason = clientV6Verdict && clientV6Verdict.state === 'clear' ? clientV6Verdict.reason : undefined;

  return {
    scenario,
    verdict: {
      state: projection.summary.verdictState,
      headline: projection.summary.headline,
      sub: projection.summary.sub,
    },
    channels: projection.channels,
    radarSummary: projection.summary,
    modes,
    identity,
    findings,
    consistency: consistencyRows(a, scenario, locale),
    leaks: leakRows(a, exit, locale, normCol, Boolean(identity.secondaryIp), leakedCarrier, ipv6Reason),
    environment: environmentRows(a, normCol, scenario, locale),
    browserSummary: browserSummaryRows(a, normCol, scenario, locale),
    rtt: buildRTT(a),
    meta: {
      scanId: resp.scan_id,
      processedAt: resp.processed_at,
      processingMs: resp.processing_time_ms,
      source: (intel && intel.source) || '—',
      tier: (intel && intel.tier) || '—',
      httpVersion: resp.server_data.http_version || '—',
      detectMethod: (intel && intel.detect_method) || '—',
    },
  };
}
