import { getLocaleConfig, getMessages, type Locale } from '../../i18n';
import { maskIP, maskIPsInText } from '../ipDisplay';
import type { DNSExit } from '../types';
import {
  C,
  MONO,
  SANS,
  TOOL_H,
  TOOL_PAD,
  TOOL_W,
  chip,
  dot,
  drawDeepSpaceGrid,
  drawText,
  font,
  panel,
  truncate,
} from './canvas';

export function drawToolBackground(ctx: CanvasRenderingContext2D, height = TOOL_H) {
  drawDeepSpaceGrid(ctx, TOOL_W, height);

  const g1 = ctx.createRadialGradient(0, 0, 0, 0, 0, 560);
  g1.addColorStop(0, 'rgba(34, 197, 94, 0.10)');
  g1.addColorStop(1, 'rgba(34, 197, 94, 0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, TOOL_W, height);

  const g2 = ctx.createRadialGradient(TOOL_W, height, 0, TOOL_W, height, 620);
  g2.addColorStop(0, 'rgba(37, 99, 235, 0.10)');
  g2.addColorStop(1, 'rgba(37, 99, 235, 0)');
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, TOOL_W, height);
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
  const y = TOOL_PAD + 6;
  const localeCfg = getLocaleConfig(locale);
  drawText(ctx, 'Detect', TOOL_PAD, y, { font: font(26, 700, MONO), color: C.white });
  const dw = ctx.measureText('Detect').width;
  drawText(ctx, 'Radar', TOOL_PAD + dw, y, { font: font(26, 700, MONO), color: C.radar });
  if (localeCfg.brandTagline) {
    const rw = ctx.measureText('Radar').width;
    drawText(ctx, ` · ${localeCfg.brandTagline}`, TOOL_PAD + dw + rw + 4, y + 1, {
      font: font(19, 500, SANS),
      color: C.slate300,
    });
  }
  drawText(ctx, subtitle, TOOL_W - TOOL_PAD, y - 9, { font: font(14, 500), color: C.slate400, align: 'right' });
  drawText(ctx, formatStamp(timeMs), TOOL_W - TOOL_PAD, y + 12, { font: font(12, 400, MONO), color: C.slate600, align: 'right' });
}

export function drawToolFooter(
  ctx: CanvasRenderingContext2D,
  urlText: string,
  locale: Locale,
  height = TOOL_H,
) {
  const fy = height - TOOL_PAD + 14;
  const localeCfg = getLocaleConfig(locale);
  dot(ctx, TOOL_PAD + 4, fy, C.radar, C.sigSoft, 3.5);
  drawText(ctx, urlText, TOOL_PAD + 18, fy, { font: font(14.5, 600, MONO), color: C.slate200 });
  if (localeCfg.searchFallback) {
    const urlW = ctx.measureText(urlText).width;
    drawText(ctx, ` · ${localeCfg.searchFallback}`, TOOL_PAD + 18 + urlW + 2, fy + 0.5, {
      font: font(13.5, 400, SANS),
      color: C.slate400,
    });
  }
  drawText(ctx, getMessages(locale).common.shareFooterNote, TOOL_W - TOOL_PAD, fy, {
    font: font(12.5),
    color: C.slate500,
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
  const c = getMessages(locale).common;
  drawText(ctx, c.exitIP, lx, midY + 28, { font: font(13, 500), color: C.slate400 });
  if (exit?.ip) {
    ctx.font = font(16, 600);
    drawText(ctx, truncate(ctx, `${exitNetworkName}  ${exitRegion}`, maxW), lx, midY + 62, {
      font: font(16, 600),
      color: C.slate200,
    });
    ctx.font = font(28, 700, MONO);
    drawText(ctx, truncate(ctx, maskIP(exit.ip), maxW), lx, midY + 104, {
      font: font(28, 700, MONO),
      color: C.white,
    });
    let mx = lx;
    if (exitTypeLabel) {
      mx += chip(ctx, mx, midY + 146, exitTypeLabel, C.slate300, 'rgba(148,163,184,0.08)', C.line) + 10;
    }
    if (exit.asn) {
      drawText(ctx, exit.asn, mx, midY + 146, { font: font(12.5, 400, MONO), color: C.slate400 });
    }
  } else {
    drawText(ctx, c.unavailable, lx, midY + 72, { font: font(15), color: C.slate400 });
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
  textColor: string,
  borderColor: string,
) {
  ctx.font = font(10.5, 500, MONO);
  const w = Math.max(40, ctx.measureText(label).width + 18);
  const h = 20;
  ctx.fillStyle = '#050d1d';
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(cx - w / 2, cy - h / 2, w, h, h / 2);
  ctx.fill();
  ctx.stroke();
  drawText(ctx, label, cx, cy + 0.5, { font: font(10.5, 500, MONO), color: textColor, align: 'center' });
}

export interface FlowDiamondSpec {
  browserLabel: string;
  upperColor: string;
  upperTopFill: string;
  upperGlow: string;
  upperHalted: boolean;
  upperTitle: string;
  upperTitleColor: string;
  upperSub: string;
  upperSubColor: string;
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
  panel(ctx, x, y, w, h, C.stage, 14);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 14);
  ctx.clip();

  ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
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
    drawText(ctx, '×', mx - 64, ry, { font: font(15, 700), color: C.unknown, align: 'center' });
  } else {
    ctx.beginPath();
    ctx.moveTo(bx, cy);
    ctx.lineTo(bx + 130, ry);
    ctx.lineTo(ax - 130, ry);
    ctx.lineTo(ax, cy);
    ctx.stroke();
  }

  ctx.strokeStyle = spec.lowerHalted ? C.unknown : C.sig;
  if (spec.lowerHalted) {
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(bx, cy);
    ctx.lineTo(bx + 130, ey);
    ctx.lineTo(mx - 74, ey);
    ctx.stroke();
    ctx.setLineDash([]);
    drawText(ctx, '×', mx - 64, ey, { font: font(15, 700), color: C.unknown, align: 'center' });
  } else {
    ctx.beginPath();
    ctx.moveTo(bx, cy);
    ctx.lineTo(bx + 130, ey);
    ctx.lineTo(ax - 130, ey);
    ctx.lineTo(ax, cy);
    ctx.stroke();
  }
  ctx.restore();

  drawWireBadge(ctx, bx + 204, ry + 22, spec.upperLeftBadge, C.slate300, spec.upperColor);
  if (spec.upperRightBadge) {
    drawWireBadge(ctx, ax - 204, ry + 22, spec.upperRightBadge, C.slate300, 'rgba(148,163,184,0.3)');
  }
  const lowerWireColor = spec.lowerHalted ? C.unknown : '#86efac';
  const lowerBadgeBorder = spec.lowerHalted ? 'rgba(148,163,184,0.35)' : 'rgba(74,222,128,0.42)';
  drawWireBadge(ctx, bx + 204, ey - 22, spec.lowerLeftBadge, lowerWireColor, lowerBadgeBorder);
  if (spec.lowerRightBadge) {
    drawWireBadge(ctx, ax - 204, ey - 22, spec.lowerRightBadge, lowerWireColor, 'rgba(148,163,184,0.3)');
  }

  ctx.fillStyle = 'rgba(0,0,0,0.48)';
  ctx.beginPath();
  ctx.ellipse(bx, cy + 18, 30, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  drawPolygon(ctx, [[bx - 24, cy + 6], [bx, cy - 6], [bx + 26, cy + 6], [bx + 2, cy + 18]], '#293548', '#475569');
  drawPolygon(ctx, [[bx - 24, cy + 6], [bx + 2, cy + 18], [bx + 2, cy + 22], [bx - 24, cy + 10]], '#141e30', '#334155');
  drawPolygon(ctx, [[bx - 24, cy + 6], [bx - 24, cy - 20], [bx, cy - 32], [bx, cy - 6]], '#0f172a', '#64748b');
  drawPolygon(ctx, [[bx - 21, cy + 3], [bx - 21, cy - 17], [bx - 3, cy - 26], [bx - 3, cy - 6]], '#0f2942');
  drawText(ctx, spec.browserLabel, bx, cy + 38, { font: font(12, 600), color: C.slate200, align: 'center' });

  ctx.fillStyle = spec.upperGlow;
  ctx.beginPath();
  ctx.ellipse(mx, ry + 20, 30, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  drawPolygon(ctx, [[mx, ry - 22], [mx + 22, ry - 11], [mx, ry], [mx - 22, ry - 11]], spec.upperTopFill, spec.upperColor);
  drawPolygon(ctx, [[mx - 22, ry - 11], [mx, ry], [mx, ry + 18], [mx - 22, ry + 7]], '#182234', '#334155');
  drawPolygon(ctx, [[mx, ry], [mx + 22, ry - 11], [mx + 22, ry + 7], [mx, ry + 18]], '#0b1220', '#1e293b');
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
    color: spec.upperTitleColor,
    align: 'center',
  });
  const upperSubIsIP = /^(?:\d{1,3}\.){2}|^[0-9a-fA-F]{1,4}:/.test(spec.upperSub);
  const upperSubFont = font(11, 400, upperSubIsIP ? MONO : SANS);
  ctx.font = upperSubFont;
  drawText(ctx, truncate(ctx, spec.upperSub, 260), mx, ry - 41, {
    font: upperSubFont,
    color: spec.upperSubColor,
    align: 'center',
  });

  ctx.fillStyle = 'rgba(74, 222, 128, 0.14)';
  ctx.beginPath();
  ctx.ellipse(mx, ey + 20, 28, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  drawPolygon(ctx, [[mx, ey - 26], [mx + 21, ey - 16], [mx, ey - 6], [mx - 21, ey - 16]], '#12402b', C.sig);
  drawPolygon(ctx, [[mx - 21, ey - 16], [mx, ey - 6], [mx, ey + 18], [mx - 21, ey + 8]], '#182234', '#334155');
  drawPolygon(ctx, [[mx, ey - 6], [mx + 21, ey - 16], [mx + 21, ey + 8], [mx, ey + 18]], '#0b1220', '#1e293b');
  ctx.font = font(12.5, 600);
  drawText(ctx, truncate(ctx, spec.lowerExitLabel, 260), mx, ey + 34, {
    font: font(12.5, 600),
    color: C.white,
    align: 'center',
  });
  drawText(ctx, `${spec.lowerExitIP} · ${spec.lowerExitSubSuffix}`, mx, ey + 50, {
    font: font(11, 400, MONO),
    color: C.slate400,
    align: 'center',
  });

  ctx.strokeStyle = spec.rightColor;
  ctx.lineWidth = 1.4;
  ctx.globalAlpha = 0.6;
  ctx.beginPath();
  ctx.ellipse(ax, cy + 14, 38, 15, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  ctx.ellipse(ax, cy + 14, 28, 11, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;
  drawPolygon(ctx, [[ax, cy - 10], [ax + 24, cy + 2], [ax, cy + 14], [ax - 24, cy + 2]], '#293548', spec.rightColor);
  drawPolygon(ctx, [[ax - 24, cy + 2], [ax, cy + 14], [ax, cy + 20], [ax - 24, cy + 8]], '#182234', '#334155');
  drawPolygon(ctx, [[ax, cy + 14], [ax + 24, cy + 2], [ax + 24, cy + 8], [ax, cy + 20]], '#0b1220', '#1e293b');
  ctx.fillStyle = '#040d1d';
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
  drawText(ctx, spec.rightTitle, ax, cy + 44, { font: font(12, 600), color: C.white, align: 'center' });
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
  const vg = ctx.createLinearGradient(TOOL_PAD, cardY, TOOL_PAD + cardW * 0.66, cardY + 102);
  vg.addColorStop(0, soft);
  vg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(TOOL_PAD, cardY, cardW, 102, [14, 14, 0, 0]);
  ctx.clip();
  ctx.fillStyle = vg;
  ctx.fillRect(TOOL_PAD, cardY, cardW, 102);
  ctx.restore();

  drawText(ctx, getMessages(locale).common.thisScan, TOOL_PAD + 28, cardY + 24, { font: font(12.5, 500), color: C.slate400 });
  dot(ctx, TOOL_PAD + 34, cardY + 52, color, soft, 5);
  drawText(ctx, title, TOOL_PAD + 50, cardY + 52, { font: font(22, 700), color: C.white });
  ctx.font = font(14);
  drawText(ctx, truncate(ctx, maskIPsInText(note), cardW - 56), TOOL_PAD + 28, cardY + 82, {
    font: font(14),
    color: C.slate300,
  });
}
