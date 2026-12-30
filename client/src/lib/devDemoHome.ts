import { pickOwn } from './recordLookup';
import { isChineseLocale, type Locale } from '../i18n';
import type { AllCollectorResults } from './collectors/types';
import { DNS_POLICY_VERSION } from './dnsPresentation';
import type { ConnectionCharacteristic, RTTAnalysis, ScanResponse, ScanScenario } from './types';

interface DevDemoPreset {
  id: string;
  badge: string;
  labelZh: string;
  labelEn: string;
}

export const DEV_DEMO_PRESETS: readonly DevDemoPreset[] = [
  { id: 'ss-clean', badge: 'SS→S', labelZh: '日本家宽 · 原生双栈纯净', labelEn: 'JP Residential · Native Dual-Stack' },
  { id: 's-broadcast', badge: 'S', labelZh: '日本 ISP · 跨区广播 IP', labelEn: 'JP ISP · Cross-Region Broadcast' },
  { id: 's-clean', badge: 'S', labelZh: '日本家宽 · 全部通过（疑似 VPN）', labelEn: 'JP Residential · All clear (suspected VPN)' },
  { id: 'a-partial', badge: 'A', labelZh: '家宽 · DNS 未查到', labelEn: 'Residential · DNS unknown' },
  { id: 'b-dc', badge: 'B→S', labelZh: 'DMIT 机房 · 广播 + 时区冲突', labelEn: 'DMIT Datacenter · Broadcast + Locale' },
  { id: 'c-dns', badge: 'C', labelZh: '日本家宽 · DNS 泄露', labelEn: 'JP Residential · DNS leak' },
  { id: 'c-blacklist', badge: 'C', labelZh: 'HiNet 家宽 · 黑名单', labelEn: 'HiNet · Blocklisted' },
  { id: 'c-bot', badge: 'C', labelZh: '美国家宽 · 自动化标记', labelEn: 'US Residential · Automation' },
  { id: 'd-dual', badge: 'D', labelZh: '日本家宽 · DNS + IPv6 泄露', labelEn: 'JP Residential · Dual leak' },
  { id: 'd-worst', badge: 'D', labelZh: 'AWS 东京 · 3 项泄露 + 黑名单', labelEn: 'AWS Tokyo · 3 leaks + blocklist' },
  { id: 'q-unknown', badge: '?→A', labelZh: '新网段 · 多项未知', labelEn: 'New range · Incomplete' },
];

const SHORTHAND: Record<string, string> = {
  ss: 'ss-clean', broadcast: 's-broadcast', s: 's-clean', a: 'a-partial', b: 'b-dc', c: 'c-dns', d: 'd-dual',
  '?': 'q-unknown', q: 'q-unknown', clean: 'ss-clean', dual: 'd-dual', worst: 'd-worst', dc: 'b-dc',
  bl: 'c-blacklist', bot: 'c-bot', unk: 'q-unknown', unknown: 'q-unknown',
};

export function resolveDevDemoId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const norm = raw.trim().toLowerCase();
  if (!norm || norm === 'live') return null;
  if (DEV_DEMO_PRESETS.some((p) => p.id === norm)) return norm;
  return pickOwn(SHORTHAND, norm, null);
}

function emptyCollectors(leakedCarrier?: string, ipv6Addr?: string): AllCollectorResults {
  return {
    fingerprint: { canvas: { status: 'success' }, webgl: { status: 'success' }, audio: { status: 'success' } },
    environment: {
      navigator: {
        status: 'success',
        data: { hardwareConcurrency: 10, deviceMemory: 8, maxTouchPoints: 0 } as unknown as NonNullable<AllCollectorResults['environment']['navigator']>['data'],
      },
      timezone: { status: 'success' },
    },
    leaks: {
      webrtc: { status: 'success', data: { local_ips: [], public_ips: [] } },
      ipv6: {
        status: 'success',
        data: ipv6Addr
          ? ({ ipv6_address: ipv6Addr, leaked_carrier: leakedCarrier } as unknown as NonNullable<AllCollectorResults['leaks']['ipv6']>['data'])
          : undefined,
      },
    },
  };
}

export function buildDevDemoCollectors(presetId: string): AllCollectorResults {
  if (presetId === 'ss-clean') return emptyCollectors(undefined, '2400:2200:540::1');
  if (presetId === 'b-dc') return emptyCollectors(undefined, '2605:52c0:2:180::1');
  if (presetId === 'd-dual') return emptyCollectors('中国电信', '240e:3b7:3204::1');
  if (presetId === 'd-worst') return emptyCollectors('中国联通', '2408:8207:1820::1');
  return emptyCollectors();
}

function rtt(clientMin: number, serverTcp: number, estMtu: number, chars: ConnectionCharacteristic[]): RTTAnalysis {
  return {
    status: 'ok', client_min_ms: clientMin, server_tcp_min_ms: serverTcp, delta_min_ms: Math.max(0, clientMin - serverTcp),
    client_jitter_ms: 1.8, peer_mss: estMtu - 40, est_mtu: estMtu, ip_version: 4, characteristics: chars,
  };
}

const EN_DEMO_CITIES: Record<string, string> = { 东京: 'Tokyo', 洛杉矶: 'Los Angeles', 台北: 'Taipei', 纽约: 'New York' };
const EN_DEMO_COUNTRIES: Record<string, string> = { 日本: 'Japan', 美国: 'United States', 中国台湾: 'Taiwan' };

const CLEAN_FP = () => ({
  canvas: { status: 'native' as const, is_stable: true, is_hooked: false },
  audio: { status: 'native' as const, is_hooked: false },
  webgl: { status: 'match' as const, vendor_matches_ua: true },
  overall_status: 'native' as const,
});
const CLEAN_AUTO = () => ({ webdriver_detected: false, automation_traces: [] as string[], overall_status: 'safe' as const });
const cleanConsistency = (browserTz: string, expectedTz: string, browserLang: string, expectedLangs: string[], ipCountry: string, passed = true) => ({
  timezone: { passed, browser: browserTz, expected: expectedTz },
  language: { passed, browser: browserLang, expected: expectedLangs, ip_country: ipCountry },
});
const safeDnsClear = () => ({
  status: 'safe' as const, matches_exit_ip: true,
  assessment: { policy_version: DNS_POLICY_VERSION, state: 'clear' as const, reason: 'public-or-hosting-only' },
});
const resIdentity = (humanRatio: number, blacklistHits: string[] = []) => ({
  ip_type: 'residential' as const, ip_type_confidence: 95, verdict: 'residential_pass' as const, fraud_score: 0,
  is_proxy: false, is_vpn: false, is_tor: false, is_hosting: false, human_ratio: humanRatio, blacklist_hits: blacklistHits,
});
const jpSoftBankIntel = () => ({
  ip: '126.209.81.37', country: 'JP', country_name: '日本', city: '东京', timezone: 'Asia/Tokyo',
  asn: 'AS17676', isp: 'SoftBank', usage_type: 'isp' as const, human_ratio: 81, source: 'maxmind', tier: 'L1',
});

export function buildDevDemoScan(presetId: string, scenario: ScanScenario, locale: Locale = 'zh-CN'): ScanResponse {
  const res = buildDevDemoScanRaw(presetId, scenario);
  const intel = res.server_data.ip_intel;
  if (!isChineseLocale(locale) && intel) {
    if (intel.city && Object.hasOwn(EN_DEMO_CITIES, intel.city)) intel.city = EN_DEMO_CITIES[intel.city];
    if (intel.country_name && Object.hasOwn(EN_DEMO_COUNTRIES, intel.country_name)) intel.country_name = EN_DEMO_COUNTRIES[intel.country_name];
  }
  return res;
}

function buildDevDemoScanRaw(presetId: string, scenario: ScanScenario): ScanResponse {
  const base = { scan_id: `dev-demo-${presetId}-${scenario}`, status: 'completed', scenario, processed_at: new Date().toISOString(), processing_time_ms: 48 };
  switch (presetId) {
    case 'ss-clean':
    case 's-clean': {
      const isSS = presetId === 'ss-clean';
      return {
        ...base,
        server_data: {
          client_ip: '126.209.81.37', http_version: 'HTTP/2',
          ip_intel: { ...jpSoftBankIntel(), ip_origin: { status: 'native', rir: 'apnic', registry_country: 'JP', geo_country: 'JP', asn_country: 'JP' } },
        },
        analysis: {
          identity: resIdentity(81), fingerprint: CLEAN_FP(),
          privacy: {
            webrtc: { status: 'safe', reason: 'matches-exit', leaked_ips: [], matches_exit_ip: true },
            dns: safeDnsClear(),
            ipv6: isSS ? { status: 'safe', address: '2400:2200:540::1' } : { status: 'disabled' },
            overall_status: 'safe',
          },
          consistency: cleanConsistency('Asia/Tokyo', 'Asia/Tokyo', 'ja-JP', ['ja'], 'JP'),
          automation: CLEAN_AUTO(),
          rtt: isSS ? rtt(38.4, 36.1, 1500, ['no_obvious_anomalies']) : rtt(52.4, 36.1, 1420, ['suspected_tunneling']),
        },
      };
    }
    case 's-broadcast':
      return {
        ...base,
        server_data: {
          client_ip: '194.233.68.42', http_version: 'HTTP/2',
          ip_intel: {
            ip: '194.233.68.42', country: 'JP', country_name: '日本', city: '东京', timezone: 'Asia/Tokyo', asn: 'AS60614', isp: 'Akari Networks',
            usage_type: 'isp', human_ratio: 68, ip_origin: { status: 'broadcast', rir: 'ripencc', registry_country: 'DE', geo_country: 'JP', asn_country: 'GB', cross_rir: true },
            source: 'maxmind', tier: 'L1+L2',
          },
        },
        analysis: {
          identity: { ip_type: 'isp', ip_type_confidence: 92, verdict: 'residential_pass', fraud_score: 0, is_proxy: false, is_vpn: false, is_tor: false, is_hosting: false, human_ratio: 68, blacklist_hits: [] },
          fingerprint: CLEAN_FP(),
          privacy: { webrtc: { status: 'safe', reason: 'matches-exit', leaked_ips: [], matches_exit_ip: true }, dns: safeDnsClear(), ipv6: { status: 'disabled' }, overall_status: 'safe' },
          consistency: cleanConsistency('Asia/Tokyo', 'Asia/Tokyo', 'ja-JP', ['ja'], 'JP'),
          automation: CLEAN_AUTO(),
          rtt: rtt(41.8, 39.2, 1500, ['no_obvious_anomalies']),
        },
      };
    case 'a-partial':
      return {
        ...base,
        server_data: { client_ip: '126.209.81.37', http_version: 'HTTP/2', ip_intel: jpSoftBankIntel() },
        analysis: {
          identity: resIdentity(81), fingerprint: CLEAN_FP(),
          privacy: {
            webrtc: { status: 'safe', reason: 'matches-exit', leaked_ips: [], matches_exit_ip: true },
            dns: { status: 'unknown', matches_exit_ip: false, assessment: { policy_version: DNS_POLICY_VERSION, state: 'unobserved', reason: 'no-samples' } },
            ipv6: { status: 'disabled' }, overall_status: 'safe',
          },
          consistency: cleanConsistency('Asia/Tokyo', 'Asia/Tokyo', 'ja-JP', ['ja'], 'JP'),
          automation: CLEAN_AUTO(),
          rtt: rtt(41.2, 38.9, 1492, ['no_obvious_anomalies']),
        },
      };
    case 'b-dc':
      return {
        ...base,
        server_data: {
          client_ip: '154.17.23.108', http_version: 'HTTP/2',
          ip_intel: {
            ip: '154.17.23.108', country: 'US', country_name: '美国', city: '洛杉矶', timezone: 'America/Los_Angeles', asn: 'AS906', isp: 'DMIT',
            usage_type: 'hosting', is_hosting: true, human_ratio: 22, ip_origin: { status: 'broadcast', rir: 'apnic', registry_country: 'HK', geo_country: 'US', asn_country: 'HK', cross_rir: true },
            source: 'maxmind', tier: 'L1',
          },
        },
        analysis: {
          identity: { ip_type: 'hosting', ip_type_confidence: 96, verdict: 'datacenter_fail', fraud_score: 0, is_proxy: false, is_vpn: false, is_tor: false, is_hosting: true, human_ratio: 22, blacklist_hits: [] },
          fingerprint: CLEAN_FP(),
          privacy: { webrtc: { status: 'safe', reason: 'matches-exit', leaked_ips: [], matches_exit_ip: true }, dns: safeDnsClear(), ipv6: { status: 'safe', address: '2605:52c0:2:180::1' }, overall_status: 'safe' },
          consistency: cleanConsistency('Asia/Shanghai', 'America/Los_Angeles', 'zh-CN', ['en'], 'US', false),
          automation: CLEAN_AUTO(),
          rtt: rtt(146.5, 41.8, 1380, ['suspected_tunneling', 'suspected_proxy_relay']),
        },
      };
    case 'c-dns':
      return {
        ...base,
        server_data: { client_ip: '126.209.81.37', http_version: 'HTTP/2', ip_intel: jpSoftBankIntel() },
        analysis: {
          identity: resIdentity(81), fingerprint: CLEAN_FP(),
          privacy: {
            webrtc: { status: 'safe', leaked_ips: [], matches_exit_ip: true },
            dns: { status: 'danger', matches_exit_ip: false, assessment: { policy_version: DNS_POLICY_VERSION, state: 'suspected', reason: 'cross-region-isp', networks: ['China Telecom'] } },
            ipv6: { status: 'disabled' }, overall_status: 'danger',
          },
          consistency: cleanConsistency('Asia/Tokyo', 'Asia/Tokyo', 'ja-JP', ['ja'], 'JP'),
          automation: CLEAN_AUTO(),
          rtt: rtt(44.0, 41.2, 1420, ['suspected_tunneling']),
        },
      };
    case 'c-blacklist':
      return {
        ...base,
        server_data: {
          client_ip: '1.164.92.15', http_version: 'HTTP/2',
          ip_intel: { ip: '1.164.92.15', country: 'TW', country_name: '中国台湾', city: '台北', timezone: 'Asia/Taipei', asn: 'AS3462', isp: 'HiNet', usage_type: 'isp', human_ratio: 74, source: 'maxmind', tier: 'L1' },
        },
        analysis: {
          identity: resIdentity(74, ['Spamhaus', 'SORBS']), fingerprint: CLEAN_FP(),
          privacy: { webrtc: { status: 'safe', reason: 'matches-exit', leaked_ips: [], matches_exit_ip: true }, dns: safeDnsClear(), ipv6: { status: 'disabled' }, overall_status: 'safe' },
          consistency: cleanConsistency('Asia/Taipei', 'Asia/Taipei', 'zh-TW', ['zh'], 'TW'),
          automation: CLEAN_AUTO(),
          rtt: rtt(52.3, 49.5, 1492, ['no_obvious_anomalies']),
        },
      };
    case 'c-bot':
      return {
        ...base,
        server_data: {
          client_ip: '67.243.12.90', http_version: 'HTTP/2',
          ip_intel: { ip: '67.243.12.90', country: 'US', country_name: '美国', city: '纽约', timezone: 'America/New_York', asn: 'AS12271', isp: 'Spectrum', usage_type: 'isp', human_ratio: 77, source: 'maxmind', tier: 'L1' },
        },
        analysis: {
          identity: resIdentity(77), fingerprint: CLEAN_FP(),
          privacy: { webrtc: { status: 'safe', reason: 'matches-exit', leaked_ips: [], matches_exit_ip: true }, dns: safeDnsClear(), ipv6: { status: 'disabled' }, overall_status: 'safe' },
          consistency: cleanConsistency('America/New_York', 'America/New_York', 'en-US', ['en'], 'US'),
          automation: { webdriver_detected: true, automation_traces: ['navigator.webdriver'], overall_status: 'detected' },
          rtt: rtt(68.2, 65.0, 1500, ['no_obvious_anomalies']),
        },
      };
    case 'd-dual':
      return {
        ...base,
        server_data: { client_ip: '126.209.81.37', http_version: 'HTTP/2', ip_intel: jpSoftBankIntel() },
        analysis: {
          identity: resIdentity(81), fingerprint: CLEAN_FP(),
          privacy: {
            webrtc: { status: 'safe', leaked_ips: [], matches_exit_ip: true },
            dns: { status: 'danger', matches_exit_ip: false, assessment: { policy_version: DNS_POLICY_VERSION, state: 'suspected', reason: 'cross-region-isp', networks: ['China Telecom'] } },
            ipv6: { status: 'danger', address: '240e:3b7:3204::1' }, overall_status: 'danger',
          },
          consistency: cleanConsistency('Asia/Tokyo', 'Asia/Tokyo', 'ja-JP', ['ja'], 'JP'),
          automation: CLEAN_AUTO(),
          rtt: rtt(46.7, 42.9, 1420, ['suspected_tunneling']),
        },
      };
    case 'q-unknown':
      return {
        ...base,
        server_data: {
          client_ip: '45.92.158.3', http_version: 'HTTP/2',
          ip_intel: { ip: '45.92.158.3', country: '-', country_name: '-', city: '-', timezone: '-', asn: '', org: '-', usage_type: 'unknown', source: 'maxmind', tier: 'L2' },
        },
        analysis: {
          identity: { ip_type: 'unknown', ip_type_confidence: 40, verdict: 'gray_unknown', fraud_score: 0, is_proxy: false, is_vpn: false, is_tor: false, is_hosting: false, blacklist_hits: [] },
          fingerprint: CLEAN_FP(),
          privacy: {
            webrtc: { status: 'safe', reason: 'matches-exit', leaked_ips: [], matches_exit_ip: true },
            dns: { status: 'unknown', matches_exit_ip: false, assessment: { policy_version: DNS_POLICY_VERSION, state: 'unknown', reason: 'unclassified-resolver' } },
            ipv6: { status: 'disabled' }, overall_status: 'safe',
          },
          consistency: cleanConsistency('Asia/Shanghai', 'unknown', 'zh-CN', [], '-'),
          automation: CLEAN_AUTO(),
        },
      };
    case 'd-worst':
    default:
      return {
        ...base,
        server_data: {
          client_ip: '13.112.40.7', http_version: 'HTTP/2',
          ip_intel: {
            ip: '13.112.40.7', country: 'JP', country_name: '日本', city: '东京', timezone: 'Asia/Tokyo', asn: 'AS16509', isp: 'Amazon AWS',
            usage_type: 'hosting', is_hosting: true, human_ratio: 4, ip_origin: { status: 'cloud_region', rir: 'arin', registry_country: 'US', geo_country: 'JP', asn_country: 'US', cross_rir: true },
            source: 'maxmind', tier: 'L1',
          },
        },
        analysis: {
          identity: { ip_type: 'hosting', ip_type_confidence: 98, verdict: 'datacenter_fail', fraud_score: 0, is_proxy: false, is_vpn: false, is_tor: false, is_hosting: true, human_ratio: 4, blacklist_hits: ['Spamhaus'] },
          fingerprint: CLEAN_FP(),
          privacy: {
            webrtc: { status: 'danger', leaked_ips: ['114.242.1.2'], matches_exit_ip: false },
            dns: { status: 'danger', matches_exit_ip: false, assessment: { policy_version: DNS_POLICY_VERSION, state: 'suspected', reason: 'cross-region-isp', networks: ['China Unicom'] } },
            ipv6: { status: 'danger', address: '2408:8207:1820::1' }, overall_status: 'danger',
          },
          consistency: cleanConsistency('Asia/Shanghai', 'Asia/Tokyo', 'zh-CN', ['ja'], 'JP', false),
          automation: CLEAN_AUTO(),
          rtt: rtt(95.4, 34.1, 1400, ['suspected_proxy_relay']),
        },
      };
  }
}
