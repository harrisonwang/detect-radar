import {
  formatTimezoneZone,
  getMessages,
  languageName,
  localePath,
  type Locale,
} from '../i18n';
import type { AllCollectorResults } from './collectors/types';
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
  const tzUnknown = ['unknown', '-', ''].includes(tz.expected);
  const langUnknown =
    !lang.ip_country ||
    ['unknown', '-', 'LOCAL', ''].includes(lang.ip_country) ||
    (lang.expected?.length ?? 0) === 0;
  const tzBrowser = formatTimezoneZone(tz.browser, locale);
  const tzExpected = formatTimezoneZone(tz.expected, locale);
  const langBrowser = languageName(lang.browser, locale);
  const matchedExpected =
    lang.passed && lang.browser
      ? (lang.expected || []).find((exp) => {
          const b = lang.browser.toLowerCase();
          const e = exp.toLowerCase();
          return b === e || b.startsWith(`${e}-`);
        })
      : undefined;
  const langExpected = languageName(matchedExpected || (lang.expected || [])[0] || '', locale);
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
      compare: {
        browser: langBrowser,
        ip: langExpected,
      },
    },
  ];
}

export function leakRows(
  a: ScanAnalysis,
  exit: DNSExit | null,
  locale: Locale,
  collectors: AllCollectorResults,
  hasDualStack = false,
  ipv6Carrier?: string,
  ipv6Reason?: IPv6VerdictReason,
): ReadoutRow[] {
  const r = getMessages(locale).home.readout;
  const pv = a.privacy;
  const exitIP = exit?.ip ?? '';
  const webrtcState: SignalState =
    pv.webrtc.status === 'safe' || pv.webrtc.status === 'blocked'
      ? 'coherent'
      : pv.webrtc.status === 'danger'
        ? 'leak'
        : 'unknown';
  const dnsState = dnsVerdictState(pv.dns);
  const ipv6State: SignalState =
    pv.ipv6.status === 'danger'
      ? 'leak'
      : pv.ipv6.status === 'unknown'
        ? 'unknown'
        : 'coherent';

  const rtcData = collectors.leaks.webrtc?.data;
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
      if (rtcData && (rtcData.public_ips?.length ?? 0) === 0) {
        return (rtcData.local_ips?.length ?? 0) > 0 ? r.webrtcLocalOnly : r.webrtcNoPublic;
      }
      return r.webrtcMatch;
    }
    return r.webrtcUnknown;
  })();

  const dnsValue = (() => {
    const reason = pv.dns.assessment?.reason;
    const carrier = compactCarrier(pv.dns.assessment?.networks ?? [], locale);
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
      if (reason === 'public-or-hosting-only') return r.dnsClearPublic;
      return r.dnsClearSameNet;
    }
    if (dnsState === 'unobserved') return r.dnsUnobserved;
    return r.dnsUnknown;
  })();

  const exitIsV6 = Boolean(exitIP && isIPv6Address(exitIP));
  const effectiveV6 = pv.ipv6.address || (exitIsV6 ? exitIP : '');
  const ipv6Kind: NonNullable<ReadoutRow['meta']>['ipv6Kind'] =
    pv.ipv6.status === 'danger'
      ? 'leaked'
      : pv.ipv6.status === 'unknown'
        ? 'unknown'
        : !effectiveV6 || (pv.ipv6.status === 'disabled' && !exitIsV6)
          ? 'none'
          : hasDualStack
            ? 'dual-stack'
            : exitIsV6 && sameIP(effectiveV6, exitIP)
              ? 'matches-exit'
              : 'dual-stack';

  const cleanV6Carrier = ipv6Carrier ? dnsProvider(ipv6Carrier) : '';
  const ipv6Value =
    ipv6Kind === 'leaked'
      ? cleanV6Carrier
        ? r.ipv6LeakCarrier(cleanV6Carrier)
        : r.ipv6Leak
      : ipv6Kind === 'unknown'
        ? r.ipv6Unknown
        : ipv6Kind === 'none'
          ? r.ipv6None
          : ipv6Kind === 'matches-exit'
            ? r.ipv6Only
            : ipv6Reason === 'overseas-split'
              ? r.ipv6DualSplit
              : ipv6Reason === 'domestic-dual' || ipv6Reason === 'matched-dual'
                ? r.ipv6DualMatched
                : r.ipv6Dual;

  return [
    {
      key: 'webrtc',
      label: 'WebRTC',
      value: webrtcValue,
      state: webrtcState,
      href: localePath('/webrtc-leak-test/', locale),
    },
    {
      key: 'dns',
      label: 'DNS',
      value: dnsValue,
      state: dnsState === 'suspected' ? 'leak' : dnsState === 'clear' ? 'coherent' : 'unknown',
      href: localePath('/dns-leak-test/', locale),
      meta: { dnsVerdict: pv.dns.assessment },
    },
    {
      key: 'ipv6',
      label: 'IPv6',
      value: ipv6Value,
      state: ipv6State,
      href: localePath('/ipv6-leak-test/', locale),
      meta: { ipv6Kind, ipv6Carrier: ipv6Kind === 'leaked' ? cleanV6Carrier || undefined : undefined },
    },
  ];
}

export function environmentRows(
  a: ScanAnalysis,
  c: AllCollectorResults,
  scenario: ScanScenario,
  locale: Locale,
): ReadoutRow[] {
  const r = getMessages(locale).home.readout;
  const fp = a.fingerprint;
  const nav = c.environment.navigator?.data;
  const daily = scenario === 'daily';
  const canvasValue = fp.canvas.is_hooked
    ? r.fpHooked
    : fp.canvas.status === 'noise'
      ? r.fpNoise
      : fp.canvas.status === 'native'
        ? r.fpNormal
        : r.fpUnknown;
  const audioValue = fp.audio.is_hooked
    ? r.fpHooked
    : fp.audio.status === 'native'
      ? r.fpNormal
      : r.fpUnknown;
  const autoValue = a.automation.webdriver_detected
    ? r.autoDetected
    : a.automation.overall_status === 'suspicious'
      ? (a.automation.hooked_methods?.length ?? 0) > 0
        ? r.autoHooked
        : r.autoSuspicious
      : r.autoNone;
  return [
    {
      key: 'webgl',
      label: r.gpu,
      value:
        fp.webgl.status === 'mismatch'
          ? r.gpuMismatch
          : fp.webgl.status === 'match'
            ? r.gpuMatch
            : r.gpuUnknown,
      state:
        fp.webgl.status === 'mismatch'
          ? 'leak'
          : fp.webgl.status === 'match'
            ? 'coherent'
            : 'unknown',
    },
    {
      key: 'canvas',
      label: r.canvas,
      value: canvasValue,
      state: fp.canvas.is_hooked
        ? daily
          ? 'unknown'
          : 'contradiction'
        : fp.canvas.status === 'unknown'
          ? 'unknown'
          : 'coherent',
    },
    {
      key: 'audio',
      label: r.audio,
      value: audioValue,
      state: fp.audio.is_hooked
        ? daily
          ? 'unknown'
          : 'contradiction'
        : fp.audio.status === 'unknown'
          ? 'unknown'
          : 'coherent',
    },
    {
      key: 'automation',
      label: r.automation,
      value: autoValue,
      state: a.automation.webdriver_detected
        ? 'leak'
        : a.automation.overall_status === 'suspicious'
          ? daily
            ? 'unknown'
            : 'contradiction'
          : 'coherent',
    },
    {
      key: 'hardware',
      label: r.hardware,
      value: r.hardwareValue(
        nav?.hardwareConcurrency ?? '?',
        nav?.deviceMemory ?? '?',
        nav?.maxTouchPoints ?? 0,
      ),
      state: 'unknown',
    },
  ];
}

export function browserSummaryRows(
  a: ScanAnalysis,
  c: AllCollectorResults,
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
  if (daily) {
    localeState = tzUnknown || tzFail || langFail ? 'unknown' : 'coherent';
  } else if (tzFail && langFail) {
    localeState = 'contradiction';
    localeValue = r.localeBothMismatch;
  } else if (tzFail) {
    localeState = 'contradiction';
    localeValue = r.localeTzMismatch(tzBrowser, tzExpected);
  } else if (langFail) {
    localeState = 'contradiction';
    localeValue = r.localeLangMismatch(langBrowser, langExpected);
  } else if (tzUnknown) {
    localeState = 'unknown';
    localeValue = r.localeIpTzUnknown;
  }

  const fp = a.fingerprint;
  const nav = c.environment.navigator?.data;
  const hwShort = nav
    ? r.hardwareShort(nav.hardwareConcurrency ?? '?', nav.deviceMemory ?? '?')
    : '';

  let hwState: SignalState = 'coherent';
  let hwValue = r.hardwareFpNormal(hwShort || undefined);
  if (fp.webgl.status === 'mismatch') {
    hwState = 'leak';
    hwValue = r.hardwareFpGpuMismatch;
  } else if (fp.canvas.is_hooked || fp.audio.is_hooked) {
    const which = [fp.canvas.is_hooked && 'Canvas', fp.audio.is_hooked && 'Audio']
      .filter(Boolean)
      .join(' / ');
    hwState = daily ? 'unknown' : 'contradiction';
    hwValue = r.hardwareFpHooked(which);
  } else if (fp.canvas.status === 'noise') {
    hwState = 'coherent';
    hwValue = r.hardwareFpNoise;
  } else if (fp.webgl.status === 'unknown') {
    hwState = 'unknown';
    hwValue = r.hardwareFpGpuUnknown;
  }

  const autoState: SignalState = a.automation.webdriver_detected
    ? 'leak'
    : a.automation.overall_status === 'suspicious'
      ? daily
        ? 'unknown'
        : 'contradiction'
      : 'coherent';
  const autoValue = a.automation.webdriver_detected
    ? r.autoDetected
    : a.automation.overall_status === 'suspicious'
      ? (a.automation.hooked_methods?.length ?? 0) > 0
        ? r.autoHooked
        : r.autoSuspicious
      : r.autoNone;

  return [
    { key: 'locale', label: r.localeLabel, value: localeValue, state: localeState },
    { key: 'hardware-fp', label: r.hardwareFpLabel, value: hwValue, state: hwState },
    { key: 'automation', label: r.automation, value: autoValue, state: autoState },
  ];
}
