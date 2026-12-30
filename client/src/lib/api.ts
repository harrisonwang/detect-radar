import { apiLang, detectClientLocale, getMessages, type Locale } from '../i18n';
import type {
  ScanRequest,
  ScanResponse,
  ScanScenario,
  DNSLeakTestResponse,
  DNSLeakResult,
  DNSAssessmentInput,
  DNSAssessmentResult,
  WebRTCAssessmentResponse,
  IPIntel,
  IPLookupResponse,
  CompareSession,
  CreateCompareResponse,
  SplitExitLookupResponse,
} from './types';

const ENV = (import.meta as unknown as { env?: Record<string, string | boolean> }).env ?? {};
const RAW_BASE =
  typeof ENV.PUBLIC_API_BASE === 'string'
    ? ENV.PUBLIC_API_BASE
    : ENV.DEV
      ? 'http://127.0.0.1:8080'
      : '';

export const API_BASE = RAW_BASE ? `${RAW_BASE.replace(/\/+$/, '')}/api/v1` : '/api/v1';

export class ApiError extends Error {
  constructor(
    public status: number,
    public body: string,
    url: string,
  ) {
    super(`API ${status} @ ${url}: ${body.slice(0, 200)}`);
    this.name = 'ApiError';
  }
}

function appendLang(path: string, locale?: Locale): string {
  const lang = apiLang(locale ?? detectClientLocale());
  const sep = path.includes('?') ? '&' : '?';
  return `${path}${sep}lang=${lang}`;
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  timeoutMs = 15_000,
  locale?: Locale,
): Promise<T> {
  const effectiveLocale = locale ?? detectClientLocale();
  const url = `${API_BASE}${appendLang(path, effectiveLocale)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
    });

    const text = await res.text();
    if (!res.ok) {
      throw new ApiError(res.status, text, url);
    }
    return (text ? JSON.parse(text) : {}) as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if ((err as Error)?.name === 'AbortError') {
      throw new ApiError(0, getMessages(effectiveLocale).common.requestTimedOut(timeoutMs), url);
    }
    throw new ApiError(0, (err as Error)?.message ?? 'network error', url);
  } finally {
    clearTimeout(timer);
  }
}

export const createScan = (req: ScanRequest, locale?: Locale) =>
  request<ScanResponse>('/scans', { method: 'POST', body: JSON.stringify(req) }, 20_000, locale);

export const getScan = (id: string, scenario?: ScanScenario, locale?: Locale) => {
  const qs = scenario ? `?scenario=${encodeURIComponent(scenario)}` : '';
  return request<ScanResponse>(`/scans/${encodeURIComponent(id)}${qs}`, {}, 15_000, locale);
};

export type FeedbackCategory =
  | 'false_positive'
  | 'missed_detection'
  | 'data_wrong'
  | 'other';

export const submitScanFeedback = (
  id: string,
  category: FeedbackCategory,
  note?: string,
  replyEmail?: string,
  locale?: Locale,
) =>
  request<void>(
    `/scans/${encodeURIComponent(id)}/feedback`,
    {
      method: 'POST',
      body: JSON.stringify({ category, note, reply_email: replyEmail }),
    },
    15_000,
    locale,
  );

export const createDNSLeakTest = (scanId?: string, locale?: Locale) =>
  request<DNSLeakTestResponse>(
    '/leaks/dns',
    {
      method: 'POST',
      body: JSON.stringify(scanId ? { scan_id: scanId } : {}),
    },
    15_000,
    locale,
  );

export interface DNSLeakResultOptions {
  waitMs?: number;
  settleMs?: number;
  includeScan?: boolean;
  scenario?: ScanScenario;
}

export const getDNSLeakResult = (
  id: string,
  locale?: Locale,
  opts?: DNSLeakResultOptions,
) => {
  const params = new URLSearchParams();
  if (opts?.waitMs !== undefined && opts.waitMs > 0) {
    params.set('wait_ms', String(Math.round(opts.waitMs)));
  }
  if (opts?.settleMs !== undefined && opts.settleMs >= 0) {
    params.set('settle_ms', String(Math.round(opts.settleMs)));
  }
  if (opts?.includeScan) {
    params.set('include_scan', '1');
  }
  if (opts?.scenario) {
    params.set('scenario', opts.scenario);
  }
  const qs = params.toString();
  const path = `/leaks/dns/${encodeURIComponent(id)}${qs ? `?${qs}` : ''}`;
  return request<DNSLeakResult>(path, { cache: 'no-store' }, 15_000, locale);
};

export const getBrowserExit = (locale?: Locale) =>
  request<IPIntel>('/ip', { cache: 'no-store' }, 15_000, locale);

export const lookupIPProfile = (ip?: string, locale?: Locale) => {
  const qs = ip ? `?ip=${encodeURIComponent(ip)}` : '';
  return request<IPLookupResponse>(`/ip/lookup${qs}`, { cache: 'no-store' }, 12_000, locale);
};

export const assessDNSObservation = (observation: DNSAssessmentInput, locale?: Locale) =>
  request<DNSAssessmentResult>(
    '/leaks/dns/assessment',
    { method: 'POST', body: JSON.stringify(observation) },
    6000,
    locale,
  );

export const assessWebRTCCandidates = (publicIPs: string[], locale?: Locale) =>
  request<WebRTCAssessmentResponse>(
    '/leaks/webrtc/assessment',
    { method: 'POST', body: JSON.stringify({ public_ips: publicIPs }) },
    6000,
    locale,
  );

export const createCompareSession = (scanId?: string, locale?: Locale) =>
  request<CreateCompareResponse>(
    '/compare',
    {
      method: 'POST',
      body: JSON.stringify({
        lang: apiLang(locale ?? detectClientLocale()),
        ...(scanId ? { scan_id: scanId } : {}),
      }),
    },
    10_000,
    locale,
  );

export const getCompareSession = (code: string, locale?: Locale) =>
  request<CompareSession>(
    `/compare/${encodeURIComponent(code)}`,
    { cache: 'no-store' },
    8000,
    locale,
  );

export const lookupSplitExits = (ips: string[], locale?: Locale) =>
  request<SplitExitLookupResponse>(
    '/split/exits',
    {
      method: 'POST',
      cache: 'no-store',
      body: JSON.stringify({ ips }),
    },
    6000,
    locale,
  );
