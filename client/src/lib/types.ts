import type { CollectorResult, RTTData } from './collectors/types';
import type { IPOriginStatus, PublicUsageType, UsageType } from './generated/apiContracts';

export type { CollectorResult, IPOriginStatus, PublicUsageType, UsageType };
export type ScanScenario = 'strict' | 'daily';

export interface TCPConnectionInfo {
  peer_mss?: number;
  est_mtu?: number;
  server_mtu?: number;
  mtu_clamped?: boolean;
  ip_version?: number;
  characteristic?: ConnectionCharacteristic;
}

export type AccessType = 'fixed' | 'mobile' | 'satellite' | 'dialup' | 'unknown';

export interface LocalizedGeo {
  country_name?: string;
  region?: string;
  city?: string;
  isp?: string;
}

export interface IPPrivacyFlags {
  is_vpn?: boolean | null;
  is_proxy?: boolean | null;
  is_residential_proxy?: boolean | null;
  is_tor?: boolean | null;
  is_tor_exit?: boolean | null;
  is_relay?: boolean | null;
  service?: string | null;
}

export interface IPASNDetail {
  number?: number;
  name?: string;
  as_name?: string;
  org?: string;
  org_name?: string;
  domain?: string;
  country?: string;
  rir?: string;
  type?: string;
  role?: string;
  is_mixed?: boolean;
  canonical_brand?: string;
  v4_prefixes?: number;
  v6_prefixes?: number;
  customers?: number;
}

export interface IPRegistrantDetail {
  name?: string;
  domain?: string;
  country?: string;
  type?: string;
  same_as_asn?: boolean;
}

export interface IPBgpDetail {
  v4_prefixes?: number;
  v6_prefixes?: number;
  customers?: number;
}

export interface IPLookupResponse {
  ip: string;
  ip_version: number;
  is_self: boolean;
  routed: boolean;
  cidr?: string;
  country?: string;
  country_name?: string;
  region?: string;
  city?: string;
  postal?: string;
  timezone?: string;
  latitude?: number;
  longitude?: number;
  isp?: string;
  org?: string;
  rdns?: string;
  usage_type: string;
  access_type?: AccessType;
  side_tags?: string[];
  asn?: IPASNDetail;
  registrant?: IPRegistrantDetail;
  ip_origin?: IPOrigin;
  privacy?: IPPrivacyFlags;
  blacklist_hits?: string[];
  reputation_unavailable?: boolean;
  human_ratio?: number | null;
  checked_at?: number;
}

export interface IPOrigin {
  status: IPOriginStatus;
  rir?: string;
  registry_country?: string;
  geo_country?: string;
  asn_country?: string;
  cross_rir?: boolean;
}

export interface NetworkIdentity {
  ip: string;
  hostname?: string;
  country: string;
  country_name?: string;
  city?: string;
  region?: string;
  postal?: string;
  timezone?: string;
  latitude?: number;
  longitude?: number;
  geo_zh?: LocalizedGeo;
  geo_en?: LocalizedGeo;
  cidr?: string;
  rir?: string;
  asn: string;
  asn_domain?: string;
  org?: string;
  isp?: string;
  rdns?: string;
  needs_deep_scan?: boolean;
  registrant?: IPRegistrantDetail;
  bgp?: IPBgpDetail;
  blacklist_hits?: string[];
  blacklist_sources?: string[];
  fraud_score?: number;
  fraud_score_known?: boolean;
  usage_type: UsageType;
  usage_type_raw?: string;
  access_type?: AccessType;
  confidence?: number;
  detect_method?: string;
  human_ratio?: number;
  connection?: TCPConnectionInfo;
  ip_origin?: IPOrigin;
  source?: string;
  tier?: string;
  fetched_at?: string;
  is_vpn?: boolean;
  is_proxy?: boolean;
  is_residential_proxy?: boolean;
  is_tor?: boolean;
  is_tor_exit?: boolean;
  is_relay?: boolean;
  relay_provider?: string;
  is_warp?: boolean;
  is_cdn?: boolean;
  asn_type?: string;
  asn_role?: string;
  company_type?: string;
  isp_class?: 'dual_isp' | 'single_isp';
  side_tags?: string[];
  privacy?: IPPrivacyFlags;
  is_hosting?: boolean;
  is_mobile?: boolean;
  is_anonymous?: boolean;
}

export type IPUsageKind =
  | 'residential'
  | 'isp'
  | 'cellular'
  | 'mobile'
  | 'hosting'
  | 'datacenter'
  | 'business'
  | 'education'
  | 'government'
  | 'satellite'
  | 'traveler'
  | 'relay'
  | 'unknown';

export interface FingerprintHookAudit {
  status: 'SAFE' | 'DANGER';
  methods: string[];
}

export type IPIntel = NetworkIdentity;

export interface FPJSAudit {
  hook: FingerprintHookAudit;
}

export interface ScanRequest {
  scan_id: string;
  scenario: ScanScenario;
  fingerprint: Record<string, unknown>;
  environment: Record<string, unknown>;
  leaks: Record<string, unknown>;
  fpjs_audit?: FPJSAudit;
  network?: { rtt?: CollectorResult<RTTData> };
  create_dns_test?: boolean;
}

export interface IdentityAnalysis {
  ip_type: IPUsageKind;
  ip_type_confidence: number;
  verdict: 'residential_pass' | 'datacenter_fail' | 'relay_notice' | 'gray_unknown';
  fraud_score: number;
  fraud_score_known?: boolean;
  is_proxy: boolean;
  is_vpn: boolean;
  is_tor: boolean;
  is_relay?: boolean;
  relay_provider?: string;
  is_hosting: boolean;
  human_ratio?: number;
  blacklist_hits: string[];
  is_tor_exit?: boolean;
}

export interface FingerprintAnalysis {
  canvas: { status: 'native' | 'noise' | 'blocked' | 'unknown'; is_stable: boolean; is_hooked: boolean };
  audio: { status: 'native' | 'blocked' | 'unknown'; is_hooked: boolean };
  webgl: {
    status: 'match' | 'mismatch' | 'unknown';
    mismatch_code?: string;
    mismatch_reason?: string;
    vendor_matches_ua: boolean;
  };
  overall_status: 'native' | 'protected' | 'conflict' | 'unknown';
}

export interface PrivacyAnalysis {
  webrtc: {
    status: 'safe' | 'warning' | 'danger' | 'blocked';
    reason?: string;
    leaked_ips: string[];
    leaked_types?: string[];
    matches_exit_ip: boolean;
  };
  dns: { status: 'safe' | 'danger' | 'unknown' | 'blocked'; matches_exit_ip: boolean; country?: string; isp?: string; assessment?: DNSVerdict };
  ipv6: { status: 'safe' | 'danger' | 'unknown' | 'disabled'; address?: string };
  overall_status: 'safe' | 'warning' | 'danger' | 'disabled';
}

export interface TimezoneCheck {
  passed: boolean;
  browser: string;
  expected: string;
}

export interface LanguageCheck {
  passed: boolean;
  browser: string;
  expected: string[];
  ip_country: string;
}

export interface ConsistencyChecks {
  timezone: TimezoneCheck;
  language: LanguageCheck;
}

export interface AutomationAnalysis {
  webdriver_detected: boolean;
  hooked_methods?: string[];
  automation_traces: string[];
  overall_status: 'safe' | 'suspicious' | 'detected';
}

export interface ScanAnalysis {
  identity: IdentityAnalysis;
  fingerprint: FingerprintAnalysis;
  privacy: PrivacyAnalysis;
  consistency: ConsistencyChecks;
  automation: AutomationAnalysis;
  rtt?: RTTAnalysis;
}

export type ConnectionCharacteristic =
  | 'no_obvious_anomalies'
  | 'pppoe'
  | 'low_mtu'
  | 'suspected_tunneling'
  | 'suspected_proxy_relay'
  | 'inconclusive';

export interface RTTAnalysis {
  status: 'ok' | 'partial' | 'unavailable';
  client_min_ms?: number;
  client_median_ms?: number;
  client_jitter_ms?: number;
  server_tcp_ms?: number;
  server_tcp_min_ms?: number;
  server_rtt_var_ms?: number;
  delta_min_ms?: number;
  geo_min_ms?: number;
  geo_distance_km?: number;
  geo_violation?: boolean;
  geo_source?: string;
  connect_ms?: number;
  conn_reused?: boolean;
  peer_mss?: number;
  est_mtu?: number;
  server_mtu?: number;
  mtu_clamped?: boolean;
  ip_version?: number;
  tcp_timestamps?: boolean;
  peer_wscale?: number;
  characteristics?: ConnectionCharacteristic[];
}

export interface ScanServerData {
  client_ip: string;
  ip_intel?: IPIntel;
  http_version?: string;
}

export type RadarChannelKey = 'exit_class' | 'exit_reputation' | 'leak' | 'browser';
export type ChannelState = 'coherent' | 'scoped_pass' | 'contradiction' | 'leak' | 'unknown' | 'exempt';
export type RadarGrade = 'SS' | 'S' | 'A' | 'B' | 'C' | 'D' | '?';
export type HumanTrafficTier = 'high_human' | 'neutral' | 'high_auto_cloud';

export interface ScanResponse {
  scan_id: string;
  status: string;
  scenario?: ScanScenario;
  analysis: ScanAnalysis;
  server_data: ScanServerData;
  processed_at: string;
  processing_time_ms: number;
  dns_test?: DNSLeakTestResponse;
}

export interface DNSLeakTestResponse {
  id: string;
  test_domain: string;
  created_at: string;
  expires_at: string;
}

export interface DNSECSSubnet {
  subnet: string;
  country?: string;
  isp?: string;
  asn?: string;
  network_type?: 'public' | 'access' | 'hosting';
  suspect?: boolean;
}

export interface DNSQuery {
  ip: string;
  country: string;
  isp: string;
  asn?: string;
  network_type?: 'public' | 'access' | 'hosting';
  ecs?: DNSECSSubnet;
  queried_at: string;
}

export interface DNSLeakResult {
  id: string;
  leaked: boolean;
  level: 'safe' | 'warning' | 'danger' | 'unknown';
  dns_servers: DNSQuery[];
  expected_country: string;
  actual_countries: string[];
  recommendation: string;
  assessment?: DNSVerdict;
  scan?: ScanResponse;
}

export interface DNSVerdict {
  policy_version?: number;
  state: 'suspected' | 'clear' | 'unknown' | 'unobserved';
  reason: string;
  networks?: string[];
  suspect_ips?: string[];
}

export interface DNSExit {
  ip: string;
  country: string;
  network: string;
  asn?: string;
  type?: 'proxy' | 'hosting' | 'access';
  usageKind?: IPUsageKind;
}

export type DNSResolver = Omit<DNSQuery, 'queried_at'> & { rounds: number; round_ids?: number[] };

export interface DNSAssessmentInput {
  exit: DNSExit | null;
  resolvers: DNSResolver[];
  observed_rounds: number;
  total_rounds: number;
}

export interface DNSAssessmentResult {
  verdict: DNSVerdict;
  exit: DNSExit | null;
  resolvers: DNSResolver[];
}

export type WebRTCCandidateRelation =
  | 'matches-exit'
  | 'same-prefix'
  | 'dual-stack'
  | 'same-network'
  | 'leak';

export interface WebRTCNetworkInfo {
  ip: string;
  country?: string;
  network?: string;
  asn?: string;
  type?: 'proxy' | 'hosting' | 'access';
  relation?: WebRTCCandidateRelation;
}

export interface WebRTCAssessmentResponse {
  policy_version: number;
  verdict: {
    policy_version: number;
    state: 'clear' | 'leaked' | 'unknown';
    reason: string;
    suspect_ips: string[];
  };
  exit?: WebRTCNetworkInfo;
  candidates: WebRTCNetworkInfo[];
}

export type CompareUIStatus = 'idle' | 'creating' | 'waiting' | 'completed' | 'expired' | 'error';

export type CompareCmdMode = 'basic' | 'ai';

export type AIProbeID = 'claude_code' | 'codex' | 'antigravity' | 'claude_api' | 'gpt_api' | 'gemini_api';

export type AIProbeStatus =
  | 'available'
  | 'geo_blocked'
  | 'restricted'
  | 'tls_error'
  | 'timeout'
  | 'unreachable'
  | 'unknown';

export interface TerminalProxyInfo {
  mode: 'direct' | 'system_proxy' | 'pac' | 'tun' | 'tun_and_proxy' | 'env_proxy' | 'unknown';
  system_host?: string;
  pac_host?: string;
  tun_active?: boolean;
  fake_ip_dns?: boolean;
  env_proxy?: string;
  no_proxy_set?: boolean;
  cli_mismatch?: boolean;
}

export interface AIProbeItem {
  id: AIProbeID;
  group: 'tool' | 'api';
  status: AIProbeStatus;
  http_status?: number;
  latency_ms?: number;
  detail?: string;
}

export type PlatformRegionID = 'google' | 'apple' | 'cloudflare';
export type PlatformRegionStatus = 'ok' | 'mismatch' | 'unavailable';

export interface PlatformRegionItem {
  id: PlatformRegionID;
  country?: string;
  status: PlatformRegionStatus;
}

export interface TerminalDiagnostics {
  source: 'script' | 'agent' | 'bar' | 'cli';
  os?: 'macos' | 'linux' | 'windows';
  proxy?: TerminalProxyInfo;
  ai_probes?: AIProbeItem[];
  platform_regions?: PlatformRegionItem[];
  observed_at: string;
}

export interface SplitExitGeo {
  ip: string;
  country?: string;
  country_name?: string;
  region?: string;
  city?: string;
  asn?: string;
  isp?: string;
  org?: string;
}

export interface SplitExitLookupResponse {
  exits: Record<string, SplitExitGeo>;
}

export type CompareState = 'same_ip' | 'same_network' | 'different_exit' | 'inconclusive';

export type CompareReason =
  | 'exact_match'
  | 'same_ipv6_prefix'
  | 'dual_stack_same_network'
  | 'same_asn_different_ip'
  | 'browser_proxy_terminal_direct'
  | 'terminal_proxy_browser_direct'
  | 'different_region'
  | 'different_network'
  | 'private_ip'
  | 'missing_endpoint';

export interface CompareEndpoint {
  ip: string;
  country?: string;
  country_name?: string;
  region?: string;
  city?: string;
  isp?: string;
  org?: string;
  asn?: string;
  usage_type: UsageType;
  usage_type_raw?: string;
  is_hosting?: boolean;
  is_mobile?: boolean;
  has_proxy?: boolean;
  connection?: TCPConnectionInfo;
  observed_at: string;
}

export interface CompareDiff {
  state: CompareState;
  reason: CompareReason;
  same_ip: boolean;
  same_region: boolean;
  same_asn: boolean;
  mtu_asymmetry?: boolean;
  browser_est_mtu?: number;
  terminal_est_mtu?: number;
}

export interface CompareSession {
  code: string;
  lang: 'zh' | 'en';
  status: 'waiting' | 'completed';
  created_at: string;
  expires_at: string;
  ttl_seconds: number;
  browser: CompareEndpoint;
  terminal?: CompareEndpoint;
  comparison?: CompareDiff;
  diagnostics?: TerminalDiagnostics;
}

export interface CreateCompareResponse extends CompareSession {
  url: string;
  command: string;
}
