import { formatParen, getLocaleConfig, getMessages, type Locale } from '../i18n';
import { maskIP, maskIPsInText } from './ipDisplay';

export const SITE_ORIGIN = 'https://detectradar.com';

export function maskIPText(ip: string): string {
  return maskIP(ip, 'star');
}

export function maskIPsInPlainText(text: string): string {
  return maskIPsInText(text, 'star');
}

export function cleanPeriod(text: string): string {
  return text.trim().replace(/[。；.;]+$/, '');
}

export function wrapParen(text: string, locale: Locale): string {
  return formatParen(text, locale);
}

export function kv(label: string, value: string, locale: Locale): string {
  return `- ${label}${getLocaleConfig(locale).colonSeparator}${value}`;
}

export function formatExitLine(
  ip: string | undefined,
  parts: (string | undefined)[],
  extraTags: string[] = [],
  locale: Locale = 'zh-CN',
): string {
  const masked = ip ? maskIPText(ip) : '';
  const meta = [...parts, ...extraTags].map((s) => s?.trim()).filter(Boolean);
  if (!masked && meta.length === 0) return getMessages(locale).common.unavailable;
  if (!masked) return meta.join(' · ');
  if (meta.length === 0) return masked;
  return `${masked}${wrapParen(meta.join(' · '), locale)}`;
}

export function formatVerdictWithNote(title: string, note: string, locale: Locale): string {
  if (!note) return title;
  return getLocaleConfig(locale).verdictNoteStyle === 'dash'
    ? `${title} — ${note}`
    : `${title}${wrapParen(note, locale)}`;
}

export async function writeClipboardText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      textarea.style.pointerEvents = 'none';
      document.body.appendChild(textarea);
      try {
        textarea.select();
        return document.execCommand('copy');
      } finally {
        textarea.remove();
      }
    } catch {
      /* code-guard: allow-empty-catch -- legacy execCommand fallback returns false below */
      return false;
    }
  }
}

export async function copyShareText(
  text: string,
  locale: Locale = 'zh-CN',
  successMessage?: string,
): Promise<string> {
  const c = getMessages(locale).common;
  return (await writeClipboardText(text)) ? (successMessage ?? c.textCopied) : c.copyFailed;
}
