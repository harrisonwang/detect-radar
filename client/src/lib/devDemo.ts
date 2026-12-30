import { countryName, getMessages, isChineseLocale, type Locale } from '../i18n';
import type { AllCollectorResults } from './collectors/types';
import { DNS_POLICY_VERSION } from './dnsPresentation';
import type { IPCheckProfile } from './ipCheck';
import type { ConnectionCharacteristic, RTTAnalysis, ScanResponse, ScanScenario } from './types';

export interface DevDemoPreset {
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
  ss: 'ss-clean',
  broadcast: 's-broadcast',
  s: 's-clean',
  a: 'a-partial',
  b: 'b-dc',
  c: 'c-dns',
  d: 'd-dual',
  '?': 'q-unknown',
  q: 'q-unknown',
  clean: 'ss-clean',
  dual: 'd-dual',
  worst: 'd-worst',
  dc: 'b-dc',
  bl: 'c-blacklist',
  bot: 'c-bot',
  unk: 'q-unknown',
  unknown: 'q-unknown',
};

export function resolveDevDemoId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const norm = raw.trim().toLowerCase();
  if (!norm || norm === 'live') return null;
  if (DEV_DEMO_PRESETS.some((p) => p.id === norm)) return norm;
  return SHORTHAND[norm] ?? null;
}

function emptyCollectors(leakedCarrier?: string, ipv6Addr?: string): AllCollectorResults {
  return {
    fingerprint: {
      canvas: { status: 'success' },
      webgl: { status: 'success' },
      audio: { status: 'success' },
    },
    environment: {
      navigator: {
        status: 'success',
        data: {
          hardwareConcurrency: 10,
          deviceMemory: 8,
          maxTouchPoints: 0,
        } as unknown as NonNullable<AllCollectorResults['environment']['navigator']>['data'],
      },
      timezone: { status: 'success' },
    },
    leaks: {
      webrtc: { status: 'success', data: { local_ips: [], public_ips: [] } },
      ipv6: {
        status: 'success',
        data: ipv6Addr
          ? ({
              ipv6_address: ipv6Addr,
              leaked_carrier: leakedCarrier,
            } as unknown as NonNullable<AllCollectorResults['leaks']['ipv6']>['data'])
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

function rtt(
  clientMin: number,
  serverTcp: number,
  estMtu: number,
  chars: ConnectionCharacteristic[],
): RTTAnalysis {
  return {
    status: 'ok',
    client_min_ms: clientMin,
    server_tcp_min_ms: serverTcp,
    delta_min_ms: Math.max(0, clientMin - serverTcp),
    client_jitter_ms: 1.8,
    peer_mss: estMtu - 40,
    est_mtu: estMtu,
    ip_version: 4,
    characteristics: chars,
  };
}

const EN_DEMO_CITIES: Record<string, string> = {
  东京: 'Tokyo',
  洛杉矶: 'Los Angeles',
  台北: 'Taipei',
  纽约: 'New York',
};

const EN_DEMO_COUNTRIES: Record<string, string> = {
  日本: 'Japan',
  美国: 'United States',
  中国台湾: 'Taiwan',
};

export function buildDevDemoScan(
  presetId: string,
  scenario: ScanScenario,
  locale: Locale = 'zh-CN',
): ScanResponse {
  const res = buildDevDemoScanRaw(presetId, scenario);
  if (!isChineseLocale(locale) && res.server_data?.ip_intel) {
    const intel = res.server_data.ip_intel;
    if (intel.city && EN_DEMO_CITIES[intel.city]) {
      intel.city = EN_DEMO_CITIES[intel.city];
    }
    if (intel.country_name && EN_DEMO_COUNTRIES[intel.country_name]) {
      intel.country_name = EN_DEMO_COUNTRIES[intel.country_name];
    }
  }
  return res;
}

function buildDevDemoScanRaw(presetId: string, scenario: ScanScenario): ScanResponse {
  const nowIso = new Date().toISOString();
  const base = {
    scan_id: `dev-demo-${presetId}-${scenario}`,
    status: 'completed',
    scenario,
    processed_at: nowIso,
    processing_time_ms: 48,
  };

  switch (presetId) {
    case 'ss-clean':
    case 's-clean': {
      const isSS = presetId === 'ss-clean';
      return {
        ...base,
        server_data: {
          client_ip: '126.209.81.37',
          http_version: 'HTTP/2',
          ip_intel: {
            ip: '126.209.81.37',
            country: 'JP',
            country_name: '日本',
            city: '东京',
            timezone: 'Asia/Tokyo',
            asn: 'AS17676',
            isp: 'SoftBank',
            usage_type: 'isp',
            human_ratio: 81,
            ip_origin: {
              status: 'native',
              rir: 'apnic',
              registry_country: 'JP',
              geo_country: 'JP',
              asn_country: 'JP',
            },
            source: 'maxmind',
            tier: 'L1',
          },
        },
        analysis: {
          identity: { ip_type: 'residential', ip_type_confidence: 95, verdict: 'residential_pass', fraud_score: 0, is_proxy: false, is_vpn: false, is_tor: false, is_hosting: false, human_ratio: 81, blacklist_hits: [] },
          fingerprint: { canvas: { status: 'native', is_stable: true, is_hooked: false }, audio: { status: 'native', is_hooked: false }, webgl: { status: 'match', vendor_matches_ua: true }, overall_status: 'native' },
          privacy: {
            webrtc: { status: 'safe', reason: 'matches-exit', leaked_ips: [], matches_exit_ip: true },
            dns: { status: 'safe', matches_exit_ip: true, assessment: { policy_version: DNS_POLICY_VERSION, state: 'clear', reason: 'public-or-hosting-only' } },
            ipv6: isSS ? { status: 'safe', address: '2400:2200:540::1' } : { status: 'disabled' },
            overall_status: 'safe',
          },
          consistency: {
            timezone: { passed: true, browser: 'Asia/Tokyo', expected: 'Asia/Tokyo' },
            language: { passed: true, browser: 'ja-JP', expected: ['ja'], ip_country: 'JP' },
          },
          automation: { webdriver_detected: false, automation_traces: [], overall_status: 'safe' },
          rtt: isSS
            ? rtt(38.4, 36.1, 1500, ['no_obvious_anomalies'])
            : rtt(52.4, 36.1, 1420, ['suspected_tunneling']),
        },
      };
    }

    case 's-broadcast':
      return {
        ...base,
        server_data: {
          client_ip: '194.233.68.42',
          http_version: 'HTTP/2',
          ip_intel: {
            ip: '194.233.68.42',
            country: 'JP',
            country_name: '日本',
            city: '东京',
            timezone: 'Asia/Tokyo',
            asn: 'AS60614',
            isp: 'Akari Networks',
            usage_type: 'isp',
            human_ratio: 68,
            ip_origin: {
              status: 'broadcast',
              rir: 'ripencc',
              registry_country: 'DE',
              geo_country: 'JP',
              asn_country: 'GB',
              cross_rir: true,
            },
            source: 'maxmind',
            tier: 'L1+L2',
          },
        },
        analysis: {
          identity: { ip_type: 'isp', ip_type_confidence: 92, verdict: 'residential_pass', fraud_score: 0, is_proxy: false, is_vpn: false, is_tor: false, is_hosting: false, human_ratio: 68, blacklist_hits: [] },
          fingerprint: { canvas: { status: 'native', is_stable: true, is_hooked: false }, audio: { status: 'native', is_hooked: false }, webgl: { status: 'match', vendor_matches_ua: true }, overall_status: 'native' },
          privacy: {
            webrtc: { status: 'safe', reason: 'matches-exit', leaked_ips: [], matches_exit_ip: true },
            dns: { status: 'safe', matches_exit_ip: true, assessment: { policy_version: DNS_POLICY_VERSION, state: 'clear', reason: 'public-or-hosting-only' } },
            ipv6: { status: 'disabled' },
            overall_status: 'safe',
          },
          consistency: {
            timezone: { passed: true, browser: 'Asia/Tokyo', expected: 'Asia/Tokyo' },
            language: { passed: true, browser: 'ja-JP', expected: ['ja'], ip_country: 'JP' },
          },
          automation: { webdriver_detected: false, automation_traces: [], overall_status: 'safe' },
          rtt: rtt(41.8, 39.2, 1500, ['no_obvious_anomalies']),
        },
      };

    case 'a-partial':
      return {
        ...base,
        server_data: {
          client_ip: '126.209.81.37',
          http_version: 'HTTP/2',
          ip_intel: {
            ip: '126.209.81.37',
            country: 'JP',
            country_name: '日本',
            city: '东京',
            timezone: 'Asia/Tokyo',
            asn: 'AS17676',
            isp: 'SoftBank',
            usage_type: 'isp',
            human_ratio: 81,
            source: 'maxmind',
            tier: 'L1',
          },
        },
        analysis: {
          identity: { ip_type: 'residential', ip_type_confidence: 95, verdict: 'residential_pass', fraud_score: 0, is_proxy: false, is_vpn: false, is_tor: false, is_hosting: false, human_ratio: 81, blacklist_hits: [] },
          fingerprint: { canvas: { status: 'native', is_stable: true, is_hooked: false }, audio: { status: 'native', is_hooked: false }, webgl: { status: 'match', vendor_matches_ua: true }, overall_status: 'native' },
          privacy: {
            webrtc: { status: 'safe', reason: 'matches-exit', leaked_ips: [], matches_exit_ip: true },
            dns: { status: 'unknown', matches_exit_ip: false, assessment: { policy_version: DNS_POLICY_VERSION, state: 'unobserved', reason: 'no-samples' } },
            ipv6: { status: 'disabled' },
            overall_status: 'safe',
          },
          consistency: {
            timezone: { passed: true, browser: 'Asia/Tokyo', expected: 'Asia/Tokyo' },
            language: { passed: true, browser: 'ja-JP', expected: ['ja'], ip_country: 'JP' },
          },
          automation: { webdriver_detected: false, automation_traces: [], overall_status: 'safe' },
          rtt: rtt(41.2, 38.9, 1492, ['pppoe']),
        },
      };

    case 'b-dc':
      return {
        ...base,
        server_data: {
          client_ip: '154.17.23.108',
          http_version: 'HTTP/2',
          ip_intel: {
            ip: '154.17.23.108',
            country: 'US',
            country_name: '美国',
            city: '洛杉矶',
            timezone: 'America/Los_Angeles',
            asn: 'AS906',
            isp: 'DMIT',
            usage_type: 'hosting',
            is_hosting: true,
            human_ratio: 22,
            ip_origin: {
              status: 'broadcast',
              rir: 'apnic',
              registry_country: 'HK',
              geo_country: 'US',
              asn_country: 'HK',
              cross_rir: true,
            },
            source: 'maxmind',
            tier: 'L1',
          },
        },
        analysis: {
          identity: { ip_type: 'datacenter', ip_type_confidence: 96, verdict: 'datacenter_fail', fraud_score: 0, is_proxy: false, is_vpn: false, is_tor: false, is_hosting: true, human_ratio: 22, blacklist_hits: [] },
          fingerprint: { canvas: { status: 'native', is_stable: true, is_hooked: false }, audio: { status: 'native', is_hooked: false }, webgl: { status: 'match', vendor_matches_ua: true }, overall_status: 'native' },
          privacy: {
            webrtc: { status: 'safe', reason: 'matches-exit', leaked_ips: [], matches_exit_ip: true },
            dns: { status: 'safe', matches_exit_ip: true, assessment: { policy_version: DNS_POLICY_VERSION, state: 'clear', reason: 'public-or-hosting-only' } },
            ipv6: { status: 'safe', address: '2605:52c0:2:180::1' },
            overall_status: 'safe',
          },
          consistency: {
            timezone: { passed: false, browser: 'Asia/Shanghai', expected: 'America/Los_Angeles' },
            language: { passed: false, browser: 'zh-CN', expected: ['en'], ip_country: 'US' },
          },
          automation: { webdriver_detected: false, automation_traces: [], overall_status: 'safe' },
          rtt: rtt(146.5, 41.8, 1380, ['suspected_tunneling', 'suspected_proxy_relay']),
        },
      };

    case 'c-dns':
      return {
        ...base,
        server_data: {
          client_ip: '126.209.81.37',
          http_version: 'HTTP/2',
          ip_intel: {
            ip: '126.209.81.37',
            country: 'JP',
            country_name: '日本',
            city: '东京',
            timezone: 'Asia/Tokyo',
            asn: 'AS17676',
            isp: 'SoftBank',
            usage_type: 'isp',
            human_ratio: 81,
            source: 'maxmind',
            tier: 'L1',
          },
        },
        analysis: {
          identity: { ip_type: 'residential', ip_type_confidence: 95, verdict: 'residential_pass', fraud_score: 0, is_proxy: false, is_vpn: false, is_tor: false, is_hosting: false, human_ratio: 81, blacklist_hits: [] },
          fingerprint: { canvas: { status: 'native', is_stable: true, is_hooked: false }, audio: { status: 'native', is_hooked: false }, webgl: { status: 'match', vendor_matches_ua: true }, overall_status: 'native' },
          privacy: {
            webrtc: { status: 'safe', leaked_ips: [], matches_exit_ip: true },
            dns: {
              status: 'danger',
              matches_exit_ip: false,
              assessment: { policy_version: DNS_POLICY_VERSION, state: 'suspected', reason: 'cross-region-isp', networks: ['China Telecom'] },
            },
            ipv6: { status: 'disabled' },
            overall_status: 'danger',
          },
          consistency: {
            timezone: { passed: true, browser: 'Asia/Tokyo', expected: 'Asia/Tokyo' },
            language: { passed: true, browser: 'ja-JP', expected: ['ja'], ip_country: 'JP' },
          },
          automation: { webdriver_detected: false, automation_traces: [], overall_status: 'safe' },
          rtt: rtt(44.0, 41.2, 1420, ['suspected_tunneling']),
        },
      };

    case 'c-blacklist':
      return {
        ...base,
        server_data: {
          client_ip: '1.164.92.15',
          http_version: 'HTTP/2',
          ip_intel: {
            ip: '1.164.92.15',
            country: 'TW',
            country_name: '中国台湾',
            city: '台北',
            timezone: 'Asia/Taipei',
            asn: 'AS3462',
            isp: 'HiNet',
            usage_type: 'isp',
            human_ratio: 74,
            source: 'maxmind',
            tier: 'L1',
          },
        },
        analysis: {
          identity: { ip_type: 'residential', ip_type_confidence: 95, verdict: 'residential_pass', fraud_score: 0, is_proxy: false, is_vpn: false, is_tor: false, is_hosting: false, human_ratio: 74, blacklist_hits: ['Spamhaus', 'SORBS'] },
          fingerprint: { canvas: { status: 'native', is_stable: true, is_hooked: false }, audio: { status: 'native', is_hooked: false }, webgl: { status: 'match', vendor_matches_ua: true }, overall_status: 'native' },
          privacy: {
            webrtc: { status: 'safe', reason: 'matches-exit', leaked_ips: [], matches_exit_ip: true },
            dns: { status: 'safe', matches_exit_ip: true, assessment: { policy_version: DNS_POLICY_VERSION, state: 'clear', reason: 'public-or-hosting-only' } },
            ipv6: { status: 'disabled' },
            overall_status: 'safe',
          },
          consistency: {
            timezone: { passed: true, browser: 'Asia/Taipei', expected: 'Asia/Taipei' },
            language: { passed: true, browser: 'zh-TW', expected: ['zh'], ip_country: 'TW' },
          },
          automation: { webdriver_detected: false, automation_traces: [], overall_status: 'safe' },
          rtt: rtt(52.3, 49.5, 1492, ['pppoe']),
        },
      };

    case 'c-bot':
      return {
        ...base,
        server_data: {
          client_ip: '67.243.12.90',
          http_version: 'HTTP/2',
          ip_intel: {
            ip: '67.243.12.90',
            country: 'US',
            country_name: '美国',
            city: '纽约',
            timezone: 'America/New_York',
            asn: 'AS12271',
            isp: 'Spectrum',
            usage_type: 'isp',
            human_ratio: 77,
            source: 'maxmind',
            tier: 'L1',
          },
        },
        analysis: {
          identity: { ip_type: 'residential', ip_type_confidence: 95, verdict: 'residential_pass', fraud_score: 0, is_proxy: false, is_vpn: false, is_tor: false, is_hosting: false, human_ratio: 77, blacklist_hits: [] },
          fingerprint: { canvas: { status: 'native', is_stable: true, is_hooked: false }, audio: { status: 'native', is_hooked: false }, webgl: { status: 'match', vendor_matches_ua: true }, overall_status: 'native' },
          privacy: {
            webrtc: { status: 'safe', reason: 'matches-exit', leaked_ips: [], matches_exit_ip: true },
            dns: { status: 'safe', matches_exit_ip: true, assessment: { policy_version: DNS_POLICY_VERSION, state: 'clear', reason: 'public-or-hosting-only' } },
            ipv6: { status: 'disabled' },
            overall_status: 'safe',
          },
          consistency: {
            timezone: { passed: true, browser: 'America/New_York', expected: 'America/New_York' },
            language: { passed: true, browser: 'en-US', expected: ['en'], ip_country: 'US' },
          },
          automation: { webdriver_detected: true, automation_traces: ['navigator.webdriver'], overall_status: 'detected' },
          rtt: rtt(68.2, 65.0, 1500, ['no_obvious_anomalies']),
        },
      };

    case 'd-dual':
      return {
        ...base,
        server_data: {
          client_ip: '126.209.81.37',
          http_version: 'HTTP/2',
          ip_intel: {
            ip: '126.209.81.37',
            country: 'JP',
            country_name: '日本',
            city: '东京',
            timezone: 'Asia/Tokyo',
            asn: 'AS17676',
            isp: 'SoftBank',
            usage_type: 'isp',
            human_ratio: 81,
            source: 'maxmind',
            tier: 'L1',
          },
        },
        analysis: {
          identity: { ip_type: 'residential', ip_type_confidence: 95, verdict: 'residential_pass', fraud_score: 0, is_proxy: false, is_vpn: false, is_tor: false, is_hosting: false, human_ratio: 81, blacklist_hits: [] },
          fingerprint: { canvas: { status: 'native', is_stable: true, is_hooked: false }, audio: { status: 'native', is_hooked: false }, webgl: { status: 'match', vendor_matches_ua: true }, overall_status: 'native' },
          privacy: {
            webrtc: { status: 'safe', leaked_ips: [], matches_exit_ip: true },
            dns: {
              status: 'danger',
              matches_exit_ip: false,
              assessment: { policy_version: DNS_POLICY_VERSION, state: 'suspected', reason: 'cross-region-isp', networks: ['China Telecom'] },
            },
            ipv6: { status: 'danger', address: '240e:3b7:3204::1' },
            overall_status: 'danger',
          },
          consistency: {
            timezone: { passed: true, browser: 'Asia/Tokyo', expected: 'Asia/Tokyo' },
            language: { passed: true, browser: 'ja-JP', expected: ['ja'], ip_country: 'JP' },
          },
          automation: { webdriver_detected: false, automation_traces: [], overall_status: 'safe' },
          rtt: rtt(46.7, 42.9, 1420, ['suspected_tunneling']),
        },
      };

    case 'q-unknown':
      return {
        ...base,
        server_data: {
          client_ip: '45.92.158.3',
          http_version: 'HTTP/2',
          ip_intel: {
            ip: '45.92.158.3',
            country: '-',
            country_name: '-',
            city: '-',
            timezone: '-',
            asn: '',
            org: '-',
            usage_type: 'unknown',
            source: 'maxmind',
            tier: 'L2',
          },
        },
        analysis: {
          identity: { ip_type: 'unknown', ip_type_confidence: 40, verdict: 'gray_unknown', fraud_score: 0, is_proxy: false, is_vpn: false, is_tor: false, is_hosting: false, blacklist_hits: [] },
          fingerprint: { canvas: { status: 'native', is_stable: true, is_hooked: false }, audio: { status: 'native', is_hooked: false }, webgl: { status: 'match', vendor_matches_ua: true }, overall_status: 'native' },
          privacy: {
            webrtc: { status: 'safe', reason: 'matches-exit', leaked_ips: [], matches_exit_ip: true },
            dns: { status: 'unknown', matches_exit_ip: false, assessment: { policy_version: DNS_POLICY_VERSION, state: 'unknown', reason: 'unclassified-resolver' } },
            ipv6: { status: 'disabled' },
            overall_status: 'safe',
          },
          consistency: {
            timezone: { passed: true, browser: 'Asia/Shanghai', expected: 'unknown' },
            language: { passed: true, browser: 'zh-CN', expected: [], ip_country: '-' },
          },
          automation: { webdriver_detected: false, automation_traces: [], overall_status: 'safe' },
        },
      };

    case 'd-worst':
    default:
      return {
        ...base,
        server_data: {
          client_ip: '13.112.40.7',
          http_version: 'HTTP/2',
          ip_intel: {
            ip: '13.112.40.7',
            country: 'JP',
            country_name: '日本',
            city: '东京',
            timezone: 'Asia/Tokyo',
            asn: 'AS16509',
            isp: 'Amazon AWS',
            usage_type: 'hosting',
            is_hosting: true,
            human_ratio: 4,
            ip_origin: {
              status: 'cloud_region',
              rir: 'arin',
              registry_country: 'US',
              geo_country: 'JP',
              asn_country: 'US',
              cross_rir: true,
            },
            source: 'maxmind',
            tier: 'L1',
          },
        },
        analysis: {
          identity: { ip_type: 'datacenter', ip_type_confidence: 98, verdict: 'datacenter_fail', fraud_score: 0, is_proxy: false, is_vpn: false, is_tor: false, is_hosting: true, human_ratio: 4, blacklist_hits: ['Spamhaus'] },
          fingerprint: { canvas: { status: 'native', is_stable: true, is_hooked: false }, audio: { status: 'native', is_hooked: false }, webgl: { status: 'match', vendor_matches_ua: true }, overall_status: 'native' },
          privacy: {
            webrtc: { status: 'danger', leaked_ips: ['114.242.1.2'], matches_exit_ip: false },
            dns: {
              status: 'danger',
              matches_exit_ip: false,
              assessment: { policy_version: DNS_POLICY_VERSION, state: 'suspected', reason: 'cross-region-isp', networks: ['China Unicom'] },
            },
            ipv6: { status: 'danger', address: '2408:8207:1820::1' },
            overall_status: 'danger',
          },
          consistency: {
            timezone: { passed: false, browser: 'Asia/Shanghai', expected: 'Asia/Tokyo' },
            language: { passed: false, browser: 'zh-CN', expected: ['ja'], ip_country: 'JP' },
          },
          automation: { webdriver_detected: false, automation_traces: [], overall_status: 'safe' },
          rtt: rtt(95.4, 34.1, 1400, ['suspected_proxy_relay', 'low_mtu']),
        },
      };
  }
}

export interface IPDevDemoPreset {
  id: string;
  shortZh: string;
  shortEn: string;
  labelZh: string;
  labelEn: string;
  ip: string;
}

export const IP_DEV_DEMO_PRESETS: readonly IPDevDemoPreset[] = [
  { id: 'res-native', shortZh: '住宅固网', shortEn: 'Res', labelZh: '美国 AT&T · 原生住宅固网双 ISP', labelEn: 'US AT&T · Native Residential Dual ISP', ip: '107.207.102.217' },
  { id: 'vps-native', shortZh: '数据中心', shortEn: 'DC', labelZh: '德国 Hetzner · 原生数据中心干净', labelEn: 'DE Hetzner · Clean Native Datacenter', ip: '138.201.81.199' },
  { id: 'vps-clean', shortZh: '云广播', shortEn: 'Cloud', labelZh: '日本 AWS · 跨区云数据中心干净', labelEn: 'JP AWS · Clean Cross-Region Cloud', ip: '52.68.100.232' },
  { id: 'dc-leased', shortZh: '租借段', shortEn: 'Leased', labelZh: '英国 91TELECOM · 租借段+黑名单', labelEn: 'UK 91TELECOM · Leased + Blocklist', ip: '82.108.61.80' },
  { id: 'res-bl', shortZh: '黑名单', shortEn: 'BL', labelZh: '台湾 HiNet · 住宅固网命中黑名单', labelEn: 'TW HiNet · Residential Blocklisted', ip: '114.32.88.14' },
  { id: 'warp-v6', shortZh: 'WARP', shortEn: 'WARP', labelZh: 'Cloudflare WARP · IPv6 边缘中继', labelEn: 'Cloudflare WARP · IPv6 Edge Relay', ip: '2a09:bac5:636a:183c::26a:c7' },
  { id: 'mobile-cgnat', shortZh: '移动蜂窝', shortEn: 'Mobile', labelZh: '上海移动 · 移动蜂窝共享池', labelEn: 'CN Mobile · Carrier CGNAT Pool', ip: '223.104.212.45' },
  { id: 'isp-fallback', shortZh: '综合运营商', shortEn: 'ISP', labelZh: '中国电信 · 未细分综合运营商', labelEn: 'China Telecom · Unclassified ISP', ip: '116.228.1.1' },
  { id: 'transit-net', shortZh: '骨干网', shortEn: 'Transit', labelZh: '德国 Cogent · 骨干转接网段', labelEn: 'DE Cogent · Backbone Transit', ip: '154.54.1.1' },
  { id: 'unknown-new', shortZh: '未知', shortEn: 'Unknown', labelZh: '新分配网段 · 类型与归属未知', labelEn: 'New Allocation · Unknown Class & Origin', ip: '45.92.158.3' },
];

export function resolveIPDevDemoId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const norm = raw.trim().toLowerCase();
  if (!norm || norm === 'live') return null;
  const hit = IP_DEV_DEMO_PRESETS.find((p) => p.id === norm || p.ip.toLowerCase() === norm);
  return hit ? hit.id : null;
}

export function buildIPDevDemoProfile(
  presetId: string,
  locale: Locale = 'zh-CN',
  isSelf = false,
): IPCheckProfile {
  const m = getMessages(locale);
  const ic = m.ipCheck;
  const zh = isChineseLocale(locale);
  const now = Date.now();

  switch (presetId) {
    case 'vps-native':
      return {
        ip: '138.201.81.199',
        ipVersion: 'IPv4',
        isSelf,
        checkedAt: now,
        country: 'DE',
        location: zh ? '德国 · 法兰克福' : `${countryName('DE', locale)}, Frankfurt`,
        timezone: 'Europe/Berlin',
        latitude: 50.1109,
        longitude: 8.6821,
        postal: '60311',
        cidr: '138.201.0.0/16',
        rir: 'RIPE NCC',
        asn: 'AS24940',
        asnRole: 'hosting',
        asnDomain: 'hetzner.com',
        registrant: { name: 'Hetzner Online GmbH', domain: 'hetzner.com', country: 'DE', sameAsAsn: true },
        bgp: { v4Prefixes: 186, v6Prefixes: 94 },
        operator: 'Hetzner Online',
        orgName: 'Hetzner Online GmbH',
        rdns: 'static.199.81.201.138.clients.your-server.de',
        usageType: 'hosting',
        accessType: 'unknown',
        asnType: 'hosting',
        companyType: 'hosting',
        origin: 'native',
        registryCountry: 'DE',
        geoCountry: 'DE',
        blacklists: [],
        proxyFlags: [],
        anonymity: { proxy: false, vpn: false, tor: false, relay: '' },
        humanRatio: 8.2,
        verdictTone: 'neutral',
        verdictTitle: ic.verdict.vpsNativeCleanTitle,
        notes: [],
      };
    case 'vps-clean':
      return {
        ip: '52.68.100.232',
        ipVersion: 'IPv4',
        isSelf,
        checkedAt: now,
        country: 'JP',
        location: zh ? '日本 · 东京' : `${countryName('JP', locale)}, Tokyo`,
        timezone: 'Asia/Tokyo',
        latitude: 35.6762,
        longitude: 139.6503,
        postal: '100-0001',
        cidr: '52.68.0.0/15',
        rir: 'ARIN',
        asn: 'AS16509',
        asnRole: 'content',
        asnDomain: 'amazon.com',
        registrant: { name: 'Amazon.com, Inc.', domain: 'amazon.com', country: 'US', sameAsAsn: true },
        bgp: { v4Prefixes: 4820, v6Prefixes: 1340 },
        operator: 'Amazon AWS',
        orgName: 'Amazon.com, Inc.',
        rdns: 'ec2-52-68-100-232.ap-northeast-1.compute.amazonaws.com',
        usageType: 'hosting',
        accessType: 'unknown',
        asnType: 'hosting',
        companyType: 'hosting',
        origin: 'broadcast',
        registryCountry: 'US',
        geoCountry: 'JP',
        blacklists: [],
        proxyFlags: [],
        anonymity: { proxy: false, vpn: false, tor: false, relay: '' },
        humanRatio: 5.5,
        verdictTone: 'neutral',
        verdictTitle: ic.verdict.vpsBroadcastTitle,
        notes: [],
      };
    case 'dc-leased':
      return {
        ip: '82.108.61.80',
        ipVersion: 'IPv4',
        isSelf,
        checkedAt: now,
        country: 'GB',
        location: zh ? '英国 · 伦敦' : `${countryName('GB', locale)}, London`,
        timezone: 'Europe/London',
        latitude: 51.5074,
        longitude: -0.1278,
        postal: 'EC2N',
        cidr: '82.108.61.0/24',
        rir: 'RIPE NCC',
        asn: 'AS197213',
        asnRole: 'mixed',
        registrant: { name: 'CloudLease Hosting Ltd', domain: 'cloudlease.uk', country: 'GB', sameAsAsn: false },
        bgp: { v4Prefixes: 14, v6Prefixes: 2 },
        operator: '91TELECOM LTD',
        orgName: '91TELECOM LTD',
        rdns: '',
        usageType: 'hosting',
        accessType: 'unknown',
        sideTag: 'single_isp',
        asnType: 'isp',
        companyType: 'hosting',
        origin: 'leased',
        registryCountry: 'GB',
        geoCountry: 'GB',
        blacklists: ['Spamhaus'],
        proxyFlags: [m.common.privacyFlags.proxy],
        anonymity: { proxy: true, vpn: false, tor: false, relay: '' },
        humanRatio: 6.4,
        verdictTone: 'flagged',
        verdictTitle: ic.verdict.leasedFlaggedTitle,
        notes: [
          {
            text: ic.notes.leased,
            guidePath: '/guides/datacenter-vs-residential-ip/',
            guideLabel: ic.notes.guideDc,
          },
          {
            text: ic.notes.blacklistHit('Spamhaus'),
            guidePath: '/guides/dnsbl-ip-blacklist-check-explained/',
            guideLabel: ic.notes.guideBlacklist,
          },
        ],
      };
    case 'res-bl':
      return {
        ip: '114.32.88.14',
        ipVersion: 'IPv4',
        isSelf,
        checkedAt: now,
        country: 'TW',
        location: zh ? '中国台湾 · 台北' : `${countryName('TW', locale)}, Taipei`,
        timezone: 'Asia/Taipei',
        latitude: 25.033,
        longitude: 121.5654,
        postal: '100',
        cidr: '114.32.0.0/14',
        rir: 'APNIC',
        asn: 'AS3462',
        asnRole: 'access',
        asnDomain: 'hinet.net',
        registrant: { name: 'Chunghwa Telecom Co., Ltd.', domain: 'cht.com.tw', country: 'TW', sameAsAsn: true },
        bgp: { v4Prefixes: 892, v6Prefixes: 118 },
        operator: zh ? '中华电信 HiNet' : 'Chunghwa Telecom (HiNet)',
        orgName: 'Chunghwa Telecom Co., Ltd.',
        rdns: '114-32-88-14.hinet-ip.hinet.net',
        usageType: 'residential',
        accessType: 'fixed',
        sideTag: 'dual_isp',
        asnType: 'isp',
        companyType: 'isp',
        origin: 'native',
        registryCountry: 'TW',
        geoCountry: 'TW',
        blacklists: ['Barracuda'],
        proxyFlags: [],
        anonymity: { proxy: false, vpn: false, tor: false, relay: '' },
        humanRatio: 73.8,
        verdictTone: 'flagged',
        verdictTitle: ic.verdict.resBlacklistTitle,
        notes: [
          {
            text: ic.notes.blacklistHit('Barracuda'),
            guidePath: '/guides/dnsbl-ip-blacklist-check-explained/',
            guideLabel: ic.notes.guideBlacklist,
          },
          {
            text: ic.notes.blacklistDynamicRes,
          },
        ],
      };
    case 'warp-v6':
      return {
        ip: '2a09:bac5:636a:183c::26a:c7',
        ipVersion: 'IPv6',
        isSelf,
        checkedAt: now,
        country: 'US',
        location: zh ? '美国 · 加利福尼亚 · 圣何塞' : `${countryName('US', locale)}, California, San Jose`,
        timezone: 'America/Los_Angeles',
        latitude: 37.3382,
        longitude: -121.8863,
        postal: '95113',
        cidr: '2a09:bac5::/32',
        rir: 'RIPE NCC',
        asn: 'AS13335',
        asnRole: 'content',
        asnDomain: 'cloudflare.com',
        registrant: { name: 'Cloudflare, Inc.', domain: 'cloudflare.com', country: 'US', sameAsAsn: true },
        bgp: { v4Prefixes: 2910, v6Prefixes: 1640 },
        operator: 'Cloudflare',
        orgName: 'Cloudflare, Inc.',
        rdns: '',
        usageType: 'hosting',
        accessType: 'unknown',
        sideTag: 'warp',
        asnType: 'hosting',
        companyType: 'hosting',
        origin: 'anycast',
        registryCountry: '',
        geoCountry: 'US',
        blacklists: [],
        proxyFlags: [],
        anonymity: { proxy: false, vpn: false, tor: false, relay: 'warp' },
        humanRatio: null,
        verdictTone: 'neutral',
        verdictTitle: ic.verdict.relayCleanTitle,
        notes: [],
      };
    case 'mobile-cgnat':
      return {
        ip: '223.104.212.45',
        ipVersion: 'IPv4',
        isSelf,
        checkedAt: now,
        country: 'CN',
        location: zh ? '中国 · 上海' : `${countryName('CN', locale)}, Shanghai`,
        timezone: 'Asia/Shanghai',
        latitude: 31.2304,
        longitude: 121.4737,
        postal: '200000',
        cidr: '223.104.208.0/20',
        rir: 'APNIC',
        asn: 'AS9808',
        asnRole: 'access',
        asnDomain: 'chinamobileltd.com',
        registrant: { name: 'China Mobile Communications Group', country: 'CN', sameAsAsn: true },
        bgp: { v4Prefixes: 1280, v6Prefixes: 340 },
        operator: zh ? '中国移动' : 'China Mobile',
        orgName: 'China Mobile Communications Group',
        rdns: '',
        usageType: 'cellular',
        accessType: 'mobile',
        sideTag: 'dual_isp',
        asnType: 'isp',
        companyType: 'isp',
        origin: 'native',
        registryCountry: 'CN',
        geoCountry: 'CN',
        blacklists: ['SpamCop'],
        isMobileCgnat: true,
        proxyFlags: [],
        anonymity: { proxy: false, vpn: false, tor: false, relay: '' },
        humanRatio: 91.4,
        verdictTone: 'caution',
        verdictTitle: ic.verdict.mobileCgnatTitle,
        notes: [
          {
            text: ic.notes.blacklistMobile('SpamCop'),
            guidePath: '/guides/dnsbl-ip-blacklist-check-explained/',
            guideLabel: ic.notes.guideBlacklist,
          },
        ],
      };
    case 'isp-fallback':
      return {
        ip: '116.228.1.1',
        ipVersion: 'IPv4',
        isSelf,
        checkedAt: now,
        country: 'CN',
        location: zh ? '中国 · 上海' : `${countryName('CN', locale)}, Shanghai`,
        timezone: 'Asia/Shanghai',
        latitude: 31.2304,
        longitude: 121.4737,
        postal: '200000',
        cidr: '116.224.0.0/13',
        rir: 'APNIC',
        asn: 'AS4812',
        asnRole: 'access',
        asnDomain: 'chinatelecom.com.cn',
        registrant: { name: 'China Telecom (Group)', country: 'CN', sameAsAsn: true },
        bgp: { v4Prefixes: 640, v6Prefixes: 96 },
        operator: zh ? '中国电信' : 'China Telecom',
        orgName: 'China Telecom (Group)',
        rdns: '',
        usageType: 'isp',
        accessType: 'unknown',
        asnType: 'isp',
        companyType: 'unknown',
        origin: 'native',
        registryCountry: 'CN',
        geoCountry: 'CN',
        blacklists: [],
        proxyFlags: [],
        anonymity: { proxy: false, vpn: false, tor: false, relay: '' },
        humanRatio: 84.6,
        verdictTone: 'clean',
        verdictTitle: ic.verdict.cleanIspTitle,
        notes: [],
      };
    case 'transit-net':
      return {
        ip: '154.54.1.1',
        ipVersion: 'IPv4',
        isSelf,
        checkedAt: now,
        country: 'DE',
        location: zh ? '德国 · 法兰克福' : `${countryName('DE', locale)}, Frankfurt`,
        timezone: 'Europe/Berlin',
        latitude: 50.1109,
        longitude: 8.6821,
        cidr: '154.54.0.0/16',
        rir: 'ARIN',
        asn: 'AS174',
        asnRole: 'transit',
        asnDomain: 'cogentco.com',
        registrant: { name: 'Cogent Communications', domain: 'cogentco.com', country: 'US', sameAsAsn: true },
        bgp: { v4Prefixes: 5120, v6Prefixes: 1480 },
        operator: 'Cogent Communications',
        orgName: 'Cogent Communications',
        rdns: '',
        usageType: 'transit',
        accessType: 'unknown',
        asnType: 'isp',
        companyType: 'unknown',
        origin: 'broadcast',
        registryCountry: 'US',
        geoCountry: 'DE',
        blacklists: [],
        proxyFlags: [],
        anonymity: { proxy: false, vpn: false, tor: false, relay: '' },
        humanRatio: 19.4,
        verdictTone: 'neutral',
        verdictTitle: ic.verdict.transitCleanTitle,
        notes: [],
      };
    case 'unknown-new':
      return {
        ip: '45.92.158.3',
        ipVersion: 'IPv4',
        isSelf,
        checkedAt: now,
        country: 'NL',
        location: countryName('NL', locale) || (zh ? '荷兰' : 'Netherlands'),
        timezone: '',
        latitude: 52.3676,
        longitude: 4.9041,
        cidr: '45.92.158.0/24',
        rir: 'RIPE NCC',
        asn: 'AS214943',
        asnRole: 'unknown',
        bgp: { v4Prefixes: 3, v6Prefixes: 1 },
        operator: 'Novanet B.V.',
        orgName: 'Novanet B.V.',
        rdns: '',
        usageType: 'unknown',
        accessType: 'unknown',
        asnType: 'unknown',
        companyType: 'unknown',
        origin: 'unknown',
        registryCountry: '',
        geoCountry: 'NL',
        blacklists: [],
        proxyFlags: [],
        anonymity: { proxy: false, vpn: false, tor: false, relay: '' },
        humanRatio: null,
        verdictTone: 'neutral',
        verdictTitle: ic.verdict.cleanNoAdverseTitle,
        notes: [],
      };
    case 'res-native':
    default:
      return {
        ip: '107.207.102.217',
        ipVersion: 'IPv4',
        isSelf,
        checkedAt: now,
        country: 'US',
        location: zh ? '美国 · 加利福尼亚 · 洛杉矶' : `${countryName('US', locale)}, California, Los Angeles`,
        timezone: 'America/Los_Angeles',
        latitude: 34.0522,
        longitude: -118.2437,
        postal: '90012',
        cidr: '107.207.96.0/19',
        rir: 'ARIN',
        asn: 'AS7018',
        asnRole: 'access',
        asnDomain: 'att.com',
        registrant: { name: 'AT&T Enterprises, LLC', domain: 'att.com', country: 'US', sameAsAsn: true },
        bgp: { v4Prefixes: 3210, v6Prefixes: 412 },
        operator: 'AT&T',
        orgName: 'AT&T Enterprises, LLC',
        rdns: '107-207-102-217.lightspeed.sntcca.sbcglobal.net',
        usageType: 'residential',
        accessType: 'fixed',
        sideTag: 'dual_isp',
        asnType: 'isp',
        companyType: 'isp',
        origin: 'native',
        registryCountry: 'US',
        geoCountry: 'US',
        blacklists: [],
        proxyFlags: [],
        anonymity: { proxy: false, vpn: false, tor: false, relay: '' },
        humanRatio: 83.2,
        verdictTone: 'clean',
        verdictTitle: ic.verdict.cleanResTitle,
        notes: [],
      };
  }
}

export function lookupIPDevDemoByAddress(ip: string, locale: Locale = 'zh-CN'): IPCheckProfile {
  const matched = resolveIPDevDemoId(ip);
  if (matched) {
    return buildIPDevDemoProfile(matched, locale, false);
  }
  let hash = 0;
  for (let i = 0; i < ip.length; i++) {
    hash = (hash * 31 + ip.charCodeAt(i)) >>> 0;
  }
  const preset = IP_DEV_DEMO_PRESETS[hash % IP_DEV_DEMO_PRESETS.length];
  const base = buildIPDevDemoProfile(preset.id, locale, false);
  return {
    ...base,
    ip,
    isSelf: false,
    checkedAt: Date.now(),
  };
}

export function buildIPDevDemoSelfV6(locale: Locale = 'zh-CN'): IPCheckProfile {
  const base = buildIPDevDemoProfile('res-native', locale, true);
  return {
    ...base,
    ip: '2600:1700:4a20:81c0::1a',
    ipVersion: 'IPv6',
    cidr: '2600:1700:4a20::/44',
    rdns: '',
  };
}

