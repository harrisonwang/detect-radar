import type { CompareCmdMode } from './types';

export type CompareCmdOS = 'unix' | 'windows';
export type { CompareCmdMode };

function parseCompareUrl(url: string): { origin: string; code: string } | null {
  try {
    const parsed = new URL(url);
    const match = parsed.pathname.match(/\/c\/([a-z0-9]{6,16})$/i);
    if (!match) return null;
    return { origin: parsed.origin, code: match[1].toLowerCase() };
  } catch {
    return null;
  }
}

export function buildCompareCommand(
  url: string,
  os: 'unix' | 'windows',
  mode: CompareCmdMode = 'basic',
): string {
  if (mode === 'ai') {
    const parts = parseCompareUrl(url);
    if (parts) {
      if (os === 'windows') {
        return `& ([scriptblock]::Create((irm ${parts.origin}/c/probe.ps1))) ${parts.code}`;
      }
      return `curl -fsSL ${parts.origin}/c/probe.sh | sh -s -- ${parts.code}`;
    }
  }
  return `${os === 'windows' ? 'curl.exe' : 'curl'} -sS --connect-timeout 6 --max-time 12 ${url}`;
}

export function getProbeScriptUrl(url: string, os: 'unix' | 'windows'): string {
  const parts = parseCompareUrl(url);
  const origin = parts?.origin ?? (typeof window !== 'undefined' ? window.location.origin : 'https://detectradar.com');
  return `${origin}/c/${os === 'windows' ? 'probe.ps1' : 'probe.sh'}`;
}

export function consumeQueryCompareCode(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const url = new URL(window.location.href);
    const raw = (url.searchParams.get('c') ?? '').trim().toLowerCase();
    if (!/^[a-z0-9]{6,16}$/.test(raw)) return null;
    url.searchParams.delete('c');
    const clean = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(window.history.state, '', clean);
    return raw;
  } catch {
    return null;
  }
}
