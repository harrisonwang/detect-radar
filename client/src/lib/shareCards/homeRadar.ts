import { getMessages, type Locale } from '../../i18n';
import { GRADE_HEX, GRADE_RGB } from '../radarProjection';
import {
  connectorStart,
  DIAL_TICKS,
  QUADRANT_META,
  RADAR_COLORS,
  RADAR_GEO,
  ringStyle,
  solveAllRadarBlips,
  type RadarQuadrantId,
} from '../radarSolver';
import type { ReportModel } from '../report';
import type { RadarGrade } from '../types';
import { C, SANS, drawText, font } from './canvas';

export function drawGradeBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  grade: RadarGrade,
  glowX: number,
  glowY: number,
) {
  const rgb = GRADE_RGB[grade];
  ctx.fillStyle = '#070c1a';
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = `rgba(${rgb}, 0.025)`;
  ctx.lineWidth = 1;
  for (let x = 0; x <= width; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, height);
    ctx.stroke();
  }
  for (let y = 0; y <= height; y += 48) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(width, y + 0.5);
    ctx.stroke();
  }

  const g1 = ctx.createRadialGradient(glowX, glowY, 0, glowX, glowY, Math.max(width, height) * 0.54);
  g1.addColorStop(0, `rgba(${rgb}, 0.14)`);
  g1.addColorStop(0.45, `rgba(${rgb}, 0.04)`);
  g1.addColorStop(1, `rgba(${rgb}, 0)`);
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, width, height);

  const g2 = ctx.createRadialGradient(width * 0.9, height * 0.92, 0, width * 0.9, height * 0.92, Math.max(width, height) * 0.42);
  g2.addColorStop(0, `rgba(${rgb}, 0.05)`);
  g2.addColorStop(1, `rgba(${rgb}, 0)`);
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = `rgba(${rgb}, ${grade === 'SS' ? '0.32' : '0.24'})`;
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, width - 2, height - 2);
  if (grade === 'SS') {
    ctx.strokeStyle = 'rgba(74, 222, 128, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(2, 1);
    ctx.lineTo(width - 2, 1);
    ctx.stroke();
  }
}

export function drawFramelessGrade(
  ctx: CanvasRenderingContext2D,
  grade: RadarGrade,
  x: number,
  cy: number,
  size: number,
  align: 'left' | 'center' = 'center',
): number {
  const hex = GRADE_HEX[grade];
  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.fillStyle = hex;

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
  const gr = report.radarSummary.grade;
  const countColor = gr.anomalyCount === 0 ? RADAR_COLORS.emerald : GRADE_HEX[gr.grade];
  const parts = getMessages(locale).home.grade.radarSub.parts;
  const segs: { text: string; color: string; bold: boolean }[] = [];

  if (gr.grade === '?') {
    if (gr.outerUnknownCount > 0) {
      segs.push(
        { text: parts.incompletePrefix, color: C.slate400, bold: false },
        { text: String(gr.outerUnknownCount), color: C.slate200, bold: true },
        { text: parts.incompletePosterSuffix, color: C.slate400, bold: false },
      );
    } else {
      segs.push({ text: gr.subtitle, color: C.slate400, bold: false });
    }
  } else {
    if (parts.anomalyPrefix) segs.push({ text: parts.anomalyPrefix, color: C.slate400, bold: false });
    segs.push(
      { text: String(gr.anomalyCount), color: countColor, bold: true },
      { text: parts.anomalyUnit(gr.anomalyCount), color: C.slate400, bold: false },
    );
    if (gr.outerHintCount > 0) {
      segs.push(
        { text: ' · ', color: C.slate500, bold: false },
        { text: String(gr.outerHintCount), color: RADAR_COLORS.hint, bold: true },
        { text: parts.hintUnit(gr.outerHintCount), color: C.slate400, bold: false },
      );
    }
    if (gr.outerUnknownCount > 0) {
      segs.push({ text: parts.unmeasuredPart(gr.outerUnknownCount), color: C.slate400, bold: false });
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
  const gr = report.radarSummary.grade;
  const cleanSet = new Set<RadarQuadrantId>(gr.cleanQuadrants);
  const cornerLabels = getMessages(locale).home.grade.quadrants;
  const solved = solveAllRadarBlips(gr.blips, cornerLabels);
  const s = targetW / RADAR_GEO.W;
  const { cx, cy, R_outer, R_middle, R_inner } = RADAR_GEO;
  const originStroke = gr.grade === 'SS' || gr.grade === 'S' ? 'rgba(74, 222, 128, 0.6)' : '#334155';

  ctx.save();
  ctx.translate(originX, originY);
  ctx.scale(s, s);

  for (const q of QUADRANT_META) {
    drawText(ctx, cornerLabels[q.id], q.labelX, q.labelY - 3, {
      font: font(11.5, 500, SANS),
      color: cleanSet.has(q.id) ? '#8bb8a2' : '#64748b',
      align: q.anchor === 'start' ? 'left' : 'right',
    });
  }

  ctx.fillStyle = 'rgba(11, 18, 32, 0.62)';
  ctx.strokeStyle = '#1e2d42';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx, cy, R_outer, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  for (const tick of DIAL_TICKS) {
    ctx.strokeStyle = tick.quadrant && cleanSet.has(tick.quadrant) ? 'rgba(74, 222, 128, 0.44)' : tick.cardinal ? '#2b3f5a' : '#1d2c40';
    ctx.lineWidth = tick.cardinal ? 1.15 : 0.95;
    ctx.beginPath();
    ctx.moveTo(tick.x1, tick.y1);
    ctx.lineTo(tick.x2, tick.y2);
    ctx.stroke();
  }

  const arcPad = (2.4 * Math.PI) / 180;
  ctx.save();
  ctx.strokeStyle = 'rgba(74, 222, 128, 0.56)';
  ctx.lineWidth = 1.55;
  ctx.lineCap = 'round';
  for (const q of QUADRANT_META) {
    if (!cleanSet.has(q.id)) continue;
    ctx.beginPath();
    ctx.arc(cx, cy, R_outer, (q.qBase * Math.PI) / 180 + arcPad, ((q.qBase + 90) * Math.PI) / 180 - arcPad);
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = '#192638';
  ctx.lineWidth = 1;
  ctx.setLineDash([2.2, 3]);
  ctx.beginPath();
  ctx.arc(cx, cy, R_middle, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = '#1e2d42';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, R_inner, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#1a273a';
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
    const st = ringStyle(node.ring);
    const { dx, dy, pillBox } = node;
    const line = connectorStart(dx, dy, pillBox.x1, pillBox.y1, pillBox.x2, pillBox.y2);
    ctx.strokeStyle = st.tick;
    ctx.lineWidth = 1;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(line.lx1, line.ly1);
    ctx.lineTo(line.lx2, line.ly2);
    ctx.stroke();

    if (node.ring === 'inner' || node.ring === 'middle') {
      const inner = node.ring === 'inner';
      ctx.fillStyle = inner ? 'rgba(248, 113, 113, 0.24)' : 'rgba(251, 191, 36, 0.22)';
      ctx.beginPath();
      ctx.arc(dx, dy, inner ? 8.2 : 7.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = inner ? RADAR_COLORS.coral : RADAR_COLORS.amber;
      ctx.beginPath();
      ctx.arc(dx, dy, inner ? 4.2 : 3.9, 0, Math.PI * 2);
      ctx.fill();
    } else if (node.ring === 'outer_hint') {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.strokeStyle = RADAR_COLORS.hint;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(dx, dy, 3.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.save();
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.35;
      ctx.setLineDash([2.1, 1.7]);
      ctx.beginPath();
      ctx.arc(dx, dy, 4.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = 'rgba(16, 25, 42, 0.92)';
    ctx.strokeStyle = st.border;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.roundRect(pillBox.x1, pillBox.y1, node.pw, node.ph, 4);
    ctx.fill();
    ctx.stroke();
    drawText(ctx, node.label, pillBox.bx, pillBox.by + 0.4, { font: font(11, 600, SANS), color: st.text, align: 'center' });
  }
  ctx.restore();
}
