import { getMessages, localePath, type Locale } from '../../i18n';
import { maskIP } from '../ipDisplay';
import type { IPv6VerdictReason, IPv6VerdictState, StackExit } from '../ipv6Check';
import {
  MONO,
  SCALE,
  TOOL_PAD,
  TOOL_W,
  chip,
  drawText,
  font,
  getSharePalette,
  panel,
  toPngBlob,
  truncate,
} from './canvas';
import {
  drawFlowDiamondStage,
  drawToolBackground,
  drawToolFooter,
  drawToolHeader,
  drawVerdictBand,
} from './flowStage';

interface IPv6ShareCardInput {
  time: number;
  verdictState: IPv6VerdictState;
  verdictTitle: string;
  verdictReason: IPv6VerdictReason;
  verdictNote: string;
  v4: StackExit | null;
  v4NetworkName: string;
  v4Region: string;
  v4TypeLabel: string;
  v6: StackExit | null;
  v6NetworkName: string;
  v6Region: string;
  v6TypeLabel: string;
  locale?: Locale;
}

function estMtuOf(exit: StackExit | null): number {
  return exit && exit.connection && exit.connection.est_mtu ? exit.connection.est_mtu : 0;
}

function drawStackColumn(
  ctx: CanvasRenderingContext2D,
  x: number,
  midY: number,
  maxW: number,
  heading: string,
  exit: StackExit | null,
  networkName: string,
  region: string,
  typeLabel: string,
  locale: Locale,
  opts: { statusChip?: { label: string; color: string; bg: string; border: string }; emptyText: string },
) {
  const pal = getSharePalette();
  const sh = getMessages(locale).ipv6.share;
  drawText(ctx, heading, x, midY + 28, { font: font(13, 500), color: pal.muted });
  if (exit && exit.ip) {
    ctx.font = font(16, 600);
    drawText(ctx, truncate(ctx, `${networkName}  ${region}`, maxW), x, midY + 62, { font: font(16, 600), color: pal.primary });
    ctx.font = font(26, 700, MONO);
    drawText(ctx, truncate(ctx, maskIP(exit.ip), maxW), x, midY + 104, { font: font(26, 700, MONO), color: pal.strong });
    let mx = x;
    if (opts.statusChip) {
      mx += chip(ctx, mx, midY + 146, opts.statusChip.label, opts.statusChip.color, opts.statusChip.bg, opts.statusChip.border) + 8;
    }
    if (typeLabel) {
      mx += chip(ctx, mx, midY + 146, typeLabel, pal.secondary, pal.panelAlt, pal.border) + 10;
    }
    if (exit.asn) {
      drawText(ctx, exit.asn, mx, midY + 146, { font: font(12.5, 400, MONO), color: pal.muted });
    }
    const footParts: string[] = [];
    if (typeof exit.latencyMs === 'number') footParts.push(sh.probeLatency(exit.latencyMs));
    const mtu = estMtuOf(exit);
    if (mtu) footParts.push(`MTU ${mtu}`);
    if (footParts.length > 0) {
      drawText(ctx, footParts.join(' · '), x, midY + 178, { font: font(12.5, 400, MONO), color: pal.dim });
    }
  } else {
    drawText(ctx, opts.emptyText, x, midY + 72, { font: font(15), color: pal.muted });
  }
}

function stackColumnHeight(exit: StackExit | null, typeLabel: string, hasStatusChip: boolean): number {
  if (!exit || !exit.ip) return 114;
  if (typeof exit.latencyMs === 'number' || estMtuOf(exit) > 0) return 212;
  if (hasStatusChip || Boolean(typeLabel) || Boolean(exit.asn)) return 184;
  return 148;
}

export async function renderIPv6ShareCard(data: IPv6ShareCardInput): Promise<Blob> {
  if (document.fonts && document.fonts.ready) await document.fonts.ready;
  const pal = getSharePalette();
  const locale: Locale = data.locale || 'zh-CN';
  const m = getMessages(locale);
  const fl = m.ipv6.flow;
  const pg = m.ipv6.page;
  const sh = m.ipv6.share;
  const v4 = data.v4;
  const v6 = data.v6;
  const hasV4 = Boolean(v4 && v4.ip);
  const hasV6 = Boolean(v6 && v6.ip);

  const v6Chip = hasV6
    ? data.verdictState === 'leaked'
      ? { label: pg.badgeLeak, color: pal.leak, bg: pal.panel, border: pal.leakBorder }
      : data.verdictReason === 'overseas-split'
        ? { label: pg.badgeSplit, color: pal.sig, bg: pal.panel, border: pal.sigBorder }
        : undefined
    : undefined;

  const cardY = 368;
  const cardW = TOOL_W - TOOL_PAD * 2;
  const lowerH = Math.max(stackColumnHeight(v4, data.v4TypeLabel, false), stackColumnHeight(v6, data.v6TypeLabel, Boolean(v6Chip)));
  const cardH = 102 + lowerH;
  const canvasH = cardY + cardH + TOOL_PAD + 28;

  const canvas = document.createElement('canvas');
  canvas.width = TOOL_W * SCALE;
  canvas.height = canvasH * SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SCALE, SCALE);

  drawToolBackground(ctx, canvasH);
  drawToolHeader(ctx, sh.cardSubtitle, data.time, locale);

  const verdictStyle =
    data.verdictState === 'leaked'
      ? { color: pal.leak, soft: pal.leakSoft }
      : data.verdictState === 'clear'
        ? { color: pal.sig, soft: pal.sigSoft }
        : { color: pal.unknown, soft: pal.unknownSoft };

  const v6Halted = !hasV6;
  const upperColor = data.verdictState === 'leaked' ? pal.leak : v6Halted ? pal.unknown : pal.sig;
  const upperTopFill = data.verdictState === 'leaked' ? pal.stage3d.topLeak : !v6Halted ? pal.stage3d.topSig : pal.stage3d.topNeutral;
  const upperTitle = hasV6 ? `${data.v6NetworkName} · ${data.v6Region}` : fl.v6Disconnected;
  const upperSub = hasV6 && v6
    ? `${maskIP(v6.ip)}${data.verdictState === 'leaked' ? sh.cardLeakSuffix : ''}`
    : hasV4 ? sh.cardV6OnlyV4 : pg.unreachableShort;

  drawFlowDiamondStage(ctx, TOOL_PAD, 102, TOOL_W - TOOL_PAD * 2, 250, {
    browserLabel: fl.browserNode,
    upperColor,
    upperTopFill,
    upperGlow: v6Halted ? pal.unknownSoft : data.verdictState === 'leaked' ? pal.leakSoft : pal.sigSoft,
    upperHalted: v6Halted,
    upperTitle,
    upperSub,
    upperLeftBadge: fl.wireV6,
    upperRightBadge: v6Halted ? fl.wireDisconnected : fl.wireV6Right,
    lowerExitLabel: hasV4 ? `${data.v4NetworkName} · ${data.v4Region}` : fl.v4Disconnected,
    lowerExitIP: hasV4 && v4 ? maskIP(v4.ip) : '—',
    lowerExitSubSuffix: pg.v4Label,
    lowerHalted: !hasV4,
    lowerLeftBadge: fl.wireV4,
    lowerRightBadge: hasV4 ? fl.wireV4Right : fl.wireDisconnected,
    rightColor: verdictStyle.color,
    rightTitle: sh.cardJudgeTitle,
    rightSub: data.verdictTitle,
  });

  panel(ctx, TOOL_PAD, cardY, cardW, cardH);
  drawVerdictBand(ctx, cardY, cardW, verdictStyle.color, verdictStyle.soft, data.verdictTitle, data.verdictNote, locale);

  const midY = cardY + 102;
  const splitX = TOOL_PAD + cardW / 2;
  ctx.strokeStyle = pal.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(TOOL_PAD, midY);
  ctx.lineTo(TOOL_PAD + cardW, midY);
  ctx.moveTo(splitX, midY);
  ctx.lineTo(splitX, cardY + cardH);
  ctx.stroke();

  const colMaxW = cardW / 2 - 56;
  drawStackColumn(ctx, TOOL_PAD + 28, midY, colMaxW, pg.v4Label, v4, data.v4NetworkName, data.v4Region, data.v4TypeLabel, locale, {
    emptyText: pg.v4Unreachable,
  });
  drawStackColumn(ctx, splitX + 28, midY, colMaxW, pg.v6Label, v6, data.v6NetworkName, data.v6Region, data.v6TypeLabel, locale, {
    statusChip: v6Chip,
    emptyText: hasV4 ? pg.v6Unreachable : pg.unreachableShort,
  });

  drawToolFooter(ctx, `detectradar.com${localePath('/ipv6-leak-test/', locale)}`, locale, canvasH);
  return toPngBlob(canvas, locale);
}
