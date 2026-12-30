import { countryName, getMessages, isChineseLocale, type Locale } from '../i18n';
import type { IPCheckProfile } from './ipCheck';

interface IPDevDemoPreset {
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

const CLEAN_ANON = { proxy: false, vpn: false, tor: false, relay: '' as const };

export function buildIPDevDemoProfile(presetId: string, locale: Locale = 'zh-CN', isSelf = false): IPCheckProfile {
  const m = getMessages(locale);
  const ic = m.ipCheck;
  const zh = isChineseLocale(locale);
  const checkedAt = Date.now();

  switch (presetId) {
    case 'vps-native':
      return {
        ip: '138.201.81.199', ipVersion: 'IPv4', isSelf, checkedAt, country: 'DE',
        location: zh ? '德国 · 法兰克福' : `${countryName('DE', locale)}, Frankfurt`,
        timezone: 'Europe/Berlin', latitude: 50.1109, longitude: 8.6821, postal: '60311',
        cidr: '138.201.0.0/16', rir: 'RIPE NCC', asn: 'AS24940', asnRole: 'hosting', asnDomain: 'hetzner.com',
        registrant: { name: 'Hetzner Online GmbH', domain: 'hetzner.com', country: 'DE', sameAsAsn: true },
        bgp: { v4Prefixes: 186, v6Prefixes: 94 },
        operator: 'Hetzner Online', orgName: 'Hetzner Online GmbH', rdns: 'static.199.81.201.138.clients.your-server.de',
        usageType: 'hosting', accessType: 'unknown', asnType: 'hosting', companyType: 'hosting',
        origin: 'native', registryCountry: 'DE', geoCountry: 'DE',
        blacklists: [], proxyFlags: [], anonymity: CLEAN_ANON, humanRatio: 8.2,
        verdictTone: 'neutral', verdictTitle: ic.verdict.vpsNativeCleanTitle, notes: [],
      };
    case 'vps-clean':
      return {
        ip: '52.68.100.232', ipVersion: 'IPv4', isSelf, checkedAt, country: 'JP',
        location: zh ? '日本 · 东京' : `${countryName('JP', locale)}, Tokyo`,
        timezone: 'Asia/Tokyo', latitude: 35.6762, longitude: 139.6503, postal: '100-0001',
        cidr: '52.68.0.0/15', rir: 'ARIN', asn: 'AS16509', asnRole: 'content', asnDomain: 'amazon.com',
        registrant: { name: 'Amazon.com, Inc.', domain: 'amazon.com', country: 'US', sameAsAsn: true },
        bgp: { v4Prefixes: 4820, v6Prefixes: 1340 },
        operator: 'Amazon AWS', orgName: 'Amazon.com, Inc.', rdns: 'ec2-52-68-100-232.ap-northeast-1.compute.amazonaws.com',
        usageType: 'hosting', accessType: 'unknown', asnType: 'hosting', companyType: 'hosting',
        origin: 'broadcast', registryCountry: 'US', geoCountry: 'JP',
        blacklists: [], proxyFlags: [], anonymity: CLEAN_ANON, humanRatio: 5.5,
        verdictTone: 'neutral', verdictTitle: ic.verdict.vpsBroadcastTitle, notes: [],
      };
    case 'dc-leased':
      return {
        ip: '82.108.61.80', ipVersion: 'IPv4', isSelf, checkedAt, country: 'GB',
        location: zh ? '英国 · 伦敦' : `${countryName('GB', locale)}, London`,
        timezone: 'Europe/London', latitude: 51.5074, longitude: -0.1278, postal: 'EC2N',
        cidr: '82.108.61.0/24', rir: 'RIPE NCC', asn: 'AS197213', asnRole: 'mixed',
        registrant: { name: 'CloudLease Hosting Ltd', domain: 'cloudlease.uk', country: 'GB', sameAsAsn: false },
        bgp: { v4Prefixes: 14, v6Prefixes: 2 },
        operator: '91TELECOM LTD', orgName: '91TELECOM LTD', rdns: '',
        usageType: 'hosting', accessType: 'unknown', sideTag: 'single_isp', asnType: 'isp', companyType: 'hosting',
        origin: 'leased', registryCountry: 'GB', geoCountry: 'GB',
        blacklists: ['Spamhaus'], proxyFlags: [m.common.privacyFlags.proxy],
        anonymity: { proxy: true, vpn: false, tor: false, relay: '' }, humanRatio: 6.4,
        verdictTone: 'flagged', verdictTitle: ic.verdict.leasedFlaggedTitle,
        notes: [
          { text: ic.notes.leased, guidePath: '/guides/datacenter-vs-residential-ip/', guideLabel: ic.notes.guideDc },
          { text: ic.notes.blacklistHit('Spamhaus'), guidePath: '/guides/dnsbl-ip-blacklist-check-explained/', guideLabel: ic.notes.guideBlacklist },
        ],
      };
    case 'res-bl':
      return {
        ip: '114.32.88.14', ipVersion: 'IPv4', isSelf, checkedAt, country: 'TW',
        location: zh ? '中国台湾 · 台北' : `${countryName('TW', locale)}, Taipei`,
        timezone: 'Asia/Taipei', latitude: 25.033, longitude: 121.5654, postal: '100',
        cidr: '114.32.0.0/14', rir: 'APNIC', asn: 'AS3462', asnRole: 'access', asnDomain: 'hinet.net',
        registrant: { name: 'Chunghwa Telecom Co., Ltd.', domain: 'cht.com.tw', country: 'TW', sameAsAsn: true },
        bgp: { v4Prefixes: 892, v6Prefixes: 118 },
        operator: zh ? '中华电信 HiNet' : 'Chunghwa Telecom (HiNet)', orgName: 'Chunghwa Telecom Co., Ltd.',
        rdns: '114-32-88-14.hinet-ip.hinet.net',
        usageType: 'residential', accessType: 'fixed', sideTag: 'dual_isp', asnType: 'isp', companyType: 'isp',
        origin: 'native', registryCountry: 'TW', geoCountry: 'TW',
        blacklists: ['Barracuda'], proxyFlags: [], anonymity: CLEAN_ANON, humanRatio: 73.8,
        verdictTone: 'flagged', verdictTitle: ic.verdict.resBlacklistTitle,
        notes: [
          { text: ic.notes.blacklistHit('Barracuda'), guidePath: '/guides/dnsbl-ip-blacklist-check-explained/', guideLabel: ic.notes.guideBlacklist },
          { text: ic.notes.blacklistDynamicRes },
        ],
      };
    case 'warp-v6':
      return {
        ip: '2a09:bac5:636a:183c::26a:c7', ipVersion: 'IPv6', isSelf, checkedAt, country: 'US',
        location: zh ? '美国 · 加利福尼亚 · 圣何塞' : `${countryName('US', locale)}, California, San Jose`,
        timezone: 'America/Los_Angeles', latitude: 37.3382, longitude: -121.8863, postal: '95113',
        cidr: '2a09:bac5::/32', rir: 'RIPE NCC', asn: 'AS13335', asnRole: 'content', asnDomain: 'cloudflare.com',
        registrant: { name: 'Cloudflare, Inc.', domain: 'cloudflare.com', country: 'US', sameAsAsn: true },
        bgp: { v4Prefixes: 2910, v6Prefixes: 1640 },
        operator: 'Cloudflare', orgName: 'Cloudflare, Inc.', rdns: '',
        usageType: 'hosting', accessType: 'unknown', sideTag: 'warp', asnType: 'hosting', companyType: 'hosting',
        origin: 'anycast', registryCountry: '', geoCountry: 'US',
        blacklists: [], proxyFlags: [], anonymity: { proxy: false, vpn: false, tor: false, relay: 'warp' }, humanRatio: null,
        verdictTone: 'neutral', verdictTitle: ic.verdict.relayCleanTitle, notes: [],
      };
    case 'mobile-cgnat':
      return {
        ip: '223.104.212.45', ipVersion: 'IPv4', isSelf, checkedAt, country: 'CN',
        location: zh ? '中国 · 上海' : `${countryName('CN', locale)}, Shanghai`,
        timezone: 'Asia/Shanghai', latitude: 31.2304, longitude: 121.4737, postal: '200000',
        cidr: '223.104.208.0/20', rir: 'APNIC', asn: 'AS9808', asnRole: 'access', asnDomain: 'chinamobileltd.com',
        registrant: { name: 'China Mobile Communications Group', country: 'CN', sameAsAsn: true },
        bgp: { v4Prefixes: 1280, v6Prefixes: 340 },
        operator: zh ? '中国移动' : 'China Mobile', orgName: 'China Mobile Communications Group', rdns: '',
        usageType: 'cellular', accessType: 'mobile', sideTag: 'dual_isp', asnType: 'isp', companyType: 'isp',
        origin: 'native', registryCountry: 'CN', geoCountry: 'CN',
        blacklists: ['SpamCop'], isMobileCgnat: true, proxyFlags: [], anonymity: CLEAN_ANON, humanRatio: 91.4,
        verdictTone: 'caution', verdictTitle: ic.verdict.mobileCgnatTitle,
        notes: [{ text: ic.notes.blacklistMobile('SpamCop'), guidePath: '/guides/dnsbl-ip-blacklist-check-explained/', guideLabel: ic.notes.guideBlacklist }],
      };
    case 'isp-fallback':
      return {
        ip: '116.228.1.1', ipVersion: 'IPv4', isSelf, checkedAt, country: 'CN',
        location: zh ? '中国 · 上海' : `${countryName('CN', locale)}, Shanghai`,
        timezone: 'Asia/Shanghai', latitude: 31.2304, longitude: 121.4737, postal: '200000',
        cidr: '116.224.0.0/13', rir: 'APNIC', asn: 'AS4812', asnRole: 'access', asnDomain: 'chinatelecom.com.cn',
        registrant: { name: 'China Telecom (Group)', country: 'CN', sameAsAsn: true },
        bgp: { v4Prefixes: 640, v6Prefixes: 96 },
        operator: zh ? '中国电信' : 'China Telecom', orgName: 'China Telecom (Group)', rdns: '',
        usageType: 'isp', accessType: 'unknown', asnType: 'isp', companyType: 'unknown',
        origin: 'native', registryCountry: 'CN', geoCountry: 'CN',
        blacklists: [], proxyFlags: [], anonymity: CLEAN_ANON, humanRatio: 84.6,
        verdictTone: 'clean', verdictTitle: ic.verdict.cleanIspTitle, notes: [],
      };
    case 'transit-net':
      return {
        ip: '154.54.1.1', ipVersion: 'IPv4', isSelf, checkedAt, country: 'DE',
        location: zh ? '德国 · 法兰克福' : `${countryName('DE', locale)}, Frankfurt`,
        timezone: 'Europe/Berlin', latitude: 50.1109, longitude: 8.6821,
        cidr: '154.54.0.0/16', rir: 'ARIN', asn: 'AS174', asnRole: 'transit', asnDomain: 'cogentco.com',
        registrant: { name: 'Cogent Communications', domain: 'cogentco.com', country: 'US', sameAsAsn: true },
        bgp: { v4Prefixes: 5120, v6Prefixes: 1480 },
        operator: 'Cogent Communications', orgName: 'Cogent Communications', rdns: '',
        usageType: 'transit', accessType: 'unknown', asnType: 'isp', companyType: 'unknown',
        origin: 'broadcast', registryCountry: 'US', geoCountry: 'DE',
        blacklists: [], proxyFlags: [], anonymity: CLEAN_ANON, humanRatio: 19.4,
        verdictTone: 'neutral', verdictTitle: ic.verdict.transitCleanTitle, notes: [],
      };
    case 'unknown-new':
      return {
        ip: '45.92.158.3', ipVersion: 'IPv4', isSelf, checkedAt, country: 'NL',
        location: countryName('NL', locale) || (zh ? '荷兰' : 'Netherlands'),
        timezone: '', latitude: 52.3676, longitude: 4.9041,
        cidr: '45.92.158.0/24', rir: 'RIPE NCC', asn: 'AS214943', asnRole: 'unknown',
        bgp: { v4Prefixes: 3, v6Prefixes: 1 },
        operator: 'Novanet B.V.', orgName: 'Novanet B.V.', rdns: '',
        usageType: 'unknown', accessType: 'unknown', asnType: 'unknown', companyType: 'unknown',
        origin: 'unknown', registryCountry: '', geoCountry: 'NL',
        blacklists: [], proxyFlags: [], anonymity: CLEAN_ANON, humanRatio: null,
        verdictTone: 'neutral', verdictTitle: ic.verdict.cleanNoAdverseTitle, notes: [],
      };
    case 'res-native':
    default:
      return {
        ip: '107.207.102.217', ipVersion: 'IPv4', isSelf, checkedAt, country: 'US',
        location: zh ? '美国 · 加利福尼亚 · 洛杉矶' : `${countryName('US', locale)}, California, Los Angeles`,
        timezone: 'America/Los_Angeles', latitude: 34.0522, longitude: -118.2437, postal: '90012',
        cidr: '107.207.96.0/19', rir: 'ARIN', asn: 'AS7018', asnRole: 'access', asnDomain: 'att.com',
        registrant: { name: 'AT&T Enterprises, LLC', domain: 'att.com', country: 'US', sameAsAsn: true },
        bgp: { v4Prefixes: 3210, v6Prefixes: 412 },
        operator: 'AT&T', orgName: 'AT&T Enterprises, LLC',
        rdns: '107-207-102-217.lightspeed.sntcca.sbcglobal.net',
        usageType: 'residential', accessType: 'fixed', sideTag: 'dual_isp', asnType: 'isp', companyType: 'isp',
        origin: 'native', registryCountry: 'US', geoCountry: 'US',
        blacklists: [], proxyFlags: [], anonymity: CLEAN_ANON, humanRatio: 83.2,
        verdictTone: 'clean', verdictTitle: ic.verdict.cleanResTitle, notes: [],
      };
  }
}

export function lookupIPDevDemoByAddress(ip: string, locale: Locale = 'zh-CN'): IPCheckProfile {
  const matched = resolveIPDevDemoId(ip);
  if (matched) return buildIPDevDemoProfile(matched, locale, false);
  let hash = 0;
  for (let i = 0; i < ip.length; i++) hash = (hash * 31 + ip.charCodeAt(i)) >>> 0;
  const preset = IP_DEV_DEMO_PRESETS[hash % IP_DEV_DEMO_PRESETS.length];
  return { ...buildIPDevDemoProfile(preset.id, locale, false), ip, isSelf: false, checkedAt: Date.now() };
}

export function buildIPDevDemoSelfV6(locale: Locale = 'zh-CN'): IPCheckProfile {
  const base = buildIPDevDemoProfile('res-native', locale, true);
  return { ...base, ip: '2600:1700:4a20:81c0::1a', ipVersion: 'IPv6', cidr: '2600:1700:4a20::/44', rdns: '' };
}
