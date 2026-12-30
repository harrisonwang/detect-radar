import { getMessages, type Locale } from '../i18n';
import type { SplitGroup, SplitLeaf } from './splitRoute';
import type { AIProbeID, AIProbeStatus, TerminalProxyInfo } from './types';

export const AI_TOOL_ORDER: readonly AIProbeID[] = ['claude_code', 'codex', 'antigravity'];
export const AI_API_ORDER: readonly AIProbeID[] = ['claude_api', 'gpt_api', 'gemini_api'];
export const SPLIT_AI_ORDER: readonly AIProbeID[] = [...AI_TOOL_ORDER, ...AI_API_ORDER];

export function formatAILatency(ms?: number): string {
  if (!ms || ms <= 0) return '';
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;
}

export function isAIFail(st: AIProbeStatus): boolean {
  return st === 'geo_blocked' || st === 'restricted' || st === 'timeout' || st === 'unreachable';
}

export function isAIProblem(st: AIProbeStatus): boolean {
  return isAIFail(st) || st === 'tls_error';
}

function compactProxyAddr(host?: string): string {
  if (!host) return '';
  const matched = host.match(/^(?:127\.0\.0\.1|localhost|\[::1\]):(\d+)$/i);
  return matched ? `:${matched[1]}` : host;
}

export function formatCompactProxyMode(
  proxy: TerminalProxyInfo | null | undefined,
  locale: Locale,
  opts?: { includeAddr?: boolean; includeTunOff?: boolean; includeFakeIpOnTunAndProxy?: boolean },
): string {
  if (!proxy) return '';
  const tc = getMessages(locale).home.identity.terminalCompare;
  const includeAddr = Boolean(opts && opts.includeAddr);
  const includeTunOff = Boolean(opts && opts.includeTunOff);
  const includeFakeIpOnTP = Boolean(opts && opts.includeFakeIpOnTunAndProxy);
  const withAddr = (label: string, host?: string) => {
    if (!includeAddr) return label;
    const addr = compactProxyAddr(host);
    return addr ? `${label} ${addr}` : label;
  };
  switch (proxy.mode) {
    case 'tun':
      return proxy.fake_ip_dns ? tc.routeTunFakeIPShort : tc.routeTunShort;
    case 'tun_and_proxy':
      if (includeFakeIpOnTP && proxy.fake_ip_dns) return `${tc.routeTunProxyShort} · Fake-IP`;
      return withAddr(tc.routeTunProxyShort, proxy.system_host || proxy.pac_host);
    case 'system_proxy': {
      const base = withAddr(tc.routeSysProxyShort, proxy.system_host);
      return includeTunOff && proxy.tun_active === false ? `${base} · ${tc.diagTunOff}` : base;
    }
    case 'pac': {
      const base = withAddr(tc.routePacShort, proxy.pac_host);
      return includeTunOff && proxy.tun_active === false ? `${base} · ${tc.diagTunOff}` : base;
    }
    case 'env_proxy':
      return withAddr(tc.routeEnvShort, proxy.env_proxy);
    case 'direct':
      return tc.routeDirectShort;
    default:
      return '';
  }
}

export function externalSiteLeaves(g: SplitGroup): SplitLeaf[] {
  return g.leaves.filter((l) => l.kind === 'site');
}

export function isSplitDomesticOnly(g: SplitGroup): boolean {
  if (g.bypassLeaves.length > 0) return false;
  const siteLeaves = externalSiteLeaves(g);
  return siteLeaves.length > 0 && siteLeaves.every((l) => l.category === 'domestic');
}

export function sortSplitGroups(groups: SplitGroup[], selfFirst = false): SplitGroup[] {
  return [...groups].sort((a, b) => {
    const bypassDiff = (b.bypassLeaves.length > 0 ? 1 : 0) - (a.bypassLeaves.length > 0 ? 1 : 0);
    if (bypassDiff !== 0) return bypassDiff;
    const domDiff = (isSplitDomesticOnly(a) ? 1 : 0) - (isSplitDomesticOnly(b) ? 1 : 0);
    if (domDiff !== 0) return domDiff;
    const extDiff = externalSiteLeaves(b).length - externalSiteLeaves(a).length;
    if (extDiff !== 0) return extDiff;
    if (selfFirst && a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
    return a.key.localeCompare(b.key);
  });
}
