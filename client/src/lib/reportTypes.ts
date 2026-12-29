import { DNS_POLICY_VERSION } from './dnsPresentation';
import type {
  ConnectionCharacteristic,
  DNSVerdict,
  HumanTrafficTier,
  IPOrigin,
  IPUsageKind,
  RadarGrade,
  ScanAnalysis,
  ScanScenario,
} from './types';
import type { RadarChannel, RadarSummary } from './radarProjection';
import type { RadarQuadrantId, RadarRing } from './radarSolver';

export type SignalState = 'coherent' | 'contradiction' | 'leak' | 'unknown';
export type Severity = 'leak' | 'contradiction' | 'caution' | 'info';

export interface Finding {
  id: string;
  severity: Severity;
  title: string;
  fact: string;
  guideHash?: string;
}

export interface ReadoutRow {
  key: string;
  label: string;
  value: string;
  state: SignalState;
  href?: string;
  compare?: { browser: string; ip: string };
  meta?: {
    dnsVerdict?: DNSVerdict;
    ipv6Kind?: 'leaked' | 'none' | 'matches-exit' | 'dual-stack' | 'unknown';
    ipv6Carrier?: string;
  };
}

export type ExitTagKind = 'icloud_relay' | 'warp' | 'cdn' | 'dual_isp' | 'single_isp';

export interface ExitTagInfo {
  kind: ExitTagKind;
  asnType?: string;
  companyType?: string;
}

export interface IdentityReadout {
  ip: string;
  masked: string;
  primaryLeaked?: boolean;
  secondaryIp?: string;
  secondaryMasked?: string;
  secondaryFamily?: 'IPv4' | 'IPv6';
  secondaryLeaked?: boolean;
  stackPreference?: 'ipv4' | 'ipv6';
  geo: string;
  countryCode: string;
  ipOrigin?: IPOrigin;
  asn: string;
  org: string;
  ipType: IPUsageKind;
  status: 'loading' | 'ready';
  usageLabel: string;
  confidence?: number;
  tier?: string;
  method?: string;
  humanRatio?: number;
  humanTier?: HumanTrafficTier;
  flags: string[];
  isICloudRelay?: boolean;
  exitTag?: ExitTagInfo;
  fraudScore: number;
  fraudScoreAvailable: boolean;
  blacklist: string[];
  present: boolean;
}

export interface RTTReadout {
  clientMinMS?: number;
  serverTCPMS?: number;
  deltaMS?: number;
  jitterMS?: number;
  peerMSS?: number;
  estMTU?: number;
  serverMTU?: number;
  mtuClamped?: boolean;
  ipVersion?: number;
  characteristics: ConnectionCharacteristic[];
}

export interface ReportModel {
  scenario: ScanScenario;
  verdict: { state: SignalState; headline: string; sub: string };
  channels: RadarChannel[];
  radarSummary: RadarSummary;
  modes: Record<
    ScanScenario,
    {
      grade: RadarGrade;
      verdictState: SignalState;
      findingIds: string[];
      blips: Array<{ id: string; quadrant: RadarQuadrantId; ring: RadarRing }>;
    }
  >;
  identity: IdentityReadout;
  findings: Finding[];
  consistency: ReadoutRow[];
  leaks: ReadoutRow[];
  environment: ReadoutRow[];
  browserSummary: ReadoutRow[];
  rtt?: RTTReadout;
  meta: {
    scanId: string;
    processedAt: string;
    processingMs: number;
    source: string;
    tier: string;
    httpVersion: string;
    detectMethod: string;
  };
}

export function dnsVerdictState(dns: ScanAnalysis['privacy']['dns']): DNSVerdict['state'] {
  if (dns.assessment?.policy_version === DNS_POLICY_VERSION) return dns.assessment.state;
  if (dns.status === 'danger') return 'suspected';
  if (dns.status === 'safe') return 'clear';
  return dns.status === 'blocked' ? 'unobserved' : 'unknown';
}

export function webrtcLeakKind(types?: string[]): 'local' | 'bypass' | 'both' | null {
  if (!types?.length) return null;
  const hasLocal = types.includes('host');
  const hasBypass = types.some((t) => t === 'srflx' || t === 'relay' || t === 'prflx');
  if (hasLocal && hasBypass) return 'both';
  if (hasLocal) return 'local';
  if (hasBypass) return 'bypass';
  return null;
}

export function stateVar(state: SignalState): string {
  switch (state) {
    case 'coherent':
      return 'var(--sig)';
    case 'contradiction':
      return 'var(--warn)';
    case 'leak':
      return 'var(--leak)';
    default:
      return 'var(--unknown)';
  }
}

export function stateSoft(state: SignalState): string {
  switch (state) {
    case 'coherent':
      return 'var(--sig-soft)';
    case 'contradiction':
      return 'var(--warn-soft)';
    case 'leak':
      return 'var(--leak-soft)';
    default:
      return 'var(--unknown-soft)';
  }
}
