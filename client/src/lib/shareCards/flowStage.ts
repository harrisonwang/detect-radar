import { getLocaleConfig, getMessages, type Locale } from '../../i18n';
import { maskIP, maskIPsInText } from '../ipDisplay';
import type { DNSExit } from '../types';
import {
  MONO,
  SANS,
  TOOL_H,
  TOOL_PAD,
  TOOL_W,
  chip,
  dot,
  drawCanvasBackdrop,
  drawCrosshairMark,
  drawText,
  font,
  getSharePalette,
  panel,
  truncate,
} from './canvas';

export function drawToolBackground(ctx: CanvasRenderingContext2D, height = TOOL_H) {
  drawCanvasBackdrop(ctx, TOOL_W, height);
}

function formatStamp(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function drawToolHeader(
  ctx: CanvasRenderingContext2D,
  subtitle: string,
  timeMs: number,
  locale: Locale = 'zh-CN',
) {
  const pal = getSharePalette();
  const y = TOOL_PAD + 6;
  const localeCfg = getLocaleConfig(locale);
  drawCrosshairMark(ctx, TOOL_PAD + 12, y, 12, pal.sig);
  drawText(ctx, 'DetectRadar', TOOL_PAD + 32, y, { font: font(25, 700, MONO), color: pal.strong });
  if (localeCfg.brandTagline) {
    const bw = ctx.measureText('DetectRadar').width;
    drawText(ctx, ` · ${localeCfg.brandTagline}`, TOOL_PAD + 32 + bw + 4, y + 1, {
      font: font(18.5, 500, SANS),
      color: pal.muted,
    });
  }
  drawText(ctx, subtitle, TOOL_W - TOOL_PAD, y - 9, { font: font(14, 500), color: pal.secondary, align: 'right' });
  drawText(ctx, formatStamp(timeMs), TOOL_W - TOOL_PAD, y + 12, { font: font(12, 400, MONO), color: pal.dim, align: 'right' });
}

export function drawToolFooter(
  ctx: CanvasRenderingContext2D,
  urlText: string,
  locale: Locale,
  height = TOOL_H,
) {
  const pal = getSharePalette();
  const fy = height - TOOL_PAD + 14;
  const localeCfg = getLocaleConfig(locale);
  dot(ctx, TOOL_PAD + 4, fy, pal.sig, pal.sigSoft, 3.5);
  drawText(ctx, urlText, TOOL_PAD + 18, fy, { font: font(14.5, 600, MONO), color: pal.primary });
  if (localeCfg.searchFallback) {
    const urlW = ctx.measureText(urlText).width;
    drawText(ctx, ` · ${localeCfg.searchFallback}`, TOOL_PAD + 18 + urlW + 2, fy + 0.5, {
      font: font(13.5, 400, SANS),
      color: pal.muted,
    });
  }
  drawText(ctx, getMessages(locale).common.shareFooterNote, TOOL_W - TOOL_PAD, fy, {
    font: font(12.5),
    color: pal.dim,
    align: 'right',
  });
}

export function drawExitColumn(
  ctx: CanvasRenderingContext2D,
  lx: number,
  midY: number,
  maxW: number,
  exit: DNSExit | null,
  exitNetworkName: string,
  exitRegion: string,
  exitTypeLabel: string,
  locale: Locale,
) {
  const pal = getSharePalette();
  const c = getMessages(locale).common;
  drawText(ctx, c.exitIP, lx, midY + 28, { font: font(13, 500), color: pal.muted });
  if (exit?.ip) {
    ctx.font = font(16, 600);
    drawText(ctx, truncate(ctx, `${exitNetworkName}  ${exitRegion}`, maxW), lx, midY + 62, {
      font: font(16, 600),
      color: pal.primary,
    });
    ctx.font = font(28, 700, MONO);
    drawText(ctx, truncate(ctx, maskIP(exit.ip), maxW), lx, midY + 104, {
      font: font(28, 700, MONO),
      color: pal.strong,
    });
    let mx = lx;
    if (exitTypeLabel) {
      mx += chip(ctx, mx, midY + 146, exitTypeLabel, pal.secondary, pal.panelAlt, pal.border) + 10;
    }
    if (exit.asn) {
      drawText(ctx, exit.asn, mx, midY + 146, { font: font(12.5, 400, MONO), color: pal.muted });
    }
  } else {
    drawText(ctx, c.unavailable, lx, midY + 72, { font: font(15), color: pal.muted });
  }
}

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  pts: readonly (readonly [number, number])[],
  fill: string,
  stroke?: string,
  lineWidth = 0.9,
) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function drawWireBadge(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  label: string,
) {
  const s3 = getSharePalette().stage3d;
  ctx.font = font(10.5, 500, MONO);
  const w = Math.max(40, ctx.measureText(label).width + 18);
  const h = 20;
  ctx.fillStyle = s3.wireBadgeBg;
  ctx.strokeStyle = s3.wireBadgeBorder;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(cx - w / 2, cy - h / 2, w, h, h / 2);
  ctx.fill();
  ctx.stroke();
  drawText(ctx, label, cx, cy + 0.5, { font: font(10.5, 500, MONO), color: s3.wireBadgeText, align: 'center' });
}

interface FlowDiamondSpec {
  browserLabel: string;
  upperColor: string;
  upperTopFill: string;
  upperGlow: string;
  upperHalted: boolean;
  upperTitle: string;
  upperSub: string;
  upperLeftBadge: string;
  upperRightBadge?: string;
  lowerExitLabel: string;
  lowerExitIP: string;
  lowerExitSubSuffix: string;
  lowerHalted?: boolean;
  lowerLeftBadge: string;
  lowerRightBadge?: string;
  rightColor: string;
  rightTitle: string;
  rightSub: string;
}

export function drawFlowDiamondStage(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  spec: FlowDiamondSpec,
) {
  const pal = getSharePalette();
  const s3 = pal.stage3d;
  panel(ctx, x, y, w, h, pal.stage, 14, pal.line);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 14);
  ctx.clip();

  ctx.strokeStyle = s3.grid;
  ctx.lineWidth = 0.8;
  const dw = 40;
  const dh = 23.09;
  for (let gx = x - dw; gx < x + w + dw; gx += dw) {
    for (let gy = y - dh; gy < y + h + dh; gy += dh) {
      ctx.beginPath();
      ctx.moveTo(gx + dw / 2, gy);
      ctx.lineTo(gx + dw, gy + dh / 2);
      ctx.lineTo(gx + dw / 2, gy + dh);
      ctx.lineTo(gx, gy + dh / 2);
      ctx.closePath();
      ctx.stroke();
    }
  }

  const bx = x + 150;
  const cy = y + h / 2;
  const mx = x + w / 2;
  const ax = x + w - 150;
  const ry = y + 78;
  const ey = y + h - 66;

  ctx.save();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = spec.upperColor;
  if (spec.upperHalted) {
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(bx, cy);
    ctx.lineTo(bx + 130, ry);
    ctx.lineTo(mx - 74, ry);
    ctx.stroke();
    ctx.setLineDash([]);
    drawText(ctx, '×', mx - 64, ry, { font: font(15, 700), color: pal.unknown, align: 'center' });
  } else {
    ctx.beginPath();
    ctx.moveTo(bx, cy);
    ctx.lineTo(bx + 130, ry);
    ctx.lineTo(ax - 130, ry);
    ctx.lineTo(ax, cy);
    ctx.stroke();
  }

  ctx.strokeStyle = spec.lowerHalted ? pal.unknown : pal.sig;
  if (spec.lowerHalted) {
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(bx, cy);
    ctx.lineTo(bx + 130, ey);
    ctx.lineTo(mx - 74, ey);
    ctx.stroke();
    ctx.setLineDash([]);
    drawText(ctx, '×', mx - 64, ey, { font: font(15, 700), color: pal.unknown, align: 'center' });
  } else {
    ctx.beginPath();
    ctx.moveTo(bx, cy);
    ctx.lineTo(bx + 130, ey);
    ctx.lineTo(ax - 130, ey);
    ctx.lineTo(ax, cy);
    ctx.stroke();
  }
  ctx.restore();

  drawWireBadge(ctx, bx + 204, ry + 22, spec.upperLeftBadge);
  if (spec.upperRightBadge) drawWireBadge(ctx, ax - 204, ry + 22, spec.upperRightBadge);
  drawWireBadge(ctx, bx + 204, ey - 22, spec.lowerLeftBadge);
  if (spec.lowerRightBadge) drawWireBadge(ctx, ax - 204, ey - 22, spec.lowerRightBadge);

  ctx.fillStyle = s3.shadow;
  ctx.beginPath();
  ctx.ellipse(bx, cy + 18, 30, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  drawPolygon(ctx, [[bx - 24, cy + 6], [bx, cy - 6], [bx + 26, cy + 6], [bx + 2, cy + 18]], s3.topNeutral, s3.leftStroke);
  drawPolygon(ctx, [[bx - 24, cy + 6], [bx + 2, cy + 18], [bx + 2, cy + 22], [bx - 24, cy + 10]], s3.left, s3.leftStroke);
  drawPolygon(ctx, [[bx - 24, cy + 6], [bx - 24, cy - 20], [bx, cy - 32], [bx, cy - 6]], s3.bezel, s3.bezelStroke);
  drawPolygon(ctx, [[bx - 21, cy + 3], [bx - 21, cy - 17], [bx - 3, cy - 26], [bx - 3, cy - 6]], s3.screen);
  drawText(ctx, spec.browserLabel, bx, cy + 38, { font: font(12, 600), color: pal.strong, align: 'center' });

  ctx.fillStyle = spec.upperGlow;
  ctx.beginPath();
  ctx.ellipse(mx, ry + 20, 30, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  drawPolygon(ctx, [[mx, ry - 22], [mx + 22, ry - 11], [mx, ry], [mx - 22, ry - 11]], spec.upperTopFill, spec.upperColor);
  drawPolygon(ctx, [[mx - 22, ry - 11], [mx, ry], [mx, ry + 18], [mx - 22, ry + 7]], s3.left, s3.leftStroke);
  drawPolygon(ctx, [[mx, ry], [mx + 22, ry - 11], [mx + 22, ry + 7], [mx, ry + 18]], s3.right, s3.rightStroke);
  ctx.strokeStyle = spec.upperColor;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(mx, ry - 11);
  ctx.lineTo(mx, ry - 26);
  ctx.stroke();
  ctx.fillStyle = spec.upperColor;
  ctx.beginPath();
  ctx.arc(mx, ry - 27, 2.8, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = font(12.5, 600);
  drawText(ctx, truncate(ctx, spec.upperTitle, 260), mx, ry - 56, {
    font: font(12.5, 600),
    color: pal.strong,
    align: 'center',
  });
  const upperSubIsIP = /^(?:\d{1,3}\.){2}|^[0-9a-fA-F]{1,4}:/.test(spec.upperSub);
  const upperSubFont = font(11, 400, upperSubIsIP ? MONO : SANS);
  ctx.font = upperSubFont;
  drawText(ctx, truncate(ctx, spec.upperSub, 260), mx, ry - 41, {
    font: upperSubFont,
    color: pal.muted,
    align: 'center',
  });

  ctx.fillStyle = pal.sigSoft;
  ctx.beginPath();
  ctx.ellipse(mx, ey + 20, 28, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  drawPolygon(ctx, [[mx, ey - 26], [mx + 21, ey - 16], [mx, ey - 6], [mx - 21, ey - 16]], s3.topSig, pal.sig);
  drawPolygon(ctx, [[mx - 21, ey - 16], [mx, ey - 6], [mx, ey + 18], [mx - 21, ey + 8]], s3.left, s3.leftStroke);
  drawPolygon(ctx, [[mx, ey - 6], [mx + 21, ey - 16], [mx + 21, ey + 8], [mx, ey + 18]], s3.right, s3.rightStroke);
  ctx.font = font(12.5, 600);
  drawText(ctx, truncate(ctx, spec.lowerExitLabel, 260), mx, ey + 34, {
    font: font(12.5, 600),
    color: pal.strong,
    align: 'center',
  });
  drawText(ctx, `${spec.lowerExitIP} · ${spec.lowerExitSubSuffix}`, mx, ey + 50, {
    font: font(11, 400, MONO),
    color: pal.muted,
    align: 'center',
  });

  ctx.strokeStyle = spec.rightColor;
  ctx.lineWidth = 1.4;
  ctx.globalAlpha = 0.5;
  ctx.beginPath();
  ctx.ellipse(ax, cy + 14, 38, 15, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 0.78;
  ctx.beginPath();
  ctx.ellipse(ax, cy + 14, 28, 11, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
  drawPolygon(ctx, [[ax, cy - 10], [ax + 24, cy + 2], [ax, cy + 14], [ax - 24, cy + 2]], s3.topNeutral, spec.rightColor);
  drawPolygon(ctx, [[ax - 24, cy + 2], [ax, cy + 14], [ax, cy + 20], [ax - 24, cy + 8]], s3.left, s3.leftStroke);
  drawPolygon(ctx, [[ax, cy + 14], [ax + 24, cy + 2], [ax + 24, cy + 8], [ax, cy + 20]], s3.right, s3.rightStroke);
  ctx.fillStyle = s3.wireBadgeBg;
  ctx.strokeStyle = spec.rightColor;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(ax, cy - 8, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = spec.rightColor;
  ctx.beginPath();
  ctx.arc(ax, cy - 8, 4.5, 0, Math.PI * 2);
  ctx.fill();
  drawText(ctx, spec.rightTitle, ax, cy + 44, { font: font(12, 600), color: pal.strong, align: 'center' });
  drawText(ctx, spec.rightSub, ax, cy + 60, { font: font(11, 600), color: spec.rightColor, align: 'center' });

  ctx.restore();
}

export function drawVerdictBand(
  ctx: CanvasRenderingContext2D,
  cardY: number,
  cardW: number,
  color: string,
  soft: string,
  title: string,
  note: string,
  locale: Locale,
) {
  const pal = getSharePalette();
  drawText(ctx, getMessages(locale).common.thisScan, TOOL_PAD + 28, cardY + 24, { font: font(12.5, 500), color: pal.muted });
  dot(ctx, TOOL_PAD + 34, cardY + 52, color, soft, 5);
  drawText(ctx, title, TOOL_PAD + 50, cardY + 52, { font: font(22, 700), color: pal.strong });
  ctx.font = font(14);
  drawText(ctx, truncate(ctx, maskIPsInText(note), cardW - 56), TOOL_PAD + 28, cardY + 82, {
    font: font(14),
    color: pal.secondary,
  });
}
