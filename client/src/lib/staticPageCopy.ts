import { trackEvent } from './analytics';
import { writeClipboardText } from './shareSummaryFormat';

export function initStaticCopyButtons(opts: {
  buttonSelector: string;
  valueAttr: string;
  statusSelector: string;
  durationMs?: number;
}): void {
  const statusEl = document.querySelector<HTMLElement>(opts.statusSelector);
  const pageLocale = document.documentElement.lang || '';
  const copiedFallback = statusEl ? statusEl.dataset.copiedFallback || '' : '';
  const copyFailed = statusEl ? statusEl.dataset.copyFailed || '' : '';
  const durationMs = opts.durationMs ?? 1600;

  document.querySelectorAll<HTMLElement>(opts.buttonSelector).forEach((btn) => {
    let timer: number | undefined;
    btn.addEventListener('click', async () => {
      const val = btn.getAttribute(opts.valueAttr) || '';
      if (!val) return;
      const ok = await writeClipboardText(val);
      if (!ok) {
        if (statusEl && copyFailed) statusEl.textContent = copyFailed;
        return;
      }
      const trackEv = btn.getAttribute('data-track-event');
      const trackTarget = btn.getAttribute('data-track-target');
      if (trackEv) {
        trackEvent(trackEv, {
          locale: pageLocale,
          ...(trackTarget ? { target: trackTarget } : {}),
        });
      }
      btn.classList.add('is-copied');
      const announce = btn.getAttribute('data-copy-announce') || copiedFallback;
      if (statusEl && announce) statusEl.textContent = announce;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        btn.classList.remove('is-copied');
      }, durationMs);
    });
  });
}
