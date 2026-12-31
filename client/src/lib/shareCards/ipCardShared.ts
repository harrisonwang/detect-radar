import { getLocaleConfig, getMessages, localePath, type Locale } from '../../i18n';
import { formatCheckedDate, type IPCheckProfile, type IPCheckTone, type LedgerTone } from '../ipCheck';
import { MONO, SANS, dot, drawCrosshairMark, drawText, font, getSharePalette, resolveCanvasColor } from './canvas';

export function toneStyleFor(tone: IPCheckTone): { color: string; soft: string } {
  const pal = getSharePalette();
  switch (tone) {
    case 'clean': return { color: pal.sig, soft: pal.sigSoft };
    case 'caution': return { color: pal.warn, soft: pal.warnSoft };
    case 'flagged': return { color: pal.leak, soft: pal.leakSoft };
    default: return { color: pal.secondary, soft: pal.unknownSoft };
  }
}

export function ledgerColorFor(tone: LedgerTone): string {
  const pal = getSharePalette();
  switch (tone) {
    case 'good': return pal.sig;
    case 'warn': return pal.warn;
    case 'leak': return pal.leak;
    case 'info': return pal.secondary;
    case 'muted': return pal.muted;
    default: return pal.primary;
  }
}

export function drawRoundedBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  ratio: number,
  fill: string,
) {
  const pal = getSharePalette();
  const r = h / 2;
  ctx.fillStyle = pal.barTrack;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();

  const fillW = Math.max(h * 1.4, Math.round((w * Math.max(0, Math.min(100, ratio))) / 100));
  ctx.fillStyle = resolveCanvasColor(fill, pal);
  ctx.beginPath();
  ctx.roundRect(x, y, fillW, h, r);
  ctx.fill();
}

export function drawRowDivider(ctx: CanvasRenderingContext2D, x: number, y: number, w: number) {
  const pal = getSharePalette();
  ctx.strokeStyle = pal.lineSubtle;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.stroke();
}

export function drawIPBrandHeader(
  ctx: CanvasRenderingContext2D,
  width: number,
  pad: number,
  headerY: number,
  profile: IPCheckProfile,
  locale: Locale,
  sizes: { mark: number; markOff: number; textOff: number; brand: number; tag: number; date: number; sep: number; sub: number },
) {
  const pal = getSharePalette();
  const cfg = getLocaleConfig(locale);
  const ic = getMessages(locale).ipCheck;
  drawCrosshairMark(ctx, pad + sizes.markOff, headerY, sizes.mark, pal.sig);
  drawText(ctx, 'DetectRadar', pad + sizes.textOff, headerY, { font: font(sizes.brand, 700, MONO), color: pal.strong });
  if (cfg.brandTagline) {
    const bw = ctx.measureText('DetectRadar').width;
    drawText(ctx, ` · ${cfg.brandTagline}`, pad + sizes.textOff + bw + 2, headerY + 0.5, {
      font: font(sizes.tag, 400, SANS),
      color: pal.muted,
    });
  }

  const dateText = formatCheckedDate(profile.checkedAt);
  drawText(ctx, dateText, width - pad, headerY + 0.5, { font: font(sizes.date, 400, MONO), color: pal.dim, align: 'right' });
  const dateW = ctx.measureText(dateText).width;
  drawText(ctx, ' · ', width - pad - dateW, headerY + 0.5, { font: font(sizes.sep, 400, SANS), color: pal.dim, align: 'right' });
  const sepW = ctx.measureText(' · ').width;
  drawText(ctx, ic.share.cardSubtitle, width - pad - dateW - sepW, headerY, { font: font(sizes.sub, 400, SANS), color: pal.muted, align: 'right' });
}

export function drawIPCardFooter(
  ctx: CanvasRenderingContext2D,
  width: number,
  pad: number,
  footY: number,
  locale: Locale,
  sizes: { dotOff: number; dotR: number; urlOff: number; url: number; note: number },
) {
  const pal = getSharePalette();
  const ic = getMessages(locale).ipCheck;
  const routeUrl = `detectradar.com${localePath('/ip/', locale).replace(/\/$/, '')}`;
  dot(ctx, pad + sizes.dotOff, footY, pal.sig, pal.sigSoft, sizes.dotR);
  drawText(ctx, routeUrl, pad + sizes.urlOff, footY, { font: font(sizes.url, 500, MONO), color: pal.secondary });
  drawText(ctx, ic.share.footerNote, width - pad, footY, { font: font(sizes.note, 400, SANS), color: pal.dim, align: 'right' });
}
