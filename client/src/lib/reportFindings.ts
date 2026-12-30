import {
  countryName,
  formatTimezoneZone,
  getMessages,
  isChineseLocale,
  joinList,
  languageName,
  type Locale,
} from '../i18n';
import { browserExit, dnsProvider, dnsVerdictNote } from './dnsPresentation';
import { isIPv6Address } from './ip';
import {
  dnsVerdictState,
  webrtcLeakKind,
  type Finding,
  type IdentityReadout,
  type Severity,
} from './reportTypes';
import type { IPIntel, ScanAnalysis, ScanScenario } from './types';

export function buildFindings(
  a: ScanAnalysis,
  id: IdentityReadout,
  intel: IPIntel | undefined,
  scenario: ScanScenario,
  locale: Locale,
  dnsPublicProviders: readonly string[] = [],
): Finding[] {
  const f = getMessages(locale).home.findings;
  const F: Finding[] = [];
  const push = (item: Finding) => F.push(item);

  const pv = a.privacy;
  if (pv.webrtc.status === 'danger') {
    const leakedIP = pv.webrtc.leaked_ips[0];
    if (pv.webrtc.reason === 'reverse-split') {
      push({
        id: 'webrtc-leak',
        severity: 'leak',
        title: f.webrtcReverseSplit.title,
        fact: f.webrtcReverseSplit.fact(leakedIP),
        guideHash: '#reverse-split',
      });
    } else {
      const leakKind = webrtcLeakKind(pv.webrtc.leaked_types);
      const isV6 = Boolean(leakedIP && isIPv6Address(leakedIP));
      const fact =
        leakKind === 'local'
          ? isV6
            ? f.webrtcLeak.factLocalIPv6(leakedIP)
            : f.webrtcLeak.factLocal(leakedIP)
          : leakKind === 'bypass'
            ? f.webrtcLeak.factBypass(leakedIP)
            : leakKind === 'both'
              ? f.webrtcLeak.factBoth(leakedIP)
              : f.webrtcLeak.fact(leakedIP);
      push({
        id: 'webrtc-leak',
        severity: 'leak',
        title: f.webrtcLeak.title,
        fact,
      });
    }
  }
  if (dnsVerdictState(pv.dns) === 'suspected') {
    const reason = pv.dns.assessment?.reason;
    const isNonEcsLeak =
      reason === 'cross-region-isp' ||
      reason === 'mainland-carrier' ||
      reason === 'proxy-isp-bypass';
    const suspectNames = (pv.dns.assessment?.networks ?? [])
      .map((x) => dnsProvider(x))
      .filter(Boolean);
    const hasMixedPublic = isNonEcsLeak && dnsPublicProviders.length > 0;
    if (hasMixedPublic) {
      const pubLabel = joinList(dnsPublicProviders.slice(0, 2), locale);
      const ispLabel = suspectNames.length > 0 ? joinList(suspectNames.slice(0, 2), locale) : undefined;
      push({
        id: 'dns-leak',
        severity: 'leak',
        title: f.dnsLeak.title,
        fact: f.dnsLeak.factMixed(pubLabel, ispLabel),
        guideHash: '#mixed-dns',
      });
    } else {
      const dnsExitType = intel
        ? browserExit(intel).type
        : id.flags.length > 0 || id.isICloudRelay
          ? 'proxy'
          : id.ipType === 'hosting' || id.ipType === 'datacenter'
            ? 'hosting'
            : undefined;
      const rawDnsFact = dnsVerdictNote(pv.dns.assessment, 'current', locale, dnsExitType);
      const baseDnsFact = rawDnsFact.replace(/[。.]$/, '') || f.dnsLeak.factFallback;
      const dnsFact = `${baseDnsFact}${f.dnsLeak.actionSuffix}`;
      push({
        id: 'dns-leak',
        severity: 'leak',
        title: f.dnsLeak.title,
        fact: dnsFact,
      });
    }
  }
  if (pv.ipv6.status === 'danger') {
    const ipv6Fact =
      id.primaryLeaked && id.secondaryIp && pv.ipv6.address
        ? f.ipv6Leak.factPrimary(pv.ipv6.address, id.secondaryIp)
        : f.ipv6Leak.fact(pv.ipv6.address);
    push({
      id: 'ipv6-leak',
      severity: 'leak',
      title: f.ipv6Leak.title,
      fact: ipv6Fact,
    });
  }

  if (id.blacklist.length > 0) {
    const isMobile = Boolean(
      intel?.is_mobile ||
        intel?.usage_type === 'cellular' ||
        id.ipType === 'cellular' ||
        id.ipType === 'mobile',
    );
    const blIsYellow = isMobile || (scenario === 'daily' && id.blacklist.length === 1);
    const listText = joinList(id.blacklist, locale);
    push({
      id: 'blacklist',
      severity: blIsYellow ? 'contradiction' : 'leak',
      title: f.blacklist.title,
      fact: isMobile ? f.blacklist.factMobile(listText) : f.blacklist.fact(listText),
    });
  }
  const torFlagLabel = getMessages(locale).common.privacyFlags.tor;
  const proxyFlags = a.identity.is_tor_exit
    ? id.flags.filter((flag) => flag !== torFlagLabel)
    : id.flags;
  if (proxyFlags.length > 0) {
    const joinedFlags = proxyFlags.join(' / ');
    push({
      id: 'proxy-flag',
      severity: 'leak',
      title: f.proxyFlag.title(joinedFlags),
      fact: f.proxyFlag.fact(joinedFlags),
    });
  }
  if (a.identity.is_tor_exit) {
    push({
      id: 'tor-exit',
      severity: 'leak',
      title: f.torExit.title,
      fact: f.torExit.fact,
    });
  }
  if (id.isICloudRelay) {
    push({
      id: 'icloud-relay',
      severity: scenario === 'strict' ? 'caution' : 'info',
      title: f.icloudRelay.title,
      fact: f.icloudRelay.fact,
    });
  }
  if (
    scenario === 'strict' &&
    !id.isICloudRelay &&
    (a.identity.verdict === 'datacenter_fail' || id.ipType === 'hosting' || id.ipType === 'datacenter')
  ) {
    const dcTag =
      id.exitTag?.kind === 'warp'
        ? 'WARP'
        : id.exitTag?.kind === 'cdn'
          ? 'CDN'
          : '';
    const dcOrg = dcTag && id.org && id.org !== '—' ? `${id.org} · ${dcTag}` : id.org;
    push({
      id: 'datacenter',
      severity: 'caution',
      title: f.datacenter.title,
      fact: f.datacenter.fact(dcOrg),
    });
  }
  if (id.fraudScoreAvailable && id.fraudScore > 50) {
    push({
      id: 'fraud-score',
      severity: 'caution',
      title: f.fraudScore.title(id.fraudScore),
      fact: f.fraudScore.fact(id.fraudScore),
    });
  }
  if (
    scenario === 'strict' &&
    id.humanTier === 'high_auto_cloud' &&
    typeof id.humanRatio === 'number'
  ) {
    const ch = getMessages(locale).home.channels;
    const pctStr = Number.isInteger(id.humanRatio) ? String(id.humanRatio) : id.humanRatio.toFixed(1);
    push({
      id: 'high-auto-cloud',
      severity: 'caution',
      title: ch.highAutoCloudTitle,
      fact: ch.highAutoCloudFact(pctStr),
    });
  }

  const tz = a.consistency.timezone;
  const tzUnknown = ['unknown', '-', ''].includes(tz.expected);
  if (scenario === 'strict' && !tzUnknown && !tz.passed) {
    push({
      id: 'tz-mismatch',
      severity: 'contradiction',
      title: f.tzMismatch.title,
      fact: f.tzMismatch.fact(
        formatTimezoneZone(tz.browser, locale),
        formatTimezoneZone(tz.expected, locale),
      ),
    });
  }
  const lang = a.consistency.language;
  const langUnknown =
    !lang.ip_country ||
    ['unknown', '-', 'LOCAL', ''].includes(lang.ip_country) ||
    (lang.expected?.length ?? 0) === 0;
  if (scenario === 'strict' && !langUnknown && !lang.passed) {
    const ipCountryDisplay =
      lang.ip_country && /^[A-Z]{2}$/i.test(lang.ip_country)
        ? countryName(lang.ip_country, locale)
        : lang.ip_country || '?';
    push({
      id: 'lang-mismatch',
      severity: 'contradiction',
      title: f.langMismatch.title,
      fact: f.langMismatch.fact(
        languageName(lang.browser, locale),
        ipCountryDisplay,
        languageName((lang.expected || [])[0] || '', locale),
      ),
    });
  }
  const fp = a.fingerprint;
  if (a.automation.webdriver_detected) {
    push({
      id: 'webdriver',
      severity: 'leak',
      title: f.webdriver.title,
      fact: f.webdriver.fact,
    });
  }
  if (fp.webgl.status === 'mismatch') {
    const mismatchFact =
      fp.webgl.mismatch_code === 'apple_d3d_nvidia'
        ? f.webglMismatch.appleD3dNvidia
        : fp.webgl.mismatch_code === 'ios_angle'
          ? f.webglMismatch.iosAngle
          : isChineseLocale(locale) && fp.webgl.mismatch_reason
            ? fp.webgl.mismatch_reason
            : f.webglMismatch.fallback;
    push({
      id: 'webgl-mismatch',
      severity: 'leak',
      title: f.webglMismatch.title,
      fact: mismatchFact,
    });
  }
  const hasNativeHook = (a.automation.hooked_methods?.length ?? 0) > 0;
  if (scenario === 'strict' && (fp.canvas.is_hooked || fp.audio.is_hooked || hasNativeHook)) {
    const fpWhich = [fp.canvas.is_hooked && 'Canvas', fp.audio.is_hooked && 'Audio']
      .filter(Boolean)
      .join(' / ');
    const hookedMethods = Array.from(
      new Set(
        (a.automation.hooked_methods ?? [])
          .map((item) => item.trim())
          .filter((item) => item && item !== 'anonymous'),
      ),
    ).join(', ');
    push({
      id: 'fp-hooked',
      severity: 'caution',
      title: fpWhich ? f.fpHooked.title(fpWhich) : f.fpHooked.titleNative,
      fact: fpWhich ? f.fpHooked.fact(fpWhich) : f.fpHooked.factNative(hookedMethods || undefined),
    });
  }

  const rank: Record<Severity, number> = {
    leak: 0,
    contradiction: 1,
    caution: 2,
    info: 3,
  };
  return F.sort((x, y) => rank[x.severity] - rank[y.severity]);
}
