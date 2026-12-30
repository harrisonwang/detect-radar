import { getLocaleConfig, getMessages, localePath, type Locale } from '../../i18n';
import {
  buildLedgerViewModel,
  formatCheckedDate,
  type IPCheckProfile,
  type IPCheckTone,
  type LedgerTone,
} from '../ipCheck';
import { maskIP } from '../ipDisplay';
import {
  C,
  MONO,
  SANS,
  SCALE,
  dot,
  drawCrosshairMark,
  drawText,
  font,
  toPngBlob,
  truncate,
} from './canvas';

const LAND_W = 928;
const LAND_H = 522;
const LAND_PAD = 34;

const PORT_W = 800;
const PORT_H = 1000;
const PORT_PAD = 44;

const TONE_PALETTE: Record<IPCheckTone, { rgb: string; color: string; soft: string }> = {
  clean: { rgb: '74, 222, 128', color: C.sig, soft: C.sigSoft },
  neutral: { rgb: '148, 163, 184', color: '#cbd5e1', soft: 'rgba(148, 163, 184, 0.16)' },
  caution: { rgb: '251, 191, 36', color: C.warn, soft: C.warnSoft },
  flagged: { rgb: '248, 113, 113', color: C.leak, soft: C.leakSoft },
};

const LEDGER_COLOR: Record<LedgerTone, string> = {
  neutral: C.slate200,
  muted: C.slate400,
  good: '#6ee7b7',
  warn: C.warn,
  leak: C.leak,
  info: '#38bdf8',
};

function drawBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number, rgb: string, tone: IPCheckTone) {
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

function drawRoundedBar(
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

function drawRowDivider(ctx: CanvasRenderingContext2D, x: number, y: number, w: number) {
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.stroke();
}

async function renderIPLandscapeCard(profile: IPCheckProfile, locale: Locale): Promise<Blob> {
  const m = getMessages(locale);
  const ic = m.ipCheck;
  const ld = ic.ledger;
  const cfg = getLocaleConfig(locale);
  const pal = TONE_PALETTE[profile.verdictTone];
  const ledger = buildLedgerViewModel(profile, locale);

  const canvas = document.createElement('canvas');
  canvas.width = LAND_W * SCALE;
  canvas.height = LAND_H * SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SCALE, SCALE);

  drawBackdrop(ctx, LAND_W, LAND_H, pal.rgb, profile.verdictTone);

  const headerY = 38;
  drawCrosshairMark(ctx, LAND_PAD + 10, headerY, 10, C.radar);
  drawText(ctx, 'Detect', LAND_PAD + 28, headerY, { font: font(20, 700, MONO), color: C.white });
  const dw = ctx.measureText('Detect').width;
  drawText(ctx, 'Radar', LAND_PAD + 28 + dw, headerY, { font: font(20, 700, MONO), color: C.radar });
  if (cfg.brandTagline) {
    const rw = ctx.measureText('Radar').width;
    drawText(ctx, ` · ${cfg.brandTagline}`, LAND_PAD + 28 + dw + rw + 2, headerY + 0.5, {
      font: font(14.5, 400, SANS),
      color: C.slate300,
    });
  }

  const dateText = formatCheckedDate(profile.checkedAt);
  drawText(ctx, dateText, LAND_W - LAND_PAD, headerY + 0.5, {
    font: font(12, 400, MONO),
    color: C.slate500,
    align: 'right',
  });
  const dateW = ctx.measureText(dateText).width;
  drawText(ctx, ' · ', LAND_W - LAND_PAD - dateW, headerY + 0.5, {
    font: font(12.5, 400, SANS),
    color: C.slate600,
    align: 'right',
  });
  const sepW = ctx.measureText(' · ').width;
  drawText(ctx, ic.share.cardSubtitle, LAND_W - LAND_PAD - dateW - sepW, headerY, {
    font: font(13, 400, SANS),
    color: C.slate300,
    align: 'right',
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

  drawText(ctx, `${profile.isSelf ? ic.selfBadge : ic.targetBadge}  ·  ${profile.ipVersion}`, innerL, pY + 30, {
    font: font(12.5, 400),
    color: C.slate400,
  });

  const ipY = pY + 72;
  ctx.font = font(18.5, 500);
  const verdictW = ctx.measureText(profile.verdictTitle).width;
  const verdictX = innerR - verdictW;
  dot(ctx, verdictX - 13, ipY, pal.color, pal.soft, 4.2);
  drawText(ctx, profile.verdictTitle, innerR, ipY, {
    font: font(18.5, 500),
    color: C.slate100,
    align: 'right',
  });

  const ipSize = profile.ipVersion === 'IPv6' ? 28 : 34;
  ctx.font = font(ipSize, 700, MONO);
  drawText(ctx, truncate(ctx, maskIP(profile.ip), innerW - verdictW - 44), innerL, ipY, {
    font: font(ipSize, 700, MONO),
    color: C.white,
  });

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
    if (profile.asn) {
      drawText(ctx, `  ${profile.asn}`, cur, subY + 0.5, { font: font(13, 400, MONO), color: C.slate400 });
    }
  } else {
    const fallbackLine = `${profile.location} · ${profile.operator}${profile.asn ? ` ${profile.asn}` : ''}`;
    ctx.font = font(14.5, 400, SANS);
    drawText(ctx, truncate(ctx, fallbackLine, innerW), innerL, subY, {
      font: font(14.5, 400, SANS),
      color: C.slate200,
    });
  }

  const ledgerTop = pY + heroH;
  const rowH = (pH - heroH) / 5;
  const valX = pX + 178;

  const rows: Array<{
    label: string;
    basis: string;
    drawVal: (cy: number) => number;
  }> = [
    {
      label: ld.networkLabel,
      basis: ledger.network.basis,
      drawVal: (cy) => {
        const valWeight =
          ledger.network.valueTone === 'neutral' || ledger.network.valueTone === 'muted' ? 400 : 500;
        ctx.font = font(14.5, valWeight);
        drawText(ctx, ledger.network.value, valX, cy, {
          font: font(14.5, valWeight),
          color: LEDGER_COLOR[ledger.network.valueTone],
        });
        let cur = valX + ctx.measureText(ledger.network.value).width;
        if (ledger.network.tag) {
          drawText(ctx, ' · ', cur, cy, { font: font(14.5, 400), color: C.slate600 });
          cur += ctx.measureText(' · ').width;
          const tagWeight =
            ledger.network.tagTone === 'neutral' || ledger.network.tagTone === 'muted' ? 400 : 500;
          ctx.font = font(14.5, tagWeight);
          drawText(ctx, ledger.network.tag, cur, cy, {
            font: font(14.5, tagWeight),
            color:
              ledger.network.tagTone === 'neutral' ? C.slate300 : LEDGER_COLOR[ledger.network.tagTone],
          });
          cur += ctx.measureText(ledger.network.tag).width;
        }
        return cur;
      },
    },
    {
      label: ld.originLabel,
      basis: ledger.origin.basis,
      drawVal: (cy) => {
        const w = ledger.origin.tone === 'neutral' || ledger.origin.tone === 'muted' ? 400 : 500;
        ctx.font = font(14.5, w);
        drawText(ctx, ledger.origin.value, valX, cy, {
          font: font(14.5, w),
          color: LEDGER_COLOR[ledger.origin.tone],
        });
        return valX + ctx.measureText(ledger.origin.value).width;
      },
    },
    {
      label: ld.reputationLabel,
      basis: ledger.reputation.basis,
      drawVal: (cy) => {
        const w =
          ledger.reputation.tone === 'neutral' || ledger.reputation.tone === 'muted' ? 400 : 500;
        ctx.font = font(14.5, w);
        const text = truncate(ctx, ledger.reputation.value, 320);
        drawText(ctx, text, valX, cy, {
          font: font(14.5, w),
          color: LEDGER_COLOR[ledger.reputation.tone],
        });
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
          drawText(ctx, pctText, valX, cy, {
            font: font(14, 400, MONO),
            color: C.slate200,
          });
          const pw = ctx.measureText(pctText).width;
          const barX = valX + pw + 14;
          const barW = 118;
          drawRoundedBar(ctx, barX, cy - 2, barW, 4.5, ledger.human.ratio, ledger.human.barColor);
          return barX + barW;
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
        drawText(ctx, ledger.timezone.value, valX, cy, {
          font: font(13.5, 400, MONO),
          color: ledger.timezone.tone === 'muted' ? C.slate500 : C.slate200,
        });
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
      const avail = Math.max(120, innerR - endX - 20);
      ctx.font = font(12.5, 400);
      drawText(ctx, truncate(ctx, row.basis, avail), innerR, cy, {
        font: font(12.5, 400),
        color: C.slate400,
        align: 'right',
      });
    }
  });

  ctx.restore();

  const footY = LAND_H - 26;
  const routeUrl = `detectradar.com${localePath('/ip/', locale).replace(/\/$/, '')}`;
  dot(ctx, LAND_PAD + 4, footY, C.radar, C.sigSoft, 3.2);
  drawText(ctx, routeUrl, LAND_PAD + 17, footY, {
    font: font(13.5, 500, MONO),
    color: C.slate300,
  });
  drawText(ctx, ic.share.footerNote, LAND_W - LAND_PAD, footY, {
    font: font(12.5, 400),
    color: C.slate500,
    align: 'right',
  });

  return toPngBlob(canvas, locale);
}

async function renderIPPortraitCard(profile: IPCheckProfile, locale: Locale): Promise<Blob> {
  const m = getMessages(locale);
  const ic = m.ipCheck;
  const ld = ic.ledger;
  const cfg = getLocaleConfig(locale);
  const pal = TONE_PALETTE[profile.verdictTone];
  const ledger = buildLedgerViewModel(profile, locale);

  const canvas = document.createElement('canvas');
  canvas.width = PORT_W * SCALE;
  canvas.height = PORT_H * SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SCALE, SCALE);

  drawBackdrop(ctx, PORT_W, PORT_H, pal.rgb, profile.verdictTone);

  const headerY = 48;
  drawCrosshairMark(ctx, PORT_PAD + 11, headerY, 11, C.radar);
  drawText(ctx, 'Detect', PORT_PAD + 31, headerY, { font: font(22, 700, MONO), color: C.white });
  const dw = ctx.measureText('Detect').width;
  drawText(ctx, 'Radar', PORT_PAD + 31 + dw, headerY, { font: font(22, 700, MONO), color: C.radar });
  if (cfg.brandTagline) {
    const rw = ctx.measureText('Radar').width;
    drawText(ctx, ` · ${cfg.brandTagline}`, PORT_PAD + 31 + dw + rw + 2, headerY + 0.5, {
      font: font(16, 400, SANS),
      color: C.slate300,
    });
  }

  const dateText = formatCheckedDate(profile.checkedAt);
  drawText(ctx, dateText, PORT_W - PORT_PAD, headerY + 0.5, {
    font: font(13, 400, MONO),
    color: C.slate500,
    align: 'right',
  });
  const dateW = ctx.measureText(dateText).width;
  drawText(ctx, ' · ', PORT_W - PORT_PAD - dateW, headerY + 0.5, {
    font: font(13.5, 400, SANS),
    color: C.slate600,
    align: 'right',
  });
  const sepW = ctx.measureText(' · ').width;
  drawText(ctx, ic.share.cardSubtitle, PORT_W - PORT_PAD - dateW - sepW, headerY, {
    font: font(14, 400, SANS),
    color: C.slate300,
    align: 'right',
  });

  const pX = PORT_PAD;
  const pY = 86;
  const pW = PORT_W - PORT_PAD * 2; // 712
  const pH = 836;
  const innerL = 80;
  const innerR = 720;
  const innerW = innerR - innerL; // 640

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

  drawText(ctx, `${profile.isSelf ? ic.selfBadge : ic.targetBadge}  ·  ${profile.ipVersion}`, innerL, pY + 38, {
    font: font(14.5, 400),
    color: C.slate400,
  });

  const ipSize = profile.ipVersion === 'IPv6' ? 32 : 42;
  ctx.font = font(ipSize, 700, MONO);
  drawText(ctx, truncate(ctx, maskIP(profile.ip), innerW), innerL, pY + 98, {
    font: font(ipSize, 700, MONO),
    color: C.white,
  });

  dot(ctx, innerL + 6, pY + 150, pal.color, pal.soft, 5);
  ctx.font = font(22, 500);
  drawText(ctx, truncate(ctx, profile.verdictTitle, innerW - 28), innerL + 22, pY + 150, {
    font: font(22, 500),
    color: C.slate100,
  });

  const metaLine = `${profile.location} · ${profile.operator}${profile.asn ? ` ${profile.asn}` : ''}`;
  ctx.font = font(16, 400, SANS);
  drawText(ctx, truncate(ctx, metaLine, innerW), innerL, pY + 196, {
    font: font(16, 400, SANS),
    color: C.slate300,
  });

  const ledgerTop = pY + heroH;
  const rowH = (pH - heroH) / 5; // 120px

  const rows: Array<{
    label: string;
    basis: string;
    drawValRight: (vy: number) => void;
  }> = [
    {
      label: ld.networkLabel,
      basis: ledger.network.basis,
      drawValRight: (vy) => {
        const valWeight =
          ledger.network.valueTone === 'neutral' || ledger.network.valueTone === 'muted' ? 400 : 500;
        const tagWeight =
          ledger.network.tagTone === 'neutral' || ledger.network.tagTone === 'muted' ? 400 : 500;
        let rx = innerR;
        if (ledger.network.tag) {
          ctx.font = font(18.5, tagWeight);
          drawText(ctx, ledger.network.tag, rx, vy, {
            font: font(18.5, tagWeight),
            color:
              ledger.network.tagTone === 'neutral' ? C.slate300 : LEDGER_COLOR[ledger.network.tagTone],
            align: 'right',
          });
          rx -= ctx.measureText(ledger.network.tag).width;
          ctx.font = font(18.5, 400);
          drawText(ctx, ' · ', rx, vy, {
            font: font(18.5, 400),
            color: C.slate600,
            align: 'right',
          });
          rx -= ctx.measureText(' · ').width;
        }
        ctx.font = font(18.5, valWeight);
        drawText(ctx, ledger.network.value, rx, vy, {
          font: font(18.5, valWeight),
          color: LEDGER_COLOR[ledger.network.valueTone],
          align: 'right',
        });
      },
    },
    {
      label: ld.originLabel,
      basis: ledger.origin.basis,
      drawValRight: (vy) => {
        const w = ledger.origin.tone === 'neutral' || ledger.origin.tone === 'muted' ? 400 : 500;
        ctx.font = font(18.5, w);
        drawText(ctx, ledger.origin.value, innerR, vy, {
          font: font(18.5, w),
          color: LEDGER_COLOR[ledger.origin.tone],
          align: 'right',
        });
      },
    },
    {
      label: ld.reputationLabel,
      basis: ledger.reputation.basis,
      drawValRight: (vy) => {
        const w =
          ledger.reputation.tone === 'neutral' || ledger.reputation.tone === 'muted' ? 400 : 500;
        ctx.font = font(18.5, w);
        drawText(ctx, truncate(ctx, ledger.reputation.value, 430), innerR, vy, {
          font: font(18.5, w),
          color: LEDGER_COLOR[ledger.reputation.tone],
          align: 'right',
        });
      },
    },
    {
      label: ld.humanLabel,
      basis: ledger.human.basis,
      drawValRight: (vy) => {
        if (ledger.human.ratio !== null) {
          const pctText = `${ledger.human.ratio.toFixed(1)}%`;
          ctx.font = font(18.5, 500, MONO);
          drawText(ctx, pctText, innerR, vy, {
            font: font(18.5, 500, MONO),
            color: C.slate200,
            align: 'right',
          });
          const pw = ctx.measureText(pctText).width;
          const barW = 96;
          drawRoundedBar(ctx, innerR - pw - 14 - barW, vy - 2.75, barW, 5.5, ledger.human.ratio, ledger.human.barColor);
          return;
        }
        ctx.font = font(18, 400);
        drawText(ctx, ledger.human.emptyText, innerR, vy, {
          font: font(18, 400),
          color: C.slate400,
          align: 'right',
        });
      },
    },
    {
      label: ld.timezoneLabel,
      basis: ledger.timezone.basis,
      drawValRight: (vy) => {
        ctx.font = font(17.5, 400, MONO);
        drawText(ctx, truncate(ctx, ledger.timezone.value, 430), innerR, vy, {
          font: font(17.5, 400, MONO),
          color: ledger.timezone.tone === 'muted' ? C.slate500 : C.slate200,
          align: 'right',
        });
      },
    },
  ];

  rows.forEach((row, idx) => {
    const ry = ledgerTop + idx * rowH;
    drawRowDivider(ctx, pX, ry, pW);
    const cy = ry + rowH / 2;
    drawText(ctx, row.label, innerL, cy, { font: font(16.5, 400), color: C.slate400 });
    const vy = row.basis ? cy - 12 : cy;
    row.drawValRight(vy);
    if (row.basis) {
      ctx.font = font(14, 400);
      drawText(ctx, truncate(ctx, row.basis, 420), innerR, cy + 16, {
        font: font(14, 400),
        color: C.slate400,
        align: 'right',
      });
    }
  });

  ctx.restore();

  const footY = 964;
  const routeUrl = `detectradar.com${localePath('/ip/', locale).replace(/\/$/, '')}`;
  dot(ctx, PORT_PAD + 4, footY, C.radar, C.sigSoft, 3.8);
  drawText(ctx, routeUrl, PORT_PAD + 19, footY, {
    font: font(15, 500, MONO),
    color: C.slate300,
  });
  drawText(ctx, ic.share.footerNote, PORT_W - PORT_PAD, footY, {
    font: font(14, 400),
    color: C.slate500,
    align: 'right',
  });

  return toPngBlob(canvas, locale);
}

export async function renderIPShareCard(
  profile: IPCheckProfile,
  locale: Locale = 'zh-CN',
  layout: 'portrait' | 'landscape' = 'landscape',
): Promise<Blob> {
  if (document.fonts?.ready) await document.fonts.ready;
  if (layout === 'portrait') {
    return renderIPPortraitCard(profile, locale);
  }
  return renderIPLandscapeCard(profile, locale);
}
