import { getLocaleConfig, getMessages, localePath, type Locale } from '../../i18n';
import { formatCheckedDate, type IPCheckProfile, type IPCheckTone, type LedgerTone } from '../ipCheck';
import { C, MONO, SANS, dot, drawCrosshairMark, drawText, font } from './canvas';

export const TONE_PALETTE: Record<IPCheckTone, { rgb: string; color: string; soft: string }> = {
  clean: { rgb: '74, 222, 128', color: C.sig, soft: C.sigSoft },
  neutral: { rgb: '148, 163, 184', color: '#cbd5e1', soft: 'rgba(148, 163, 184, 0.16)' },
  caution: { rgb: '251, 191, 36', color: C.warn, soft: C.warnSoft },
  flagged: { rgb: '248, 113, 113', color: C.leak, soft: C.leakSoft },
};

export const LEDGER_COLOR: Record<LedgerTone, string> = {
  neutral: C.slate200,
  muted: C.slate400,
  good: '#6ee7b7',
  warn: C.warn,
  leak: C.leak,
  info: '#38bdf8',
};

export function drawIPBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number, rgb: string, tone: IPCheckTone) {
  ctx.fillStyle = '#070c1a';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = `rgba(${rgb}, 0.025)`;
  ctx.lineWidth = 1;
  for (let x = 0; x <= w; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, h);
    ctx.stroke();
  }
  for (let y = 0; y <= h; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(w, y + 0.5);
    ctx.stroke();
  }

  const g1 = ctx.createRadialGradient(0, 0, 0, 0, 0, Math.max(w, h) * 0.6);
  g1.addColorStop(0, `rgba(${rgb}, ${tone === 'neutral' ? '0.09' : '0.12'})`);
  g1.addColorStop(0.5, `rgba(${rgb}, 0.025)`);
  g1.addColorStop(1, `rgba(${rgb}, 0)`);
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = `rgba(${rgb}, ${tone === 'clean' ? '0.26' : tone === 'neutral' ? '0.18' : '0.22'})`;
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, w - 2, h - 2);
  if (tone === 'clean') {
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.45)';
    ctx.beginPath();
    ctx.moveTo(2, 1);
    ctx.lineTo(w - 2, 1);
    ctx.stroke();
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
  const r = h / 2;
  ctx.fillStyle = 'rgba(30, 41, 59, 0.92)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();

  const fillW = Math.max(h * 1.4, Math.round((w * Math.max(0, Math.min(100, ratio))) / 100));
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.roundRect(x, y, fillW, h, r);
  ctx.fill();
}

export function drawRowDivider(ctx: CanvasRenderingContext2D, x: number, y: number, w: number) {
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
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
  const cfg = getLocaleConfig(locale);
  const ic = getMessages(locale).ipCheck;
  drawCrosshairMark(ctx, pad + sizes.markOff, headerY, sizes.mark, C.radar);
  drawText(ctx, 'Detect', pad + sizes.textOff, headerY, { font: font(sizes.brand, 700, MONO), color: C.white });
  const dw = ctx.measureText('Detect').width;
  drawText(ctx, 'Radar', pad + sizes.textOff + dw, headerY, { font: font(sizes.brand, 700, MONO), color: C.radar });
  if (cfg.brandTagline) {
    drawText(ctx, ` · ${cfg.brandTagline}`, pad + sizes.textOff + dw + ctx.measureText('Radar').width + 2, headerY + 0.5, {
      font: font(sizes.tag, 400, SANS),
      color: C.slate300,
    });
  }

  const dateText = formatCheckedDate(profile.checkedAt);
  drawText(ctx, dateText, width - pad, headerY + 0.5, { font: font(sizes.date, 400, MONO), color: C.slate500, align: 'right' });
  const dateW = ctx.measureText(dateText).width;
  drawText(ctx, ' · ', width - pad - dateW, headerY + 0.5, { font: font(sizes.sep, 400, SANS), color: C.slate600, align: 'right' });
  const sepW = ctx.measureText(' · ').width;
  drawText(ctx, ic.share.cardSubtitle, width - pad - dateW - sepW, headerY, { font: font(sizes.sub, 400, SANS), color: C.slate300, align: 'right' });
}

export function drawIPCardFooter(
  ctx: CanvasRenderingContext2D,
  width: number,
  pad: number,
  footY: number,
  locale: Locale,
  sizes: { dotOff: number; dotR: number; urlOff: number; url: number; note: number },
) {
  const ic = getMessages(locale).ipCheck;
  const routeUrl = `detectradar.com${localePath('/ip/', locale).replace(/\/$/, '')}`;
  dot(ctx, pad + sizes.dotOff, footY, C.radar, C.sigSoft, sizes.dotR);
  drawText(ctx, routeUrl, pad + sizes.urlOff, footY, { font: font(sizes.url, 500, MONO), color: C.slate300 });
  drawText(ctx, ic.share.footerNote, width - pad, footY, { font: font(sizes.note, 400, SANS), color: C.slate500, align: 'right' });
}
