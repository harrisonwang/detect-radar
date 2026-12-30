import { canonicalIP, extractFirstPublicIP } from './ip';

export type SplitCategory =
  | 'domestic'
  | 'ai'
  | 'community'
  | 'dev'
  | 'payment'
  | 'social'
  | 'crypto'
  | 'prediction';

export type SplitTargetId =
  | 'chatgpt'
  | 'claude'
  | 'grok'
  | 'perplexity'
  | 'openrouter'
  | 'midjourney'
  | 'x'
  | 'discord'
  | 'medium'
  | 'substack'
  | 'wise'
  | 'revolut'
  | 'lemonsqueezy'
  | 'polar'
  | 'linuxdo'
  | 'nodeseek'
  | 'v2ex'
  | 'producthunt'
  | 'stackoverflow'
  | 'npm'
  | 'aws'
  | 'gitlab'
  | 'docker'
  | 'notion'
  | 'cloudflare'
  | 'okx'
  | 'coinbase'
  | 'kraken'
  | 'bitget'
  | 'polymarket'
  | 'metaculus'
  | 'tencent'
  | 'bytedance'
  | 'netease';

interface SplitTarget {
  id: SplitTargetId;
  category: SplitCategory;
  kind: 'cftrace' | 'headip' | 'plainip';
  url: string;
  fallbackUrl?: string;
  headers?: string[];
}

export const SPLIT_TARGETS: readonly SplitTarget[] = [
  // AI
  { id: 'chatgpt', category: 'ai', kind: 'cftrace', url: 'https://chatgpt.com/cdn-cgi/trace' },
  { id: 'claude', category: 'ai', kind: 'cftrace', url: 'https://claude.ai/cdn-cgi/trace' },
  { id: 'grok', category: 'ai', kind: 'cftrace', url: 'https://grok.com/cdn-cgi/trace' },
  { id: 'perplexity', category: 'ai', kind: 'cftrace', url: 'https://www.perplexity.ai/cdn-cgi/trace' },
  { id: 'openrouter', category: 'ai', kind: 'cftrace', url: 'https://openrouter.ai/cdn-cgi/trace' },
  { id: 'midjourney', category: 'ai', kind: 'cftrace', url: 'https://www.midjourney.com/cdn-cgi/trace' },
  // 社交媒体
  { id: 'x', category: 'social', kind: 'cftrace', url: 'https://x.com/cdn-cgi/trace' },
  { id: 'discord', category: 'social', kind: 'cftrace', url: 'https://gateway.discord.gg/cdn-cgi/trace' },
  { id: 'medium', category: 'social', kind: 'cftrace', url: 'https://medium.com/cdn-cgi/trace' },
  { id: 'substack', category: 'social', kind: 'cftrace', url: 'https://substack.com/cdn-cgi/trace' },
  // 跨境支付
  { id: 'wise', category: 'payment', kind: 'cftrace', url: 'https://wise.com/cdn-cgi/trace' },
  { id: 'revolut', category: 'payment', kind: 'cftrace', url: 'https://www.revolut.com/cdn-cgi/trace' },
  { id: 'lemonsqueezy', category: 'payment', kind: 'cftrace', url: 'https://www.lemonsqueezy.com/cdn-cgi/trace' },
  { id: 'polar', category: 'payment', kind: 'cftrace', url: 'https://polar.sh/cdn-cgi/trace' },
  // 技术社区
  { id: 'linuxdo', category: 'community', kind: 'cftrace', url: 'https://linux.do/cdn-cgi/trace' },
  { id: 'nodeseek', category: 'community', kind: 'cftrace', url: 'https://www.nodeseek.com/cdn-cgi/trace' },
  { id: 'v2ex', category: 'community', kind: 'cftrace', url: 'https://www.v2ex.com/cdn-cgi/trace' },
  {
    id: 'producthunt',
    category: 'community',
    kind: 'cftrace',
    url: 'https://www.producthunt.com/cdn-cgi/trace',
    fallbackUrl: 'https://producthunt.com/cdn-cgi/trace',
  },
  { id: 'stackoverflow', category: 'community', kind: 'cftrace', url: 'https://stackoverflow.com/cdn-cgi/trace' },
  // 开发工具
  { id: 'npm', category: 'dev', kind: 'cftrace', url: 'https://registry.npmjs.org/cdn-cgi/trace' },
  { id: 'aws', category: 'dev', kind: 'plainip', url: 'https://checkip.amazonaws.com/' },
  { id: 'gitlab', category: 'dev', kind: 'cftrace', url: 'https://gitlab.com/cdn-cgi/trace' },
  { id: 'docker', category: 'dev', kind: 'cftrace', url: 'https://hub.docker.com/cdn-cgi/trace' },
  {
    id: 'notion',
    category: 'dev',
    kind: 'cftrace',
    url: 'https://www.notion.so/cdn-cgi/trace',
    fallbackUrl: 'https://notion.so/cdn-cgi/trace',
  },
  { id: 'cloudflare', category: 'dev', kind: 'cftrace', url: 'https://www.cloudflare.com/cdn-cgi/trace' },
  // 加密货币
  { id: 'okx', category: 'crypto', kind: 'cftrace', url: 'https://www.okx.com/cdn-cgi/trace' },
  { id: 'coinbase', category: 'crypto', kind: 'cftrace', url: 'https://coinbase.com/cdn-cgi/trace' },
  { id: 'kraken', category: 'crypto', kind: 'cftrace', url: 'https://www.kraken.com/cdn-cgi/trace' },
  { id: 'bitget', category: 'crypto', kind: 'cftrace', url: 'https://www.bitget.com/cdn-cgi/trace' },
  // 预测市场
  { id: 'polymarket', category: 'prediction', kind: 'cftrace', url: 'https://polymarket.com/cdn-cgi/trace' },
  { id: 'metaculus', category: 'prediction', kind: 'cftrace', url: 'https://www.metaculus.com/cdn-cgi/trace' },
  // 国内站点
  { id: 'tencent', category: 'domestic', kind: 'plainip', url: 'https://ipv4.gdt.qq.com/get_client_ip' },
  {
    id: 'bytedance',
    category: 'domestic',
    kind: 'headip',
    url: 'https://perfops.byte-test.com/500b-bench.jpg',
    headers: ['x-request-ip', 'x-response-cinfo'],
  },
  {
    id: 'netease',
    category: 'domestic',
    kind: 'headip',
    url: 'https://necaptcha.nosdn.127.net/ab7f4275c1744aa28e0a8f3a1c58c532.png',
    headers: ['cdn-user-ip'],
  },
];

export const CATEGORY_ORDER: readonly SplitCategory[] = [
  'ai',
  'social',
  'payment',
  'community',
  'dev',
  'crypto',
  'prediction',
  'domestic',
];

export const TARGET_CAT_MAP = new Map<SplitTargetId, SplitCategory>(SPLIT_TARGETS.map((t) => [t.id, t.category]));

export interface SplitH3BypassInfo {
  h3Ip: string;
  h3Country?: string;
  tcpIp?: string;
  tcpCountry?: string;
}

export interface SplitProbeResult {
  id: SplitTargetId;
  ok: boolean;
  ip?: string;
  country?: string;
  latencyMs?: number;
  warp?: boolean;
  http?: string;
  h3Bypass?: SplitH3BypassInfo;
}

const PROBE_TIMEOUT_MS = 6000;
const H3_FOLLOWUP_TIMEOUT_MS = 2500;
const H3_FOLLOWUP_DELAY_MS = 220;
const PROBE_CONCURRENCY = 8;

function timeoutSignal(ms: number): AbortSignal | undefined {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  if (typeof AbortController === 'undefined') return undefined;
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

function elapsedMs(t0: number): number {
  return Math.max(1, Math.round(performance.now() - t0));
}

interface CfTraceParsed {
  ip: string;
  country: string;
  warp: boolean;
  http: string;
}

function parseCfTrace(text: string): CfTraceParsed | null {
  const entries: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const idx = line.indexOf('=');
    if (idx > 0) entries[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  const ip = extractFirstPublicIP(entries.ip);
  if (!ip) return null;
  const loc = (entries.loc || '').toUpperCase();
  const warpRaw = (entries.warp || '').toLowerCase();
  const http = (entries.http || '').toLowerCase();
  return {
    ip,
    country: /^[A-Z]{2}$/.test(loc) && loc !== 'XX' ? loc : '',
    warp: warpRaw === 'on' || warpRaw === 'plus',
    http,
  };
}

async function fetchCfTraceUrl(url: string, timeoutMs = PROBE_TIMEOUT_MS): Promise<CfTraceParsed | null> {
  const resp = await fetch(url, {
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: timeoutSignal(timeoutMs),
  });
  if (!resp.ok) return null;
  return parseCfTrace(await resp.text());
}

async function probeTarget(target: SplitTarget): Promise<SplitProbeResult> {
  const failed: SplitProbeResult = { id: target.id, ok: false };
  const t0 = performance.now();
  try {
    if (target.kind === 'headip') {
      const resp = await fetch(target.url, {
        method: 'HEAD',
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: timeoutSignal(PROBE_TIMEOUT_MS),
      });
      if (!resp.ok) return failed;
      for (const h of target.headers || []) {
        const raw = resp.headers.get(h);
        if (!raw) continue;
        const ip = extractFirstPublicIP(raw);
        if (ip) return { id: target.id, ok: true, ip, latencyMs: elapsedMs(t0) };
      }
      return failed;
    }
    if (target.kind === 'plainip') {
      const resp = await fetch(target.url, {
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: timeoutSignal(PROBE_TIMEOUT_MS),
      });
      if (!resp.ok) return failed;
      const ip = extractFirstPublicIP(await resp.text());
      if (!ip) return failed;
      return { id: target.id, ok: true, ip, latencyMs: elapsedMs(t0) };
    }
    let trace = await fetchCfTraceUrl(target.url).catch(() => null);
    if (!trace && target.fallbackUrl) trace = await fetchCfTraceUrl(target.fallbackUrl).catch(() => null);
    if (!trace) return failed;
    return {
      id: target.id,
      ok: true,
      ip: trace.ip,
      country: trace.country,
      latencyMs: elapsedMs(t0),
      warp: trace.warp,
      http: trace.http,
    };
  } catch {
    return failed;
  }
}

export async function runSplitProbes(
  onResult: (result: SplitProbeResult) => void,
  onPhase?: (phase: 'primary' | 'h3') => void,
): Promise<void> {
  if (onPhase) onPhase('primary');
  const firstPass = new Map<SplitTargetId, SplitProbeResult>();
  let cursor = 0;
  const worker = async () => {
    while (cursor < SPLIT_TARGETS.length) {
      const target = SPLIT_TARGETS[cursor++];
      const res = await probeTarget(target);
      firstPass.set(target.id, res);
      onResult(res);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PROBE_CONCURRENCY, SPLIT_TARGETS.length) }, () => worker()));

  const followupTargets = SPLIT_TARGETS.filter((t) => {
    if (t.kind !== 'cftrace') return false;
    const prev = firstPass.get(t.id);
    return Boolean(prev && prev.ok && prev.ip && prev.http !== 'http/3');
  });
  if (followupTargets.length === 0) return;

  if (onPhase) onPhase('h3');
  await new Promise<void>((resolve) => setTimeout(resolve, H3_FOLLOWUP_DELAY_MS));

  let fCursor = 0;
  const followupWorker = async () => {
    while (fCursor < followupTargets.length) {
      const target = followupTargets[fCursor++];
      const prev = firstPass.get(target.id);
      if (!prev || !prev.ok || !prev.ip) continue;
      let trace = await fetchCfTraceUrl(target.url, H3_FOLLOWUP_TIMEOUT_MS).catch(() => null);
      if (!trace && target.fallbackUrl) trace = await fetchCfTraceUrl(target.fallbackUrl, H3_FOLLOWUP_TIMEOUT_MS).catch(() => null);
      if (!trace || trace.http !== 'http/3') continue;
      const tcpIp = canonicalIP(prev.ip);
      const h3Ip = canonicalIP(trace.ip);
      if (!tcpIp || !h3Ip || tcpIp === h3Ip) continue;
      onResult({ ...prev, h3Bypass: { h3Ip, h3Country: trace.country, tcpIp, tcpCountry: prev.country } });
    }
  };
  await Promise.all(Array.from({ length: Math.min(PROBE_CONCURRENCY, followupTargets.length) }, () => followupWorker()));
}
