import type { RadarQuadrantId } from './radarSolver';

export const BLIP_FINDINGS: Readonly<Record<string, readonly string[]>> = {
  webrtc: ['webrtc-leak'],
  dns: ['dns-leak'],
  ipv6: ['ipv6-leak'],
  blacklist: ['blacklist'],
  proxy_flag: ['proxy-flag', 'tor-exit'],
  fraud_score: ['fraud-score'],
  bot_traffic: ['high-auto-cloud'],
  icloud_relay: ['icloud-relay'],
  datacenter: ['datacenter'],
  tz_lang: ['tz-mismatch', 'lang-mismatch'],
  timezone: ['tz-mismatch'],
  language: ['lang-mismatch'],
  gpu: ['webgl-mismatch'],
  fingerprint: ['fp-hooked'],
  automation: ['webdriver'],
};

export function blipIdsForFinding(findingId: string): string[] {
  return Object.keys(BLIP_FINDINGS).filter((blipId) => BLIP_FINDINGS[blipId].includes(findingId));
}

const BLIP_LABEL_KEYS: Readonly<Record<string, string>> = {
  webrtc: 'webrtc',
  dns: 'dns',
  ipv6: 'ipv6',
  blacklist: 'blacklist',
  proxy_flag: 'proxyFlag',
  fraud_score: 'fraudScore',
  bot_traffic: 'botTraffic',
  datacenter: 'datacenter',
  icloud_relay: 'icloudRelay',
  broadcast_ip: 'broadcastIp',
  exit_unknown: 'exitUnknown',
  conn_proxy: 'suspectedProxy',
  conn_vpn: 'suspectedVpn',
  conn_proxy_vpn: 'suspectedProxyVpn',
  timezone: 'timezone',
  language: 'language',
  tz_lang: 'tzLang',
  gpu: 'gpu',
  fingerprint: 'fingerprint',
  automation: 'automation',
};

export function blipLabel(id: string, labels: Record<string, string>): string {
  const key = BLIP_LABEL_KEYS[id];
  return (key && labels[key]) || id;
}

const COMPOSITE_SIBLINGS: Readonly<Record<string, readonly string[]>> = {
  tz_lang: ['timezone', 'language'],
  timezone: ['tz_lang'],
  language: ['tz_lang'],
  conn_proxy_vpn: ['conn_proxy', 'conn_vpn'],
  conn_proxy: ['conn_proxy_vpn'],
  conn_vpn: ['conn_proxy_vpn'],
};

export function hasRelatedBlip(id: string, set: ReadonlySet<string>): boolean {
  if (set.has(id)) return true;
  const sibs = COMPOSITE_SIBLINGS[id];
  return Boolean(sibs && sibs.some((s) => set.has(s)));
}

export const QUADRANT_SECTION_ID: Readonly<Record<RadarQuadrantId, string>> = {
  TL: 'report-leaks',
  TR: 'report-identity',
  BL: 'report-identity',
  BR: 'report-environment',
};

export function findingAnchorId(findingId: string): string {
  return `finding-${findingId}`;
}

export function scrollToAndFlash(target: HTMLElement | null, flashEl: HTMLElement | null = target) {
  if (!target || typeof window === 'undefined') return;
  const reduce = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const rect = target.getBoundingClientRect();
  const fullyVisible = rect.top >= 72 && rect.bottom <= window.innerHeight - 16;
  if (!fullyVisible) {
    const fitsViewport = rect.height < window.innerHeight * 0.6;
    target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: fitsViewport ? 'center' : 'start' });
  }
  if (!flashEl) return;
  flashEl.classList.remove('locate-flash');
  void flashEl.offsetWidth;
  flashEl.classList.add('locate-flash');
  flashEl.addEventListener('animationend', () => flashEl.classList.remove('locate-flash'), { once: true });
}
