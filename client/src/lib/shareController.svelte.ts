import { getMessages, type Locale } from '../i18n';
import { trackEvent, type ToolPage } from './analytics';
import {
  buildShareFilename,
  deliverShareImage,
  type ShareImagePreview,
} from './shareImage';
import { copyShareText } from './shareSummary';

export type ShareLayout = 'portrait' | 'landscape';
export type ShareCopySource = 'header' | 'bar' | 'modal' | 'persisted-hint';

export interface ShareControllerOptions {
  page: ToolPage;
  getLocale: () => Locale;
  onFeedback: (message: string, tone?: 'ok' | 'error') => void;
  onBeforeCapture?: () => void;
  trackProgress?: boolean;
}

export class ShareController {
  capturing = $state(false);
  progress = $state(0);
  preview = $state.raw<ShareImagePreview | null>(null);
  switchingLayout = $state(false);

  #timer: number | null = null;
  #opts: ShareControllerOptions;

  constructor(opts: ShareControllerOptions) {
    this.#opts = opts;
  }

  #startProgress(): void {
    if (!this.#opts.trackProgress) return;
    this.progress = 0;
    if (this.#timer) window.clearInterval(this.#timer);
    this.#timer = window.setInterval(() => {
      this.progress = Math.min(this.progress + Math.max(1, (100 - this.progress) * 0.12), 90);
    }, 180);
  }

  #stopProgress(): void {
    if (this.#timer) {
      window.clearInterval(this.#timer);
      this.#timer = null;
    }
  }

  closePreview(): void {
    this.preview = null;
  }

  destroy(): void {
    this.#stopProgress();
  }

  async capture(
    render: () => Promise<Blob>,
    opts: { prefix: string; source?: 'header' | 'bar'; layout?: ShareLayout },
  ): Promise<void> {
    if (this.capturing) return;
    const locale = this.#opts.getLocale();
    try {
      this.capturing = true;
      this.#startProgress();
      this.#opts.onBeforeCapture?.();
      const blob = await render();
      this.progress = 100;
      const result = await deliverShareImage(
        blob,
        opts.prefix,
        this.#opts.page,
        locale,
        opts.source ?? 'header',
        opts.layout,
      );
      if (result.mode === 'modal') {
        this.preview = result.preview;
      } else {
        this.#opts.onFeedback(result.message);
      }
    } catch (error) {
      this.#opts.onFeedback(getMessages(locale).common.imageFailed((error as Error).message), 'error');
    } finally {
      this.capturing = false;
      this.#stopProgress();
    }
  }

  async openPreview(
    render: () => Promise<Blob>,
    opts: { prefix: string; layout?: ShareLayout },
  ): Promise<void> {
    if (this.capturing) return;
    const locale = this.#opts.getLocale();
    try {
      this.capturing = true;
      this.#startProgress();
      const blob = await render();
      this.progress = 100;
      this.preview = {
        blob,
        url: URL.createObjectURL(blob),
        filename: buildShareFilename(opts.prefix),
        page: this.#opts.page,
        layout: opts.layout,
      };
    } catch (error) {
      this.#opts.onFeedback(getMessages(locale).common.imageFailed((error as Error).message), 'error');
    } finally {
      this.capturing = false;
      this.#stopProgress();
    }
  }

  async switchLayout(
    nextLayout: ShareLayout,
    render: (layout: ShareLayout) => Promise<Blob>,
    prefixFor: (layout: ShareLayout) => string,
  ): Promise<void> {
    if (!this.preview || this.switchingLayout || this.preview.layout === nextLayout) return;
    const locale = this.#opts.getLocale();
    this.switchingLayout = true;
    try {
      const blob = await render(nextLayout);
      this.preview = {
        blob,
        url: URL.createObjectURL(blob),
        filename: buildShareFilename(prefixFor(nextLayout)),
        page: this.#opts.page,
        layout: nextLayout,
      };
      trackEvent('share-layout-switch', { page: this.#opts.page, layout: nextLayout });
    } catch (error) {
      this.#opts.onFeedback(getMessages(locale).common.imageFailed((error as Error).message), 'error');
    } finally {
      this.switchingLayout = false;
    }
  }

  async rerenderPreview(
    render: (layout: ShareLayout) => Promise<Blob>,
    prefixFor: (layout: ShareLayout) => string,
  ): Promise<void> {
    if (!this.preview || this.switchingLayout) return;
    const layout = this.preview.layout ?? 'portrait';
    const locale = this.#opts.getLocale();
    this.switchingLayout = true;
    try {
      const blob = await render(layout);
      this.preview = {
        blob,
        url: URL.createObjectURL(blob),
        filename: buildShareFilename(prefixFor(layout)),
        page: this.#opts.page,
        layout,
      };
    } catch (error) {
      this.#opts.onFeedback(getMessages(locale).common.imageFailed((error as Error).message), 'error');
    } finally {
      this.switchingLayout = false;
    }
  }

  async copy(
    text: string,
    opts: { source?: ShareCopySource; event?: string; successMsg?: string } = {},
  ): Promise<void> {
    trackEvent(opts.event ?? 'share-copy-text', {
      page: this.#opts.page,
      source: opts.source ?? 'header',
    });
    const locale = this.#opts.getLocale();
    this.#opts.onFeedback(await copyShareText(text, locale, opts.successMsg));
  }
}

export function createShareController(opts: ShareControllerOptions): ShareController {
  return new ShareController(opts);
}
