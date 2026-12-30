#!/usr/bin/env node
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT_DIR = path.join(ROOT, 'client');
const FIXTURE_PATH = path.join(ROOT, 'scripts', 'fixtures', 'golden-projections.json');
const UPDATE = process.argv.includes('--update');
const LOCALES = ['zh-CN', 'en'];
const SCENARIOS = ['strict', 'daily'];

async function bundle(relEntry) {
  const esbuildUrl = pathToFileURL(path.join(CLIENT_DIR, 'node_modules', 'esbuild', 'lib', 'main.js')).href;
  const esbuild = await import(esbuildUrl);
  const built = await esbuild.build({
    entryPoints: [path.join(CLIENT_DIR, relEntry)],
    bundle: true, write: false, format: 'esm', platform: 'neutral', mainFields: ['module', 'main'],
  });
  return import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);
}

const priv = (over = {}) => ({
  is_vpn: false, is_proxy: false, is_residential_proxy: false, is_tor: false, is_tor_exit: false, is_relay: false, service: null, ...over,
});

const LOOKUP_FIXTURES = [
  ['us-att-native-dual', {
    ip: '107.207.102.217', ip_version: 4, is_self: false, routed: true, cidr: '107.207.99.0/22',
    country: 'US', country_name: '美国', region: '加利福尼亚', city: 'Irvine', timezone: 'America/Los_Angeles',
    isp: 'AT&T Enterprises, LLC', org: 'AT&T Enterprises, LLC', rdns: '107-207-102-217.lightspeed.irvnca.sbcglobal.net',
    usage_type: 'residential', access_type: 'fixed', side_tags: ['dual_isp'],
    asn: { number: 7018, name: 'ATT-INTERNET4', type: 'isp', role: 'access', rir: 'arin', domain: 'att.com', v4_prefixes: 2200, v6_prefixes: 140 },
    registrant: { name: 'AT&T Corp.', country: 'US', type: 'isp', same_as_asn: true },
    ip_origin: { status: 'native', rir: 'arin', registry_country: 'US', geo_country: 'US', asn_country: 'US' },
    privacy: priv(), blacklist_hits: [], human_ratio: 88.2, checked_at: 1798588800,
  }],
  ['hk-broadcast-vps', {
    ip: '103.135.248.10', ip_version: 4, is_self: false, routed: true, cidr: '103.135.248.0/22',
    country: 'HK', country_name: '香港', city: 'Hong Kong', timezone: 'Asia/Hong_Kong',
    isp: 'DMIT Cloud Services', org: 'DMIT Cloud Services', usage_type: 'hosting', access_type: 'unknown',
    asn: { number: 906, name: 'DMIT', type: 'hosting', role: 'hosting', rir: 'apnic', v4_prefixes: 120, v6_prefixes: 48 },
    registrant: { name: 'DMIT Inc.', country: 'US', type: 'hosting', same_as_asn: true },
    ip_origin: { status: 'broadcast', rir: 'arin', registry_country: 'US', geo_country: 'HK', asn_country: 'US', cross_rir: true },
    privacy: priv(), blacklist_hits: [], human_ratio: 6.4, checked_at: 1798588800,
  }],
  ['gb-leased-mixed-bl', {
    ip: '82.108.61.80', ip_version: 4, is_self: false, routed: true, cidr: '82.108.61.0/24',
    country: 'GB', country_name: '英国', city: 'London', timezone: 'Europe/London',
    isp: '91TELECOM LTD', org: '91TELECOM LTD', usage_type: 'hosting', access_type: 'unknown', side_tags: ['single_isp'],
    asn: { number: 197213, type: 'isp', role: 'mixed', rir: 'ripe', v4_prefixes: 14, v6_prefixes: 2 },
    registrant: { name: 'CloudLease Hosting Ltd', country: 'GB', type: 'hosting', same_as_asn: false },
    ip_origin: { status: 'leased', rir: 'ripe', registry_country: 'GB', geo_country: 'GB', asn_country: 'GB' },
    privacy: priv({ is_proxy: true }), blacklist_hits: ['zen.spamhaus.org'], human_ratio: 5.1, checked_at: 1798588800,
  }],
  ['cn-mobile-cgnat', {
    ip: '223.104.212.45', ip_version: 4, is_self: false, routed: true, cidr: '223.104.208.0/20',
    country: 'CN', country_name: '中国', region: '上海', timezone: 'Asia/Shanghai',
    isp: '中国移动', org: 'China Mobile Communications Group', usage_type: 'cellular', access_type: 'mobile', side_tags: ['dual_isp'],
    asn: { number: 9808, type: 'isp', role: 'access', rir: 'apnic', v4_prefixes: 1280, v6_prefixes: 340 },
    registrant: { name: 'China Mobile Communications Group', country: 'CN', type: 'isp', same_as_asn: true },
    ip_origin: { status: 'native', rir: 'apnic', registry_country: 'CN', geo_country: 'CN', asn_country: 'CN' },
    privacy: priv(), blacklist_hits: ['bl.spamcop.net'], human_ratio: 91.4, checked_at: 1798588800,
  }],
  ['us-warp-v6', {
    ip: '2a09:bac5:636a:183c::26a:c7', ip_version: 6, is_self: false, routed: true, cidr: '2a09:bac5::/32',
    country: 'US', country_name: '美国', city: 'San Jose', timezone: 'America/Los_Angeles',
    isp: 'Cloudflare', org: 'Cloudflare, Inc.', usage_type: 'hosting', access_type: 'unknown', side_tags: ['warp'],
    asn: { number: 13335, type: 'hosting', role: 'content', rir: 'ripe', v4_prefixes: 2910, v6_prefixes: 1640 },
    ip_origin: { status: 'anycast', rir: 'ripe', geo_country: 'US', asn_country: 'US' },
    privacy: priv({ is_relay: true, service: 'cloudflare_warp' }), blacklist_hits: [], human_ratio: null, checked_at: 1798588800,
  }],
  ['us-transit-unavail', {
    ip: '38.100.1.10', ip_version: 4, is_self: false, routed: true, country: 'US', timezone: '',
    isp: 'Cogent Communications', org: 'Cogent Communications', usage_type: 'unknown', access_type: 'unknown',
    asn: { number: 174, type: 'isp', role: 'transit', rir: 'arin' }, ip_origin: { status: 'unknown', rir: 'arin' },
    privacy: { is_vpn: null, is_proxy: null, is_residential_proxy: null, is_tor: null, is_tor_exit: null, is_relay: null, service: null },
    blacklist_hits: [], reputation_unavailable: true, human_ratio: null, checked_at: 1798588800,
  }],
];

const EXIT_FIXTURES = [
  ['exit-res-native', {
    ip: '107.207.102.217', country: 'US', country_name: '美国', region: '加利福尼亚', city: 'Irvine', timezone: 'America/Los_Angeles',
    asn: 'AS7018', isp: 'AT&T', org: 'AT&T Enterprises, LLC', usage_type: 'residential', access_type: 'fixed',
    isp_class: 'dual_isp', side_tags: ['dual_isp'], asn_type: 'isp', asn_role: 'access', company_type: 'isp',
    ip_origin: { status: 'native', rir: 'arin', registry_country: 'US', geo_country: 'US', asn_country: 'US' },
    human_ratio: 88.2, blacklist_hits: [],
  }],
  ['exit-vps-broadcast', {
    ip: '103.135.248.10', country: 'HK', city: 'Hong Kong', timezone: 'Asia/Hong_Kong',
    asn: 'AS906', isp: 'DMIT', org: 'DMIT Cloud Services', usage_type: 'hosting', is_hosting: true,
    asn_type: 'hosting', asn_role: 'hosting', company_type: 'hosting',
    ip_origin: { status: 'broadcast', rir: 'arin', registry_country: 'US', geo_country: 'HK', asn_country: 'US' },
    human_ratio: 6.4,
  }],
  ['exit-leased-proxy', {
    ip: '82.108.61.80', country: 'GB', city: 'London', timezone: 'Europe/London',
    asn: 'AS197213', isp: '91TELECOM LTD', usage_type: 'hosting', is_hosting: true, is_proxy: true,
    isp_class: 'single_isp', asn_type: 'isp', company_type: 'hosting',
    ip_origin: { status: 'leased', rir: 'ripe', registry_country: 'GB', geo_country: 'GB', asn_country: 'GB' },
    blacklist_hits: ['zen.spamhaus.org'], human_ratio: 5.1,
  }],
  ['exit-mobile-cgnat', {
    ip: '223.104.212.45', country: 'CN', region: '上海', timezone: 'Asia/Shanghai',
    asn: 'AS9808', isp: '中国移动', usage_type: 'cellular', access_type: 'mobile', is_mobile: true,
    isp_class: 'dual_isp', asn_type: 'isp', company_type: 'isp',
    ip_origin: { status: 'native', rir: 'apnic', registry_country: 'CN', geo_country: 'CN', asn_country: 'CN' },
    blacklist_hits: ['bl.spamcop.net'], human_ratio: 91.4,
  }],
  ['exit-warp-v6', {
    ip: '2a09:bac5:636a:183c::26a:c7', country: 'US', city: 'San Jose', timezone: 'America/Los_Angeles',
    asn: 'AS13335', isp: 'Cloudflare', org: 'Cloudflare, Inc.', usage_type: 'hosting', is_hosting: true,
    is_warp: true, is_relay: true, relay_provider: 'cloudflare_warp', side_tags: ['warp'],
    ip_origin: { status: 'anycast', rir: 'ripe', geo_country: 'US', asn_country: 'US' },
  }],
  ['exit-satellite-icloud', {
    ip: '172.224.224.10', country: 'US', city: 'Los Angeles', timezone: 'America/Los_Angeles',
    asn: 'AS714', isp: 'Apple Inc.', usage_type: 'residential', usage_type_raw: 'satellite',
    is_relay: true, relay_provider: 'icloud_private_relay',
    ip_origin: { status: 'anycast', rir: 'arin', geo_country: 'US', asn_country: 'US' },
  }],
];

function summarizeHome(r) {
  const { grade, anomalyCount, middleYellowCount, outerHintCount, outerUnknownCount, connClean, cleanQuadrants } = r.radarSummary.grade;
  const id = r.identity;
  return {
    scenario: r.scenario, verdict: r.verdict, modes: r.modes, channels: r.channels,
    grade: { grade, anomalyCount, middleYellowCount, outerHintCount, outerUnknownCount, connClean, cleanQuadrants },
    identity: {
      masked: id.masked, geo: id.geo, countryCode: id.countryCode, asn: id.asn, org: id.org,
      ipType: id.ipType, usageLabel: id.usageLabel, flags: id.flags, isICloudRelay: id.isICloudRelay,
      exitTag: id.exitTag ?? null, fraudScore: id.fraudScore, fraudScoreAvailable: id.fraudScoreAvailable,
      blacklist: id.blacklist, secondaryFamily: id.secondaryFamily ?? null, secondaryLeaked: id.secondaryLeaked ?? false,
    },
    findings: r.findings.map((f) => ({ id: f.id, severity: f.severity, title: f.title })),
    leaks: r.leaks.map((l) => ({ key: l.key, state: l.state, value: l.value })),
    consistency: r.consistency.map((c) => ({ key: c.key, state: c.state, value: c.value })),
    rtt: r.rtt ?? null,
  };
}

function summarizeProfile(p, ledger, checklist) {
  return {
    profile: {
      usageType: p.usageType, accessType: p.accessType, sideTag: p.sideTag ?? null,
      asnType: p.asnType, companyType: p.companyType, origin: p.origin,
      verdictTone: p.verdictTone, verdictTitle: p.verdictTitle,
      isMobileCgnat: Boolean(p.isMobileCgnat), blacklists: p.blacklists, proxyFlags: p.proxyFlags,
      anonymity: p.anonymity, notes: p.notes,
    },
    ledger: { ...ledger, timezone: { value: ledger.timezone.value, tone: ledger.timezone.tone } },
    checklist,
  };
}

async function computeSnapshot() {
  const [demo, reportMod, ipMod] = await Promise.all([
    bundle('src/lib/devDemo.ts'), bundle('src/lib/report.ts'), bundle('src/lib/ipCheck.ts'),
  ]);
  const home = {};
  for (const preset of demo.DEV_DEMO_PRESETS) {
    for (const scenario of SCENARIOS) {
      for (const locale of LOCALES) {
        const scan = demo.buildDevDemoScan(preset.id, scenario, locale);
        scan.processed_at = '2026-12-30T00:00:00.000Z';
        home[`${preset.id}|${scenario}|${locale}`] = summarizeHome(
          reportMod.buildReport(scan, demo.buildDevDemoCollectors(preset.id), locale),
        );
      }
    }
  }
  const ipCheck = {};
  for (const [prefix, fixtures, fn] of [
    ['lookup', LOOKUP_FIXTURES, ipMod.profileFromLookupResponse],
    ['exit', EXIT_FIXTURES, ipMod.profileFromLiveExit],
  ]) {
    for (const [name, fixture] of fixtures) {
      for (const locale of LOCALES) {
        const p = fn(fixture, locale);
        ipCheck[`${prefix}|${name}|${locale}`] = summarizeProfile(
          p, ipMod.buildLedgerViewModel(p, locale), ipMod.buildReputationChecklist(p, locale),
        );
      }
    }
  }
  return { home, ipCheck };
}

const actual = JSON.parse(JSON.stringify(await computeSnapshot()));
const homeCount = Object.keys(actual.home).length;
const ipCount = Object.keys(actual.ipCheck).length;

if (UPDATE) {
  mkdirSync(path.dirname(FIXTURE_PATH), { recursive: true });
  writeFileSync(FIXTURE_PATH, `${JSON.stringify(actual, null, 2)}\n`, 'utf8');
  console.log(`Golden snapshot updated: ${homeCount} home + ${ipCount} ipCheck = ${homeCount + ipCount} cases -> ${path.relative(ROOT, FIXTURE_PATH)}`);
} else {
  if (!existsSync(FIXTURE_PATH)) {
    console.error(`Missing golden fixture: ${path.relative(ROOT, FIXTURE_PATH)} (run with --update)`);
    process.exit(1);
  }
  const expected = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8'));
  const mismatches = [];
  for (const group of ['home', 'ipCheck']) {
    for (const k of [...new Set([...Object.keys(expected[group]), ...Object.keys(actual[group])])].sort()) {
      try {
        assert.deepStrictEqual(actual[group][k], expected[group][k]);
      } catch (err) {
        mismatches.push(`${group}[${k}]: ${err.message.split('\n').slice(0, 6).join(' | ')}`);
      }
    }
  }
  if (mismatches.length > 0) {
    console.error(`Golden check FAILED (${mismatches.length} mismatch(es)):`);
    for (const msg of mismatches.slice(0, 12)) console.error(`  - ${msg}`);
    process.exit(1);
  }
  console.log(`Golden check PASSED (${homeCount} home + ${ipCount} ipCheck = ${homeCount + ipCount} cases, 0 diff).`);
}
