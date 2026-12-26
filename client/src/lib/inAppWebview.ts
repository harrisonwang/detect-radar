export function detectInAppWebview(userAgent?: string): string | null {
  const ua = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent || '' : '');
  if (!ua) return null;
  if (/Twitter|TwitterAndroid/i.test(ua)) return 'X';
  if (/MicroMessenger/i.test(ua)) return 'WeChat';
  if (/FBAN|FBAV/i.test(ua)) return 'Facebook';
  if (/Instagram/i.test(ua)) return 'Instagram';
  if (/Weibo/i.test(ua)) return 'Weibo';
  if (/Line\//i.test(ua)) return 'LINE';
  if (/;\s*wv\)/i.test(ua)) return 'Android';
  if (/(iPhone|iPad|iPod).*AppleWebKit/i.test(ua) && !/Safari\//i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua)) {
    return 'iOS';
  }
  return null;
}
