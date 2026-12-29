import { countryName, getMessages, type Locale } from '../i18n';
import type { AllCollectorResults } from './collectors/types';
import { browserExit, dnsProvider } from './dnsPresentation';
import { canonicalIP, isIPv6Address, sameIP } from './ip';
import { maskIP } from './ipDisplay';
import { evaluateIPv6, type StackExit } from './ipv6Check';
import {
  classifyHumanTraffic,
  hasRealFraudScore,
  projectRadar,
} from './radarProjection';
import { buildFindings } from './reportFindings';
import {
  browserSummaryRows,
  consistencyRows,
  environmentRows,
  leakRows,
} from './reportRows';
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
import type {
  ConnectionCharacteristic,
  IdentityAnalysis,
  IPIntel,
  ScanAnalysis,
  ScanResponse,
  ScanScenario,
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

function buildIdentity(
  a: IdentityAnalysis,
  intel: IPIntel | undefined,
  locale: Locale,
): IdentityReadout {
  const m = getMessages(locale);
  const rawCountry = (intel?.country || '').trim();
  const hasCoreExitMeta = Boolean(
    intel &&
      intel.ip &&
      rawCountry.toUpperCase() !== 'LOCAL' &&
      !(a.verdict === 'gray_unknown' && !rawCountry && !(intel.asn || '').trim() && !(intel.org || '').trim()),
  );
  const present = hasCoreExitMeta;
  const isICloudRelay = Boolean(
    intel?.relay_provider === 'icloud_private_relay' || a.relay_provider === 'icloud_private_relay',
  );
  const exitTag: IdentityReadout['exitTag'] = isICloudRelay
    ? { kind: 'icloud_relay' }
    : intel?.is_warp
      ? { kind: 'warp' }
      : intel?.is_cdn
        ? { kind: 'cdn' }
        : intel?.isp_class === 'dual_isp' || intel?.isp_class === 'single_isp'
          ? { kind: intel.isp_class, asnType: intel.asn_type, companyType: intel.company_type }
          : undefined;
  const flags: string[] = [];
  if (intel?.is_vpn || a.is_vpn) flags.push(m.common.privacyFlags.vpn);
  if (intel?.is_residential_proxy) flags.push(m.common.privacyFlags.residentialProxy);
  else if (intel?.is_proxy || a.is_proxy) flags.push(m.common.privacyFlags.proxy);
  if (intel?.is_tor || a.is_tor || a.is_tor_exit) flags.push(m.common.privacyFlags.tor);
  if (intel?.is_relay && !isICloudRelay) flags.push(m.common.privacyFlags.relay);
  if (intel?.is_anonymous && !isICloudRelay) flags.push(m.common.privacyFlags.anonymous);

  const primaryPlace = (intel?.city || intel?.region || '').trim();
  const countryPlace =
    rawCountry && rawCountry.toUpperCase() !== 'LOCAL' && rawCountry !== '-'
      ? countryName(rawCountry, locale)
      : (intel?.country_name || rawCountry).trim();
  const geoParts: string[] = [];
  if (primaryPlace && primaryPlace !== '-') geoParts.push(primaryPlace);
  if (
    countryPlace &&
    countryPlace !== '-' &&
    countryPlace.toLowerCase() !== primaryPlace.toLowerCase()
  ) {
    geoParts.push(countryPlace);
  }
  const ipType: IdentityReadout['ipType'] = isICloudRelay ? 'relay' : (a.ip_type ?? 'unknown');
  const humanRatio = normalizeHumanRatio(intel?.human_ratio ?? a.human_ratio);
  const humanTier = isICloudRelay ? undefined : classifyHumanTraffic(ipType, humanRatio);
  const fraudScore = Math.max(a.fraud_score ?? 0, intel?.fraud_score ?? 0);
  const fraudScoreAvailable = hasRealFraudScore(intel, a);

  return {
    ip: intel?.ip || '',
    masked: maskIP(intel?.ip || ''),
    geo: geoParts.join(' · ') || m.common.unknownLocation,
    countryCode: /^[A-Za-z]{2}$/.test(rawCountry) ? rawCountry.toUpperCase() : '',
    ipOrigin: intel?.ip_origin,
    asn: intel?.asn || '—',
    org: dnsProvider(intel?.isp ?? '') || dnsProvider(intel?.org ?? '') || '—',
    ipType,
    status: 'ready',
    usageLabel: m.common.usageType[ipType] ?? ipType,
    confidence: intel?.confidence,
    tier: intel?.tier,
    method: intel?.detect_method,
    humanRatio,
    humanTier,
    flags,
    isICloudRelay,
    exitTag,
    fraudScore,
    fraudScoreAvailable,
    blacklist: a.blacklist_hits ?? [],
    present,
  };
}

function intelToStackExit(intel: IPIntel | undefined): StackExit | null {
  if (!intel || !intel.ip || intel.country === 'LOCAL') return null;
  const base = browserExit(intel);
  const isHosting = Boolean(
    intel.is_hosting ||
      intel.usage_type === 'hosting' ||
      intel.usage_type_raw === 'datacenter' ||
      base.type === 'hosting',
  );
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
  const pos = (x?: number) => (typeof x === 'number' && x > 0 ? x : undefined);
  const deltaMS =
    typeof r.delta_min_ms === 'number' && Number.isFinite(r.delta_min_ms)
      ? r.delta_min_ms <= 0
        ? 0
        : r.delta_min_ms
      : undefined;
  const clientMinMS = pos(r.client_min_ms);
  const serverTCPMS = pos(r.server_tcp_min_ms) ?? pos(r.server_tcp_ms);
  const peerMSS = pos(r.peer_mss);
  const estMTU = pos(r.est_mtu);
  const ipVersion = r.ip_version === 4 || r.ip_version === 6 ? r.ip_version : undefined;
  if (clientMinMS == null && serverTCPMS == null && estMTU == null) return undefined;
  const characteristics: ConnectionCharacteristic[] =
    Array.isArray(r.characteristics) && r.characteristics.length > 0
      ? r.characteristics
      : ['inconclusive'];
  return {
    clientMinMS,
    serverTCPMS,
    deltaMS,
    jitterMS: pos(r.client_jitter_ms),
    peerMSS,
    estMTU,
    serverMTU: pos(r.server_mtu),
    mtuClamped: r.mtu_clamped === true ? true : undefined,
    ipVersion,
    characteristics,
  };
}

export function buildReport(
  resp: ScanResponse,
  collectors: AllCollectorResults,
  locale: Locale = 'zh-CN',
): ReportModel {
  const a = resp.analysis;
  const scenario: ScanScenario = resp.scenario === 'daily' ? 'daily' : 'strict';
  const identity = buildIdentity(a.identity, resp.server_data.ip_intel, locale);
  const primaryIp = canonicalIP(identity.ip);
  const primaryIsV6 = isIPv6Address(primaryIp);
  const collectorIpv6 = collectors.leaks.ipv6?.data;
  const observedV4 = !primaryIsV6 ? primaryIp : canonicalIP(collectorIpv6?.ipv4_address);
  const observedV6 = primaryIsV6
    ? primaryIp
    : canonicalIP(collectorIpv6?.ipv6_address || a.privacy.ipv6.address);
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
  const exit = resp.server_data.ip_intel ? browserExit(resp.server_data.ip_intel) : null;
  const projection = projectRadar({
    analysis: a,
    intel: resp.server_data.ip_intel,
    identity,
    scenario,
    locale,
  });
  const otherScenario: ScanScenario = scenario === 'strict' ? 'daily' : 'strict';
  const otherProjection = projectRadar({
    analysis: a,
    intel: resp.server_data.ip_intel,
    identity,
    scenario: otherScenario,
    locale,
  });
  const dnsPublicProviders = collectors?.leaks?.dns?.data?.public_providers ?? [];
  const findings = buildFindings(a, identity, resp.server_data.ip_intel, scenario, locale, dnsPublicProviders);
  const otherFindings = buildFindings(a, identity, resp.server_data.ip_intel, otherScenario, locale, dnsPublicProviders);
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
  const verdict = {
    state: projection.summary.verdictState,
    headline: projection.summary.headline,
    sub: projection.summary.sub,
  };

  const exitStack = intelToStackExit(resp.server_data.ip_intel);
  const v4Stack = collectorIpv6?.v4_exit ?? (!primaryIsV6 ? exitStack : null);
  const v6Stack = collectorIpv6?.v6_exit ?? (primaryIsV6 ? exitStack : null);
  const clientV6Verdict =
    v4Stack || v6Stack ? evaluateIPv6(v4Stack, v6Stack, locale) : undefined;
  const resolvedIPv6Carrier =
    clientV6Verdict?.leakedCarrier ||
    collectorIpv6?.leaked_carrier ||
    (a.privacy.ipv6.status === 'danger' && v6Stack?.network ? v6Stack.network : undefined);
  const resolvedIPv6Reason =
    clientV6Verdict?.state === 'clear' ? clientV6Verdict.reason : undefined;

  return {
    scenario,
    verdict,
    channels: projection.channels,
    radarSummary: projection.summary,
    modes,
    identity,
    findings,
    consistency: consistencyRows(a, scenario, locale),
    leaks: leakRows(
      a,
      exit,
      locale,
      collectors,
      Boolean(identity.secondaryIp),
      resolvedIPv6Carrier,
      resolvedIPv6Reason,
    ),
    environment: environmentRows(a, collectors, scenario, locale),
    browserSummary: browserSummaryRows(a, collectors, scenario, locale),
    rtt: buildRTT(a),
    meta: {
      scanId: resp.scan_id,
      processedAt: resp.processed_at,
      processingMs: resp.processing_time_ms,
      source: resp.server_data.ip_intel?.source || '—',
      tier: resp.server_data.ip_intel?.tier || '—',
      httpVersion: resp.server_data.http_version || '—',
      detectMethod: resp.server_data.ip_intel?.detect_method || '—',
    },
  };
}
