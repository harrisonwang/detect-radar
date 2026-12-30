import type { Locale } from '../i18n';
import { trackEvent, type ToolPage } from './analytics';

export interface ShareImagePreview {
  blob: Blob;
  url: string;
  filename: string;
  page: ToolPage;
  layout?: 'portrait' | 'landscape';
}

type ShareImageDelivery =
  | { mode: 'modal'; preview: ShareImagePreview }
  | { mode: 'downloaded'; message: string };

const MOBILE_OR_INAPP_RE =
  /iPhone|iPad|iPod|Android|Mobile|Twitter|FBAN|FBAV|MicroMessenger|Weibo|Line\//i;

export function isMobileOrInAppBrowser(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (MOBILE_OR_INAPP_RE.test(navigator.userAgent || '')) return true;
  return Boolean(window.matchMedia?.('(pointer: coarse)').matches && window.innerWidth < 1024);
}

export function buildShareFilename(prefix: string): string {
  return `${prefix}-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
}

export function canNativeShareFile(file: File): boolean {
  if (typeof navigator === 'undefined') return false;
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return false;
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    /* code-guard: allow-empty-catch -- unsupported file share probe reports false */
    return false;
  }
}

export function canCopyImageToClipboard(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  return Boolean(
    window.isSecureContext &&
      typeof navigator.clipboard?.write === 'function' &&
      typeof ClipboardItem !== 'undefined',
  );
}

export async function copyBlobToClipboard(blob: Blob): Promise<boolean> {
  if (!canCopyImageToClipboard()) return false;
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch {
    /* code-guard: allow-empty-catch -- clipboard permission denial reports false to caller toast */
    return false;
  }
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function deliverShareImage(
  blob: Blob,
  prefix: string,
  page: ToolPage,
  _locale: Locale = 'zh-CN',
  source: 'header' | 'bar' = 'header',
  layout?: 'portrait' | 'landscape',
): Promise<ShareImageDelivery> {
  const filename = buildShareFilename(prefix);
  const trackMeta: Record<string, string> = layout ? { page, source, layout } : { page, source };
  const url = URL.createObjectURL(blob);
  trackEvent('share-save-image', { ...trackMeta, method: 'modal' });
  return {
    mode: 'modal',
    preview: { blob, url, filename, page, layout },
  };
}
