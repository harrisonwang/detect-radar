import {
  formatTimezoneZone,
  getMessages,
  languageName,
  localePath,
  type Locale,
} from '../i18n';
import type { NormalizedReportCollectors } from './apiNormalize';
import { dnsProvider } from './dnsPresentation';
import { isIPv6Address, sameIP } from './ip';
import type { IPv6VerdictReason } from './ipv6Check';
import { dnsVerdictState, webrtcLeakKind, type ReadoutRow, type SignalState } from './reportTypes';
import type { DNSExit, ScanAnalysis, ScanScenario } from './types';

function compactCarrier(names: string[], locale: Locale): string {
  const cleaned = names.map((n) => dnsProvider(n)).filter(Boolean);
  if (cleaned.length === 0) return '';
  if (cleaned.length === 1) return cleaned[0];
  return getMessages(locale).common.listMoreSuffix(cleaned[0]);
}

function resolveLocaleDisplay(a: ScanAnalysis, locale: Locale) {
  const tz = a.consistency.timezone;
  const lang = a.consistency.language;
  const expectedList = lang.expected || [];
  const tzUnknown = ['unknown', '-', ''].includes(tz.expected);
  const langUnknown =
    !lang.ip_country ||
    ['unknown', '-', 'LOCAL', ''].includes(lang.ip_country) ||
    expectedList.length === 0;
  const tzBrowser = formatTimezoneZone(tz.browser, locale);
  const tzExpected = formatTimezoneZone(tz.expected, locale);
  const langBrowser = languageName(lang.browser, locale);
  const matchedExpected =
    lang.passed && lang.browser
      ? expectedList.find((exp) => {
          const b = lang.browser.toLowerCase();
          const e = exp.toLowerCase();
          return b === e || b.startsWith(`${e}-`);
        })
      : undefined;
  const langExpected = languageName(matchedExpected || expectedList[0] || '', locale);
  return { tz, lang, tzUnknown, langUnknown, tzBrowser, tzExpected, langBrowser, langExpected };
}

export function consistencyRows(
  a: ScanAnalysis,
  scenario: ScanScenario,
  locale: Locale,
): ReadoutRow[] {
  const r = getMessages(locale).home.readout;
  const { tz, lang, tzUnknown, langUnknown, tzBrowser, tzExpected, langBrowser, langExpected } =
    resolveLocaleDisplay(a, locale);
  const daily = scenario === 'daily';
  return [
    {
      key: 'timezone',
      label: r.timezone,
      value: `${tzBrowser} ↔ ${tzExpected}`,
      state: tzUnknown ? 'unknown' : tz.passed ? 'coherent' : daily ? 'unknown' : 'contradiction',
      compare: { browser: tzBrowser, ip: tzExpected },
    },
    {
      key: 'language',
      label: r.language,
      value: `${langBrowser} ↔ ${langExpected}`,
      state: langUnknown ? 'unknown' : lang.passed ? 'coherent' : daily ? 'unknown' : 'contradiction',
      compare: { browser: langBrowser, ip: langExpected },
    },
  ];
}

export function leakRows(
  a: ScanAnalysis,
  exit: DNSExit | null,
  locale: Locale,
  normCol: NormalizedReportCollectors,
  hasDualStack = false,
  ipv6Carrier?: string,
  ipv6Reason?: IPv6VerdictReason,
): ReadoutRow[] {
  const r = getMessages(locale).home.readout;
  const pv = a.privacy;
  const exitIP = exit ? exit.ip : '';
  const webrtcState: SignalState =
    pv.webrtc.status === 'safe' || pv.webrtc.status === 'blocked'
      ? 'coherent'
      : pv.webrtc.status === 'danger'
        ? 'leak'
        : 'unknown';
  const dnsState = dnsVerdictState(pv.dns);
  const ipv6State: SignalState =
    pv.ipv6.status === 'danger' ? 'leak' : pv.ipv6.status === 'unknown' ? 'unknown' : 'coherent';

  const webrtcValue = (() => {
    if (pv.webrtc.status === 'danger') {
      if (pv.webrtc.reason === 'reverse-split') return r.webrtcReverseSplit;
      const leakKind = webrtcLeakKind(pv.webrtc.leaked_types);
      if (leakKind === 'local') return r.webrtcLeakLocal;
      if (leakKind === 'bypass' || leakKind === 'both') return r.webrtcLeakBypass;
      return r.webrtcLeak;
    }
    if (pv.webrtc.status === 'blocked') return r.webrtcNoPublic;
    if (pv.webrtc.status === 'safe') {
      if (pv.webrtc.reason === 'same-prefix') return r.webrtcSamePrefix;
      if (pv.webrtc.reason === 'dual-stack' || pv.webrtc.reason === 'same-network') {
        return r.webrtcSameNetwork;
      }
      if (pv.webrtc.reason === 'matches-exit') return r.webrtcMatch;
      if (normCol.webrtcPublicIps.length === 0) {
        return normCol.webrtcLocalIps.length > 0 ? r.webrtcLocalOnly : r.webrtcNoPublic;
      }
      return r.webrtcMatch;
    }
    return r.webrtcUnknown;
  })();

  const dnsAssessment = pv.dns.assessment;
  const dnsValue = (() => {
    const reason = dnsAssessment ? dnsAssessment.reason : '';
    const carrier = compactCarrier(dnsAssessment && dnsAssessment.networks ? dnsAssessment.networks : [], locale);
    if (dnsState === 'suspected') {
      if (reason === 'ecs-cross-region-isp' || reason === 'ecs-proxy-isp-bypass') {
        return carrier ? r.dnsLeakEcsCarrier(carrier) : r.dnsLeakEcs;
      }
      if (reason === 'proxy-isp-bypass') {
        return carrier ? r.dnsLeakProxyCarrier(carrier) : r.dnsLeakProxy;
      }
      return carrier ? r.dnsLeakCarrier(carrier) : r.dnsLeakCrossRegion;
    }
    if (dnsState === 'clear') {
      return reason === 'public-or-hosting-only' ? r.dnsClearPublic : r.dnsClearSameNet;
    }
    return dnsState === 'unobserved' ? r.dnsUnobserved : r.dnsUnknown;
  })();

  const exitIsV6 = Boolean(exitIP && isIPv6Address(exitIP));
  const effectiveV6 = pv.ipv6.address || (exitIsV6 ? exitIP : '');
  const resolveIPv6Kind = (): NonNullable<ReadoutRow['meta']>['ipv6Kind'] => {
    if (pv.ipv6.status === 'danger') return 'leaked';
    if (pv.ipv6.status === 'unknown') return 'unknown';
    if (!effectiveV6 || (pv.ipv6.status === 'disabled' && !exitIsV6)) return 'none';
    if (hasDualStack) return 'dual-stack';
    if (exitIsV6 && sameIP(effectiveV6, exitIP)) return 'matches-exit';
    return 'dual-stack';
  };
  const ipv6Kind = resolveIPv6Kind();

  const cleanV6Carrier = ipv6Carrier ? dnsProvider(ipv6Carrier) : '';
  const resolveIPv6Value = (): string => {
    switch (ipv6Kind) {
      case 'leaked':
        return cleanV6Carrier ? r.ipv6LeakCarrier(cleanV6Carrier) : r.ipv6Leak;
      case 'unknown':
        return r.ipv6Unknown;
      case 'none':
        return r.ipv6None;
      case 'matches-exit':
        return r.ipv6Only;
      default:
        if (ipv6Reason === 'overseas-split') return r.ipv6DualSplit;
        if (ipv6Reason === 'domestic-dual' || ipv6Reason === 'matched-dual') return r.ipv6DualMatched;
        return r.ipv6Dual;
    }
  };
  const ipv6Value = resolveIPv6Value();

  return [
    { key: 'webrtc', label: 'WebRTC', value: webrtcValue, state: webrtcState, href: localePath('/webrtc-leak-test/', locale) },
    {
      key: 'dns', label: 'DNS', value: dnsValue,
      state: dnsState === 'suspected' ? 'leak' : dnsState === 'clear' ? 'coherent' : 'unknown',
      href: localePath('/dns-leak-test/', locale),
      meta: { dnsVerdict: dnsAssessment },
    },
    {
      key: 'ipv6', label: 'IPv6', value: ipv6Value, state: ipv6State,
      href: localePath('/ipv6-leak-test/', locale),
      meta: { ipv6Kind, ipv6Carrier: ipv6Kind === 'leaked' && cleanV6Carrier ? cleanV6Carrier : undefined },
    },
  ];
}

export function environmentRows(
  a: ScanAnalysis,
  normCol: NormalizedReportCollectors,
  scenario: ScanScenario,
  locale: Locale,
): ReadoutRow[] {
  const r = getMessages(locale).home.readout;
  const fp = a.fingerprint;
  const hw = normCol.hardware;
  const daily = scenario === 'daily';
  const canvasValue = fp.canvas.is_hooked ? r.fpHooked : fp.canvas.status === 'noise' ? r.fpNoise : fp.canvas.status === 'native' ? r.fpNormal : r.fpUnknown;
  const audioValue = fp.audio.is_hooked ? r.fpHooked : fp.audio.status === 'native' ? r.fpNormal : r.fpUnknown;
  const hasHooks = (a.automation.hooked_methods || []).length > 0;
  const autoValue = a.automation.webdriver_detected
    ? r.autoDetected
    : a.automation.overall_status === 'suspicious'
      ? (hasHooks ? r.autoHooked : r.autoSuspicious)
      : r.autoNone;
  return [
    {
      key: 'webgl', label: r.gpu,
      value: fp.webgl.status === 'mismatch' ? r.gpuMismatch : fp.webgl.status === 'match' ? r.gpuMatch : r.gpuUnknown,
      state: fp.webgl.status === 'mismatch' ? 'leak' : fp.webgl.status === 'match' ? 'coherent' : 'unknown',
    },
    {
      key: 'canvas', label: r.canvas, value: canvasValue,
      state: fp.canvas.is_hooked ? (daily ? 'unknown' : 'contradiction') : fp.canvas.status === 'unknown' ? 'unknown' : 'coherent',
    },
    {
      key: 'audio', label: r.audio, value: audioValue,
      state: fp.audio.is_hooked ? (daily ? 'unknown' : 'contradiction') : fp.audio.status === 'unknown' ? 'unknown' : 'coherent',
    },
    {
      key: 'automation', label: r.automation, value: autoValue,
      state: a.automation.webdriver_detected ? 'leak' : a.automation.overall_status === 'suspicious' ? (daily ? 'unknown' : 'contradiction') : 'coherent',
    },
    {
      key: 'hardware', label: r.hardware,
      value: r.hardwareValue(hw ? hw.cores : '?', hw ? hw.memory : '?', hw ? hw.touchPoints : 0),
      state: 'unknown',
    },
  ];
}

export function browserSummaryRows(
  a: ScanAnalysis,
  normCol: NormalizedReportCollectors,
  scenario: ScanScenario,
  locale: Locale,
): ReadoutRow[] {
  const r = getMessages(locale).home.readout;
  const daily = scenario === 'daily';
  const { tz, lang, tzUnknown, langUnknown, tzBrowser, tzExpected, langBrowser, langExpected } =
    resolveLocaleDisplay(a, locale);
  const tzFail = !tzUnknown && !tz.passed;
  const langFail = !langUnknown && !lang.passed;

  let localeState: SignalState = 'coherent';
  let localeValue = `${tzBrowser} · ${langBrowser}`;
  if (daily) localeState = tzUnknown || tzFail || langFail ? 'unknown' : 'coherent';
  else if (tzFail && langFail) { localeState = 'contradiction'; localeValue = r.localeBothMismatch; }
  else if (tzFail) { localeState = 'contradiction'; localeValue = r.localeTzMismatch(tzBrowser, tzExpected); }
  else if (langFail) { localeState = 'contradiction'; localeValue = r.localeLangMismatch(langBrowser, langExpected); }
  else if (tzUnknown) { localeState = 'unknown'; localeValue = r.localeIpTzUnknown; }

  const fp = a.fingerprint;
  const hw = normCol.hardware;
  const hwShort = hw ? r.hardwareShort(hw.cores, hw.memory) : '';

  let hwState: SignalState = 'coherent';
  let hwValue = r.hardwareFpNormal(hwShort || undefined);
  if (fp.webgl.status === 'mismatch') { hwState = 'leak'; hwValue = r.hardwareFpGpuMismatch; }
  else if (fp.canvas.is_hooked || fp.audio.is_hooked) {
    const which = [fp.canvas.is_hooked && 'Canvas', fp.audio.is_hooked && 'Audio'].filter(Boolean).join(' / ');
    hwState = daily ? 'unknown' : 'contradiction';
    hwValue = r.hardwareFpHooked(which);
  } else if (fp.canvas.status === 'noise') { hwState = 'coherent'; hwValue = r.hardwareFpNoise; }
  else if (fp.webgl.status === 'unknown') { hwState = 'unknown'; hwValue = r.hardwareFpGpuUnknown; }

  const hasHooks = (a.automation.hooked_methods || []).length > 0;
  const autoState: SignalState = a.automation.webdriver_detected
    ? 'leak'
    : a.automation.overall_status === 'suspicious'
      ? (daily ? 'unknown' : 'contradiction')
      : 'coherent';
  const autoValue = a.automation.webdriver_detected
    ? r.autoDetected
    : a.automation.overall_status === 'suspicious'
      ? (hasHooks ? r.autoHooked : r.autoSuspicious)
      : r.autoNone;

  return [
    { key: 'locale', label: r.localeLabel, value: localeValue, state: localeState },
    { key: 'hardware-fp', label: r.hardwareFpLabel, value: hwValue, state: hwState },
    { key: 'automation', label: r.automation, value: autoValue, state: autoState },
  ];
}
