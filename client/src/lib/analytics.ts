import { detectClientLocale, stripLocalePrefix } from '../i18n/routing';
import { isAutomatedCrawler } from './crawler';

export type ToolPage = 'home' | 'ip' | 'dns' | 'webrtc' | 'ipv6' | 'split';
export type SpecialistTool = 'ip' | 'dns' | 'webrtc' | 'ipv6' | 'split';

type UmamiProps = Record<string, string | number | boolean>;

declare global {
  interface Window {
    umami?: {
      track: (event: string, data?: UmamiProps) => void;
    };
  }
}

const MAX_PENDING_EVENTS = 16;
const FLUSH_POLL_MS = 150;
const FLUSH_TIMEOUT_MS = 5000;

interface PendingEvent {
  event: string;
  payload: UmamiProps;
}

const pendingEvents: PendingEvent[] = [];
let flushTimer: number | null = null;
let flushDeadline = 0;
let boundScript: HTMLScriptElement | null = null;

function stopFlushWatcher(): void {
  if (flushTimer !== null) {
    window.clearInterval(flushTimer);
    flushTimer = null;
  }
  if (boundScript) {
    boundScript.removeEventListener('load', flushPendingEvents);
    boundScript = null;
  }
}

function flushPendingEvents(): void {
  if (typeof window === 'undefined') return;
  const track = window.umami?.track;
  if (typeof track === 'function') {
    stopFlushWatcher();
    while (pendingEvents.length > 0) {
      const next = pendingEvents.shift();
      if (!next) continue;
      try {
        track(next.event, next.payload);
      } catch {
        /* code-guard: allow-empty-catch -- third-party analytics failures must never affect UX */
      }
    }
    return;
  }
  if (Date.now() >= flushDeadline) {
    stopFlushWatcher();
    pendingEvents.length = 0;
  }
}

function ensureFlushWatcher(): void {
  if (flushTimer !== null || typeof window === 'undefined') return;
  flushDeadline = Date.now() + FLUSH_TIMEOUT_MS;
  const scriptEl = document.querySelector<HTMLScriptElement>('script[data-website-id]');
  if (scriptEl) {
    boundScript = scriptEl;
    scriptEl.addEventListener('load', flushPendingEvents, { once: true });
  }
  flushTimer = window.setInterval(flushPendingEvents, FLUSH_POLL_MS);
}

export function trackEvent(event: string, data?: UmamiProps): void {
  if (typeof window === 'undefined' || isAutomatedCrawler()) return;
  try {
    const payload: UmamiProps = {
      locale: detectClientLocale(),
      ...data,
    };
    if (typeof window.umami?.track === 'function') {
      window.umami.track(event, payload);
      return;
    }
    if (pendingEvents.length >= MAX_PENDING_EVENTS) {
      pendingEvents.shift();
    }
    pendingEvents.push({ event, payload });
    ensureFlushWatcher();
  } catch {
    /* code-guard: allow-empty-catch -- third-party analytics failures must never affect UX */
  }
}

export function specialistToolFromHref(href?: string): SpecialistTool | null {
  if (!href) return null;
  const normalized = stripLocalePrefix(href.split(/[?#]/)[0]);
  if (normalized === '/ip' || normalized.startsWith('/ip/')) return 'ip';
  if (normalized.startsWith('/dns-leak-test')) return 'dns';
  if (normalized.startsWith('/webrtc-leak-test')) return 'webrtc';
  if (normalized.startsWith('/ipv6-leak-test')) return 'ipv6';
  if (normalized.startsWith('/split-routing-test')) return 'split';
  return null;
}

export function guideSlugFromHref(href?: string): string | null {
  if (!href) return null;
  const normalized = stripLocalePrefix(href.split(/[?#]/)[0]);
  const m = normalized.match(/^\/guides\/([a-z0-9-]+)\/?$/);
  return m ? m[1] : null;
}
