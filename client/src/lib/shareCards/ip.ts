import { getMessages, type Locale } from '../../i18n';
import { buildLedgerViewModel, type IPCheckProfile } from '../ipCheck';
import { maskIP } from '../ipDisplay';
import { C, MONO, SANS, SCALE, dot, drawText, font, toPngBlob, truncate } from './canvas';
import {
  LEDGER_COLOR,
  TONE_PALETTE,
  drawIPBackdrop,
  drawIPBrandHeader,
  drawIPCardFooter,
  drawRoundedBar,
  drawRowDivider,
} from './ipCardShared';

const LAND_W = 928;
const LAND_H = 522;
const LAND_PAD = 34;

const PORT_W = 800;
const PORT_H = 1000;
const PORT_PAD = 44;

async function renderIPLandscapeCard(profile: IPCheckProfile, locale: Locale): Promise<Blob> {
  const ic = getMessages(locale).ipCheck;
  const ld = ic.ledger;
  const pal = TONE_PALETTE[profile.verdictTone];
  const ledger = buildLedgerViewModel(profile, locale);

  const canvas = document.createElement('canvas');
  canvas.width = LAND_W * SCALE;
  canvas.height = LAND_H * SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SCALE, SCALE);

  drawIPBackdrop(ctx, LAND_W, LAND_H, pal.rgb, profile.verdictTone);
  drawIPBrandHeader(ctx, LAND_W, LAND_PAD, 38, profile, locale, {
    mark: 10, markOff: 10, textOff: 28, brand: 20, tag: 14.5, date: 12, sep: 12.5, sub: 13,
  });

  const pX = LAND_PAD;
  const pY = 68;
  const pW = LAND_W - LAND_PAD * 2;
  const pH = LAND_H - pY - 52;
  const innerL = pX + 28;
  const innerR = pX + pW - 28;
  const innerW = innerR - innerL;

  ctx.save();
  ctx.fillStyle = 'rgba(16, 25, 42, 0.84)';
  ctx.strokeStyle = `rgba(${pal.rgb}, ${profile.verdictTone === 'neutral' ? '0.2' : '0.24'})`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(pX, pY, pW, pH, 14);
  ctx.fill();
  ctx.stroke();
  ctx.clip();

  const heroH = 136;
  const hg = ctx.createRadialGradient(pX, pY, 0, pX, pY, 420);
  hg.addColorStop(0, `rgba(${pal.rgb}, ${profile.verdictTone === 'neutral' ? '0.07' : '0.1'})`);
  hg.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = hg;
  ctx.fillRect(pX, pY, pW, heroH);

  drawText(ctx, `${profile.isSelf ? ic.selfBadge : ic.targetBadge}  ·  ${profile.ipVersion}`, innerL, pY + 30, { font: font(12.5, 400), color: C.slate400 });

  const ipY = pY + 72;
  ctx.font = font(18.5, 500);
  const verdictW = ctx.measureText(profile.verdictTitle).width;
  dot(ctx, innerR - verdictW - 13, ipY, pal.color, pal.soft, 4.2);
  drawText(ctx, profile.verdictTitle, innerR, ipY, { font: font(18.5, 500), color: C.slate100, align: 'right' });

  const ipSize = profile.ipVersion === 'IPv6' ? 28 : 34;
  ctx.font = font(ipSize, 700, MONO);
  drawText(ctx, truncate(ctx, maskIP(profile.ip), innerW - verdictW - 44), innerL, ipY, { font: font(ipSize, 700, MONO), color: C.white });

  const subY = pY + 108;
  ctx.font = font(14.5, 400, SANS);
  const locW = ctx.measureText(profile.location).width;
  const midSep = '  ·  ';
  const midSepW = ctx.measureText(midSep).width;
  const opW = ctx.measureText(profile.operator).width;
  let asnW = 0;
  if (profile.asn) {
    ctx.font = font(13, 400, MONO);
    asnW = ctx.measureText(`  ${profile.asn}`).width;
  }
  if (locW + midSepW + opW + asnW <= innerW) {
    let cur = innerL;
    drawText(ctx, profile.location, cur, subY, { font: font(14.5, 400, SANS), color: C.slate200 });
    cur += locW;
    drawText(ctx, midSep, cur, subY, { font: font(14.5, 400, SANS), color: C.slate600 });
    cur += midSepW;
    drawText(ctx, profile.operator, cur, subY, { font: font(14.5, 400, SANS), color: C.slate300 });
    cur += opW;
    if (profile.asn) drawText(ctx, `  ${profile.asn}`, cur, subY + 0.5, { font: font(13, 400, MONO), color: C.slate400 });
  } else {
    ctx.font = font(14.5, 400, SANS);
    drawText(ctx, truncate(ctx, `${profile.location} · ${profile.operator}${profile.asn ? ` ${profile.asn}` : ''}`, innerW), innerL, subY, {
      font: font(14.5, 400, SANS),
      color: C.slate200,
    });
  }

  const ledgerTop = pY + heroH;
  const rowH = (pH - heroH) / 5;
  const valX = pX + 178;
  const weightFor = (tone: string) => (tone === 'neutral' || tone === 'muted' ? 400 : 500);

  const rows: Array<{ label: string; basis: string; drawVal: (cy: number) => number }> = [
    {
      label: ld.networkLabel,
      basis: ledger.network.basis,
      drawVal: (cy) => {
        const valW = weightFor(ledger.network.valueTone);
        ctx.font = font(14.5, valW);
        drawText(ctx, ledger.network.value, valX, cy, { font: font(14.5, valW), color: LEDGER_COLOR[ledger.network.valueTone] });
        let cur = valX + ctx.measureText(ledger.network.value).width;
        if (ledger.network.tag) {
          drawText(ctx, ' · ', cur, cy, { font: font(14.5, 400), color: C.slate600 });
          cur += ctx.measureText(' · ').width;
          const tagW = weightFor(ledger.network.tagTone);
          ctx.font = font(14.5, tagW);
          drawText(ctx, ledger.network.tag, cur, cy, { font: font(14.5, tagW), color: ledger.network.tagTone === 'neutral' ? C.slate300 : LEDGER_COLOR[ledger.network.tagTone] });
          cur += ctx.measureText(ledger.network.tag).width;
        }
        return cur;
      },
    },
    {
      label: ld.originLabel,
      basis: ledger.origin.basis,
      drawVal: (cy) => {
        const w = weightFor(ledger.origin.tone);
        ctx.font = font(14.5, w);
        drawText(ctx, ledger.origin.value, valX, cy, { font: font(14.5, w), color: LEDGER_COLOR[ledger.origin.tone] });
        return valX + ctx.measureText(ledger.origin.value).width;
      },
    },
    {
      label: ld.reputationLabel,
      basis: ledger.reputation.basis,
      drawVal: (cy) => {
        const w = weightFor(ledger.reputation.tone);
        ctx.font = font(14.5, w);
        const text = truncate(ctx, ledger.reputation.value, 320);
        drawText(ctx, text, valX, cy, { font: font(14.5, w), color: LEDGER_COLOR[ledger.reputation.tone] });
        return valX + ctx.measureText(text).width;
      },
    },
    {
      label: ld.humanLabel,
      basis: ledger.human.basis,
      drawVal: (cy) => {
        if (ledger.human.ratio !== null) {
          const pctText = `${ledger.human.ratio.toFixed(1)}%`;
          ctx.font = font(14, 400, MONO);
          drawText(ctx, pctText, valX, cy, { font: font(14, 400, MONO), color: C.slate200 });
          const barX = valX + ctx.measureText(pctText).width + 14;
          drawRoundedBar(ctx, barX, cy - 2, 118, 4.5, ledger.human.ratio, ledger.human.barColor);
          return barX + 118;
        }
        ctx.font = font(14, 400);
        drawText(ctx, ledger.human.emptyText, valX, cy, { font: font(14, 400), color: C.slate400 });
        return valX + ctx.measureText(ledger.human.emptyText).width;
      },
    },
    {
      label: ld.timezoneLabel,
      basis: ledger.timezone.basis,
      drawVal: (cy) => {
        ctx.font = font(13.5, 400, MONO);
        drawText(ctx, ledger.timezone.value, valX, cy, { font: font(13.5, 400, MONO), color: ledger.timezone.tone === 'muted' ? C.slate500 : C.slate200 });
        return valX + ctx.measureText(ledger.timezone.value).width;
      },
    },
  ];

  rows.forEach((row, idx) => {
    const ry = ledgerTop + idx * rowH;
    drawRowDivider(ctx, pX, ry, pW);
    const cy = ry + rowH / 2;
    drawText(ctx, row.label, innerL, cy, { font: font(13.5, 400), color: C.slate400 });
    const endX = row.drawVal(cy);
    if (row.basis) {
      ctx.font = font(12.5, 400);
      drawText(ctx, truncate(ctx, row.basis, Math.max(120, innerR - endX - 20)), innerR, cy, { font: font(12.5, 400), color: C.slate400, align: 'right' });
    }
  });
  ctx.restore();

  drawIPCardFooter(ctx, LAND_W, LAND_PAD, LAND_H - 26, locale, { dotOff: 4, dotR: 3.2, urlOff: 17, url: 13.5, note: 12.5 });
  return toPngBlob(canvas, locale);
}

async function renderIPPortraitCard(profile: IPCheckProfile, locale: Locale): Promise<Blob> {
  const ic = getMessages(locale).ipCheck;
  const ld = ic.ledger;
  const pal = TONE_PALETTE[profile.verdictTone];
  const ledger = buildLedgerViewModel(profile, locale);

  const canvas = document.createElement('canvas');
  canvas.width = PORT_W * SCALE;
  canvas.height = PORT_H * SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SCALE, SCALE);

  drawIPBackdrop(ctx, PORT_W, PORT_H, pal.rgb, profile.verdictTone);
  drawIPBrandHeader(ctx, PORT_W, PORT_PAD, 48, profile, locale, {
    mark: 11, markOff: 11, textOff: 31, brand: 22, tag: 16, date: 13, sep: 13.5, sub: 14,
  });

  const pX = PORT_PAD;
  const pY = 86;
  const pW = PORT_W - PORT_PAD * 2;
  const pH = 836;
  const innerL = 80;
  const innerR = 720;
  const innerW = innerR - innerL;

  ctx.save();
  ctx.fillStyle = 'rgba(16, 25, 42, 0.84)';
  ctx.strokeStyle = `rgba(${pal.rgb}, ${profile.verdictTone === 'neutral' ? '0.2' : '0.24'})`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(pX, pY, pW, pH, 16);
  ctx.fill();
  ctx.stroke();
  ctx.clip();

  const heroH = 236;
  const hg = ctx.createRadialGradient(pX, pY, 0, pX, pY, 460);
  hg.addColorStop(0, `rgba(${pal.rgb}, ${profile.verdictTone === 'neutral' ? '0.08' : '0.12'})`);
  hg.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = hg;
  ctx.fillRect(pX, pY, pW, heroH);

  drawText(ctx, `${profile.isSelf ? ic.selfBadge : ic.targetBadge}  ·  ${profile.ipVersion}`, innerL, pY + 38, { font: font(14.5, 400), color: C.slate400 });

  const ipSize = profile.ipVersion === 'IPv6' ? 32 : 42;
  ctx.font = font(ipSize, 700, MONO);
  drawText(ctx, truncate(ctx, maskIP(profile.ip), innerW), innerL, pY + 98, { font: font(ipSize, 700, MONO), color: C.white });

  dot(ctx, innerL + 6, pY + 150, pal.color, pal.soft, 5);
  ctx.font = font(22, 500);
  drawText(ctx, truncate(ctx, profile.verdictTitle, innerW - 28), innerL + 22, pY + 150, { font: font(22, 500), color: C.slate100 });

  ctx.font = font(16, 400, SANS);
  drawText(ctx, truncate(ctx, `${profile.location} · ${profile.operator}${profile.asn ? ` ${profile.asn}` : ''}`, innerW), innerL, pY + 196, { font: font(16, 400, SANS), color: C.slate300 });

  const ledgerTop = pY + heroH;
  const rowH = (pH - heroH) / 5;
  const weightFor = (tone: string) => (tone === 'neutral' || tone === 'muted' ? 400 : 500);

  const rows: Array<{ label: string; basis: string; drawValRight: (vy: number) => void }> = [
    {
      label: ld.networkLabel,
      basis: ledger.network.basis,
      drawValRight: (vy) => {
        let rx = innerR;
        if (ledger.network.tag) {
          const tagW = weightFor(ledger.network.tagTone);
          ctx.font = font(18.5, tagW);
          drawText(ctx, ledger.network.tag, rx, vy, { font: font(18.5, tagW), color: ledger.network.tagTone === 'neutral' ? C.slate300 : LEDGER_COLOR[ledger.network.tagTone], align: 'right' });
          rx -= ctx.measureText(ledger.network.tag).width;
          ctx.font = font(18.5, 400);
          drawText(ctx, ' · ', rx, vy, { font: font(18.5, 400), color: C.slate600, align: 'right' });
          rx -= ctx.measureText(' · ').width;
        }
        const valW = weightFor(ledger.network.valueTone);
        ctx.font = font(18.5, valW);
        drawText(ctx, ledger.network.value, rx, vy, { font: font(18.5, valW), color: LEDGER_COLOR[ledger.network.valueTone], align: 'right' });
      },
    },
    {
      label: ld.originLabel,
      basis: ledger.origin.basis,
      drawValRight: (vy) => {
        const w = weightFor(ledger.origin.tone);
        ctx.font = font(18.5, w);
        drawText(ctx, ledger.origin.value, innerR, vy, { font: font(18.5, w), color: LEDGER_COLOR[ledger.origin.tone], align: 'right' });
      },
    },
    {
      label: ld.reputationLabel,
      basis: ledger.reputation.basis,
      drawValRight: (vy) => {
        const w = weightFor(ledger.reputation.tone);
        ctx.font = font(18.5, w);
        drawText(ctx, truncate(ctx, ledger.reputation.value, 430), innerR, vy, { font: font(18.5, w), color: LEDGER_COLOR[ledger.reputation.tone], align: 'right' });
      },
    },
    {
      label: ld.humanLabel,
      basis: ledger.human.basis,
      drawValRight: (vy) => {
        if (ledger.human.ratio !== null) {
          const pctText = `${ledger.human.ratio.toFixed(1)}%`;
          ctx.font = font(18.5, 500, MONO);
          drawText(ctx, pctText, innerR, vy, { font: font(18.5, 500, MONO), color: C.slate200, align: 'right' });
          drawRoundedBar(ctx, innerR - ctx.measureText(pctText).width - 14 - 96, vy - 2.75, 96, 5.5, ledger.human.ratio, ledger.human.barColor);
          return;
        }
        ctx.font = font(18, 400);
        drawText(ctx, ledger.human.emptyText, innerR, vy, { font: font(18, 400), color: C.slate400, align: 'right' });
      },
    },
    {
      label: ld.timezoneLabel,
      basis: ledger.timezone.basis,
      drawValRight: (vy) => {
        ctx.font = font(17.5, 400, MONO);
        drawText(ctx, truncate(ctx, ledger.timezone.value, 430), innerR, vy, { font: font(17.5, 400, MONO), color: ledger.timezone.tone === 'muted' ? C.slate500 : C.slate200, align: 'right' });
      },
    },
  ];

  rows.forEach((row, idx) => {
    const ry = ledgerTop + idx * rowH;
    drawRowDivider(ctx, pX, ry, pW);
    const cy = ry + rowH / 2;
    drawText(ctx, row.label, innerL, cy, { font: font(16.5, 400), color: C.slate400 });
    row.drawValRight(row.basis ? cy - 12 : cy);
    if (row.basis) {
      ctx.font = font(14, 400);
      drawText(ctx, truncate(ctx, row.basis, 420), innerR, cy + 16, { font: font(14, 400), color: C.slate400, align: 'right' });
    }
  });
  ctx.restore();

  drawIPCardFooter(ctx, PORT_W, PORT_PAD, 964, locale, { dotOff: 4, dotR: 3.8, urlOff: 19, url: 15, note: 14 });
  return toPngBlob(canvas, locale);
}

export async function renderIPShareCard(
  profile: IPCheckProfile,
  locale: Locale = 'zh-CN',
  layout: 'portrait' | 'landscape' = 'landscape',
): Promise<Blob> {
  if (document.fonts && document.fonts.ready) await document.fonts.ready;
  if (layout === 'portrait') return renderIPPortraitCard(profile, locale);
  return renderIPLandscapeCard(profile, locale);
}
