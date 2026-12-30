import { getMessages, type Locale } from '../i18n';
import * as api from './api';
import { trackEvent } from './analytics';
import { buildCompareCommand, getProbeScriptUrl } from './compareCommand';
import { writeClipboardText } from './shareSummaryFormat';
import type { CompareCmdMode, CompareSession, CompareUIStatus } from './types';

function detectDefaultCmdOS(): 'unix' | 'windows' {
  if (typeof navigator === 'undefined') return 'unix';
  return /Windows/i.test(navigator.userAgent || '') ? 'windows' : 'unix';
}

function resolveCompareUrl(created: { code: string; url: string }): string {
  return typeof window !== 'undefined' && !api.API_BASE.startsWith('http')
    ? `${window.location.origin}/c/${created.code}`
    : created.url;
}

interface CompareControllerOptions {
  page: 'home' | 'split';
  defaultMode?: CompareCmdMode;
  getLocale: () => Locale;
  onFeedback: (message: string, tone?: 'ok' | 'error') => void;
  onStarted?: () => void;
  onCompleted?: () => void;
  onReset?: () => void;
}

class CompareController {
  status = $state<CompareUIStatus>('idle');
  session = $state<CompareSession | null>(null);
  url = $state('');
  cmdOS = $state<'unix' | 'windows'>(detectDefaultCmdOS());
  cmdMode = $state<CompareCmdMode>('basic');
  autoCopied = $state(false);
  copiedFeedback = $state(false);
  remainingSec = $state(0);
  error = $state<string | null>(null);

  #expiresAtMs = 0;
  #pollTimer: number | null = null;
  #tickTimer: number | null = null;
  #copiedTimer: number | null = null;
  #polling = false;
  #token = 0;
  #opts: CompareControllerOptions;

  constructor(opts: CompareControllerOptions) {
    this.#opts = opts;
    if (opts.defaultMode) {
      this.cmdMode = opts.defaultMode;
    }
  }

  get completed(): CompareSession | null {
    return this.status === 'completed' && this.session?.status === 'completed' && this.session.terminal && this.session.comparison
      ? this.session
      : null;
  }

  get command(): string {
    return this.url ? buildCompareCommand(this.url, this.cmdOS, this.cmdMode) : '';
  }

  get scriptSourceUrl(): string {
    return this.url ? getProbeScriptUrl(this.url, this.cmdOS) : '';
  }

  stopTimers(): void {
    this.#polling = false;
    if (this.#pollTimer !== null) {
      window.clearTimeout(this.#pollTimer);
      this.#pollTimer = null;
    }
    if (this.#tickTimer !== null) {
      window.clearInterval(this.#tickTimer);
      this.#tickTimer = null;
    }
  }

  #clearCopiedTimer(): void {
    if (this.#copiedTimer !== null) {
      window.clearTimeout(this.#copiedTimer);
      this.#copiedTimer = null;
    }
  }

  #pulseCopiedFeedback(): void {
    this.#clearCopiedTimer();
    this.copiedFeedback = true;
    this.#copiedTimer = window.setTimeout(() => {
      this.#copiedTimer = null;
      this.copiedFeedback = false;
    }, 2000);
  }

  reset(): void {
    this.#token++;
    this.stopTimers();
    this.#clearCopiedTimer();
    this.status = 'idle';
    this.session = null;
    this.url = '';
    this.autoCopied = false;
    this.copiedFeedback = false;
    this.#expiresAtMs = 0;
    this.remainingSec = 0;
    this.error = null;
    this.#opts.onReset?.();
  }

  destroy(): void {
    this.#token++;
    this.stopTimers();
    this.#clearCopiedTimer();
  }

  onVisibilityChange(): void {
    if (!document.hidden && this.status === 'waiting' && this.session?.code && !this.#polling) {
      this.#schedulePoll(this.session.code, this.#token, 0);
    }
  }

  #startCountdown(token: number, ttlSeconds: number): void {
    this.#expiresAtMs = Date.now() + Math.max(1, ttlSeconds) * 1000;
    this.remainingSec = Math.max(0, ttlSeconds);
    this.stopTimers();
    this.#tickTimer = window.setInterval(() => {
      if (token !== this.#token || this.status !== 'waiting') {
        this.stopTimers();
        return;
      }
      const left = Math.max(0, Math.ceil((this.#expiresAtMs - Date.now()) / 1000));
      this.remainingSec = left;
      if (left <= 0) {
        this.stopTimers();
        this.status = 'expired';
      }
    }, 1000);
  }

  #schedulePoll(code: string, token: number, delayMs = 2500): void {
    if (this.#pollTimer !== null) window.clearTimeout(this.#pollTimer);
    this.#pollTimer = window.setTimeout(async () => {
      this.#pollTimer = null;
      if (token !== this.#token || this.status !== 'waiting' || this.#polling) return;
      if (this.#expiresAtMs > 0 && Date.now() >= this.#expiresAtMs) {
        this.stopTimers();
        this.status = 'expired';
        this.remainingSec = 0;
        return;
      }
      if (document.hidden) {
        this.#schedulePoll(code, token);
        return;
      }
      this.#polling = true;
      try {
        const next = await api.getCompareSession(code, this.#opts.getLocale());
        if (token !== this.#token) return;
        this.session = next;
        if (next.status === 'completed' && next.terminal && next.comparison) {
          this.stopTimers();
          this.status = 'completed';
          this.#opts.onCompleted?.();
          trackEvent(
            'terminal-compare-completed',
            this.#opts.page === 'home'
              ? { state: next.comparison.state, os: this.cmdOS, mode: this.cmdMode }
              : { page: this.#opts.page, state: next.comparison.state, os: this.cmdOS, mode: this.cmdMode },
          );
          return;
        }
        this.#schedulePoll(code, token);
      } catch (err) {
        if (token !== this.#token) return;
        if (err instanceof api.ApiError && err.status === 404) {
          this.stopTimers();
          this.status = 'expired';
          this.remainingSec = 0;
          return;
        }
        this.#schedulePoll(code, token);
      } finally {
        if (token === this.#token) {
          this.#polling = false;
        }
      }
    }, delayMs);
  }

  async start(scanId?: string): Promise<void> {
    const locale = this.#opts.getLocale();
    const token = ++this.#token;
    this.stopTimers();
    this.status = 'creating';
    this.session = null;
    this.url = '';
    this.autoCopied = false;
    this.error = null;

    const createPromise = api.createCompareSession(scanId, locale);
    let copiedViaItem = false;
    let clipboardWritePromise: Promise<boolean> | null = null;

    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      const cmdBlobPromise = createPromise.then((created) => {
        const cmd = buildCompareCommand(resolveCompareUrl(created), this.cmdOS, this.cmdMode);
        return new Blob([cmd], { type: 'text/plain' });
      });
      clipboardWritePromise = navigator.clipboard
        .write([new ClipboardItem({ 'text/plain': cmdBlobPromise })])
        .then(() => true)
        .catch(() => false);
    }

    try {
      const created = await createPromise;
      if (token !== this.#token) return;
      const url = resolveCompareUrl(created);

      if (clipboardWritePromise) {
        copiedViaItem = await clipboardWritePromise;
      }
      if (!copiedViaItem) {
        copiedViaItem = await writeClipboardText(buildCompareCommand(url, this.cmdOS, this.cmdMode));
      }
      if (token !== this.#token) return;

      this.session = created;
      this.url = url;
      this.autoCopied = copiedViaItem;
      this.status = 'waiting';
      if (copiedViaItem) {
        this.#pulseCopiedFeedback();
        this.#opts.onFeedback(getMessages(locale).home.identity.terminalCompare.commandCopied);
      }
      this.#opts.onStarted?.();
      trackEvent('terminal-compare-start', {
        page: this.#opts.page,
        os: this.cmdOS,
        mode: this.cmdMode,
      });

      this.#startCountdown(token, created.ttl_seconds);
      this.#schedulePoll(created.code, token);
    } catch (err) {
      if (token !== this.#token) return;
      const tcCopy = getMessages(locale).home.identity.terminalCompare;
      this.status = 'error';
      this.error =
        err instanceof api.ApiError && err.status === 429
          ? tcCopy.limited
          : tcCopy.failed;
      this.#opts.onFeedback(this.error, 'error');
    }
  }

  async hydrate(code: string): Promise<void> {
    const token = ++this.#token;
    this.stopTimers();
    try {
      const sess = await api.getCompareSession(code, this.#opts.getLocale());
      if (token !== this.#token) return;
      this.session = sess;
      this.url = resolveCompareUrl({ code: sess.code, url: `${window.location.origin}/c/${sess.code}` });
      if (sess.status === 'completed' && sess.terminal && sess.comparison) {
        this.status = 'completed';
      } else {
        this.status = 'waiting';
        this.#startCountdown(token, sess.ttl_seconds);
        this.#schedulePoll(sess.code, token);
      }
    } catch (err) {
      if (token !== this.#token) return;
      const tcCopy = getMessages(this.#opts.getLocale()).home.identity.terminalCompare;
      this.status = 'error';
      this.error =
        err instanceof api.ApiError && err.status === 429
          ? tcCopy.limited
          : tcCopy.failed;
      this.#opts.onFeedback(this.error, 'error');
    }
  }

  async startWithMode(mode: CompareCmdMode, scanId?: string): Promise<void> {
    this.cmdMode = mode;
    await this.start(scanId);
  }

  async copyCommand(): Promise<void> {
    if (!this.url) return;
    const m = getMessages(this.#opts.getLocale());
    const ok = await writeClipboardText(buildCompareCommand(this.url, this.cmdOS, this.cmdMode));
    this.autoCopied = ok;
    if (ok) this.#pulseCopiedFeedback();
    this.#opts.onFeedback(
      ok ? m.home.identity.terminalCompare.commandCopied : m.common.copyFailedShort,
      ok ? 'ok' : 'error',
    );
  }

  async changeOS(next: 'unix' | 'windows'): Promise<void> {
    if (this.cmdOS === next) return;
    this.cmdOS = next;
    if (this.url) {
      const ok = await writeClipboardText(buildCompareCommand(this.url, next, this.cmdMode));
      this.autoCopied = ok;
      if (ok) {
        this.#pulseCopiedFeedback();
        this.#opts.onFeedback(getMessages(this.#opts.getLocale()).home.identity.terminalCompare.commandCopied);
      }
    }
  }

  async changeMode(next: CompareCmdMode): Promise<void> {
    if (this.cmdMode === next) return;
    this.cmdMode = next;
    if (this.url) {
      const ok = await writeClipboardText(buildCompareCommand(this.url, this.cmdOS, next));
      this.autoCopied = ok;
      if (ok) {
        this.#pulseCopiedFeedback();
        this.#opts.onFeedback(getMessages(this.#opts.getLocale()).home.identity.terminalCompare.commandCopied);
      }
    }
  }
}

export function createCompareController(opts: CompareControllerOptions): CompareController {
  return new CompareController(opts);
}
