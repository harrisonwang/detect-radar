import { getMessages, type Locale } from '../../i18n';
import {
  connectorStart,
  DIAL_TICKS,
  QUADRANT_META,
  RADAR_GEO,
  solveAllRadarBlips,
  type RadarQuadrantId,
} from '../radarSolver';
import type { ReportModel } from '../report';
import type { RadarGrade } from '../types';
import { SANS, drawText, font, getSharePalette } from './canvas';

export function drawFramelessGrade(
  ctx: CanvasRenderingContext2D,
  grade: RadarGrade,
  x: number,
  cy: number,
  size: number,
  align: 'left' | 'center' = 'center',
): number {
  const pal = getSharePalette();
  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.fillStyle = pal.gradeHex[grade];

  if (grade.length > 1) {
    const letterSize = Math.round(size * 0.8);
    ctx.font = font(letterSize, 700, SANS);
    const singleW = ctx.measureText(grade[0]).width;
    const advance = singleW * 0.94;
    const totalW = singleW + advance;
    const baselineY = cy + letterSize * 0.03;
    ctx.textAlign = 'center';
    const cx = align === 'left' ? x + totalW / 2 : x;
    ctx.fillText(grade[0], cx - advance / 2, baselineY);
    ctx.fillText(grade[1], cx + advance / 2, baselineY);
    ctx.restore();
    return totalW;
  }

  ctx.font = font(size, 700, SANS);
  const w = ctx.measureText(grade).width;
  ctx.textAlign = align;
  ctx.fillText(grade, x, cy + size * 0.03);
  ctx.restore();
  return w;
}

export function drawHighlightedSubtitle(
  ctx: CanvasRenderingContext2D,
  report: ReportModel,
  locale: Locale,
  x: number,
  y: number,
  fontSize: number,
  maxW?: number,
) {
  const pal = getSharePalette();
  const gr = report.radarSummary.grade;
  const countColor = gr.anomalyCount === 0 ? pal.sig : pal.gradeHex[gr.grade];
  const parts = getMessages(locale).home.grade.radarSub.parts;
  const segs: { text: string; color: string; bold: boolean }[] = [];

  if (gr.grade === '?') {
    if (gr.outerUnknownCount > 0) {
      segs.push(
        { text: parts.incompletePrefix, color: pal.muted, bold: false },
        { text: String(gr.outerUnknownCount), color: pal.primary, bold: true },
        { text: parts.incompletePosterSuffix, color: pal.muted, bold: false },
      );
    } else {
      segs.push({ text: gr.subtitle, color: pal.muted, bold: false });
    }
  } else {
    if (parts.anomalyPrefix) segs.push({ text: parts.anomalyPrefix, color: pal.muted, bold: false });
    segs.push(
      { text: String(gr.anomalyCount), color: countColor, bold: true },
      { text: parts.anomalyUnit(gr.anomalyCount), color: pal.muted, bold: false },
    );
    if (gr.outerHintCount > 0) {
      segs.push(
        { text: ' · ', color: pal.dim, bold: false },
        { text: String(gr.outerHintCount), color: pal.primary, bold: true },
        { text: parts.hintUnit(gr.outerHintCount), color: pal.muted, bold: false },
      );
    }
    if (gr.outerUnknownCount > 0) {
      segs.push({ text: parts.unmeasuredPart(gr.outerUnknownCount), color: pal.muted, bold: false });
    }
  }

  let effSize = fontSize;
  if (maxW && maxW > 0) {
    let measured = 0;
    for (const seg of segs) {
      ctx.font = font(fontSize, seg.bold ? 600 : 400, SANS);
      measured += ctx.measureText(seg.text).width;
    }
    if (measured > maxW) effSize = Math.max(13, Math.floor(fontSize * (maxW / measured) * 0.98));
  }

  let cursor = x;
  for (const seg of segs) {
    const f = font(effSize, seg.bold ? 600 : 400, SANS);
    drawText(ctx, seg.text, cursor, y, { font: f, color: seg.color });
    ctx.font = f;
    cursor += ctx.measureText(seg.text).width;
  }
}

export function drawRadarScanner(
  ctx: CanvasRenderingContext2D,
  report: ReportModel,
  locale: Locale,
  originX: number,
  originY: number,
  targetW: number,
) {
  const pal = getSharePalette();
  const r = pal.radar;
  const gr = report.radarSummary.grade;
  const showCleanAccents = gr.grade === 'SS' || gr.grade === 'S' || gr.grade === 'A';
  const cleanSet = new Set<RadarQuadrantId>(gr.cleanQuadrants);
  const cornerLabels = getMessages(locale).home.grade.quadrants;
  const solved = solveAllRadarBlips(gr.blips, cornerLabels);
  const s = targetW / RADAR_GEO.W;
  const { cx, cy, R_outer, R_middle, R_inner } = RADAR_GEO;
  const originStroke = gr.grade === 'SS' || gr.grade === 'S' ? pal.sig : r.origin;

  ctx.save();
  ctx.translate(originX, originY);
  ctx.scale(s, s);

  for (const q of QUADRANT_META) {
    drawText(ctx, cornerLabels[q.id], q.labelX, q.labelY - 3, {
      font: font(11.5, 500, SANS),
      color: showCleanAccents && cleanSet.has(q.id) ? pal.sig : pal.dim,
      align: q.anchor === 'start' ? 'left' : 'right',
    });
  }

  ctx.fillStyle = r.dialBg;
  ctx.strokeStyle = r.ring;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx, cy, R_outer, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  for (const tick of DIAL_TICKS) {
    const isCleanTick = showCleanAccents && tick.quadrant && cleanSet.has(tick.quadrant);
    ctx.strokeStyle = isCleanTick ? r.cleanTick : tick.cardinal ? r.tickCardinal : r.tick;
    ctx.lineWidth = tick.cardinal ? 1.15 : 0.95;
    ctx.beginPath();
    ctx.moveTo(tick.x1, tick.y1);
    ctx.lineTo(tick.x2, tick.y2);
    ctx.stroke();
  }

  if (showCleanAccents) {
    const arcPad = (2.4 * Math.PI) / 180;
    ctx.save();
    ctx.strokeStyle = r.cleanArc;
    ctx.lineWidth = 1.55;
    ctx.lineCap = 'round';
    for (const q of QUADRANT_META) {
      if (!cleanSet.has(q.id)) continue;
      ctx.beginPath();
      ctx.arc(cx, cy, R_outer, (q.qBase * Math.PI) / 180 + arcPad, ((q.qBase + 90) * Math.PI) / 180 - arcPad);
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.save();
  ctx.strokeStyle = r.ringSoft;
  ctx.lineWidth = 1;
  ctx.setLineDash([2.2, 3]);
  ctx.beginPath();
  ctx.arc(cx, cy, R_middle, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = r.ring;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, R_inner, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = r.axis;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - R_outer, cy);
  ctx.lineTo(cx + R_outer, cy);
  ctx.moveTo(cx, cy - R_outer);
  ctx.lineTo(cx, cy + R_outer);
  ctx.stroke();

  ctx.strokeStyle = originStroke;
  ctx.fillStyle = originStroke;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(cx - 4.5, cy);
  ctx.lineTo(cx + 4.5, cy);
  ctx.moveTo(cx, cy - 4.5);
  ctx.lineTo(cx, cy + 4.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 2.1, 0, Math.PI * 2);
  ctx.fill();

  for (const node of solved) {
    const { dx, dy, pillBox } = node;
    const line = connectorStart(dx, dy, pillBox.x1, pillBox.y1, pillBox.x2, pillBox.y2);
    ctx.strokeStyle = r.connector;
    ctx.lineWidth = 1;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(line.lx1, line.ly1);
    ctx.lineTo(line.lx2, line.ly2);
    ctx.stroke();

    if (node.ring === 'inner' || node.ring === 'middle') {
      const inner = node.ring === 'inner';
      ctx.fillStyle = inner ? pal.leakSoft : pal.warnSoft;
      ctx.beginPath();
      ctx.arc(dx, dy, inner ? 7.8 : 7.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = inner ? pal.leak : pal.warn;
      ctx.strokeStyle = r.dotRing;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(dx, dy, inner ? 4.1 : 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (node.ring === 'outer_hint') {
      ctx.fillStyle = pal.infoSoft;
      ctx.strokeStyle = pal.info;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(dx, dy, 3.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.save();
      ctx.fillStyle = r.unknownFill;
      ctx.strokeStyle = pal.unknown;
      ctx.lineWidth = 1.35;
      ctx.setLineDash([2.1, 1.7]);
      ctx.beginPath();
      ctx.arc(dx, dy, 4.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = r.pillBg;
    ctx.strokeStyle = r.pillBorder;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.roundRect(pillBox.x1, pillBox.y1, node.pw, node.ph, 4);
    ctx.fill();
    ctx.stroke();
    drawText(ctx, node.label, pillBox.bx, pillBox.by + 0.4, {
      font: font(11, 600, SANS),
      color: node.ring === 'outer_hint' || node.ring === 'outer_unknown' ? r.pillTextHint : r.pillText,
      align: 'center',
    });
  }
  ctx.restore();
}
