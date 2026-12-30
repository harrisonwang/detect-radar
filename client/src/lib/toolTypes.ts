import type { DNSVerdict, IPUsageKind, ScanResponse, TCPConnectionInfo, UsageType } from './types';

export interface DNSECSSubnet {
  subnet: string;
  country?: string;
  isp?: string;
  asn?: string;
  network_type?: 'public' | 'access' | 'hosting';
  suspect?: boolean;
}

interface DNSQuery {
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

type WebRTCCandidateRelation =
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
type PlatformRegionStatus = 'ok' | 'mismatch' | 'unavailable';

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

type CompareState = 'same_ip' | 'same_network' | 'different_exit' | 'inconclusive';

type CompareReason =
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

interface CompareDiff {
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
