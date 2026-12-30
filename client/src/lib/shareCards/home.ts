import { getLocaleConfig, getMessages, type Locale } from '../../i18n';
import { formatCompareLocation, formatCompareOperator } from '../comparePresentation';
import { maskIP } from '../ipDisplay';
import { GRADE_HEX, GRADE_RGB } from '../radarProjection';
import {
  QUADRANT_META,
  RADAR_COLORS,
  RADAR_GEO,
  solveAllRadarBlips,
  type RadarQuadrantId,
  type RadarRing,
} from '../radarSolver';
import type { ReportModel } from '../report';
import { isPositiveScanImprovement, type ScanDiff } from '../scanHistory';
import type { CompareSession, RadarGrade } from '../types';
import {
  C,
  MONO,
  SANS,
  SCALE,
  drawBorderlessPill,
  drawCrosshairMark,
  drawText,
  font,
  toPngBlob,
  truncate,
} from './canvas';

export type ShareCardLayout = 'landscape' | 'portrait';

export interface ShareCardOptions {
  locale?: Locale;
  terminalCompare?: CompareSession | null;
  scanDiff?: ScanDiff | null;
  layout?: ShareCardLayout;
}

function resolvePosterFooterCta(grade: RadarGrade, locale: Locale): string {
  const gr = getMessages(locale).home.grade;
  return grade === 'SS' || grade === 'S' || grade === 'A' ? gr.posterCta : gr.posterCtaDiag;
}

function formatDateOnly(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function drawGradeBackdrop(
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

  // Subtle architectural grid tinted to the grade tone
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

  // Primary restrained ambient wash
  const rMain = Math.max(width, height) * 0.54;
  const g1 = ctx.createRadialGradient(glowX, glowY, 0, glowX, glowY, rMain);
  g1.addColorStop(0, `rgba(${rgb}, 0.14)`);
  g1.addColorStop(0.45, `rgba(${rgb}, 0.04)`);
  g1.addColorStop(1, `rgba(${rgb}, 0)`);
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, width, height);

  // Subtle counter-wash
  const rSub = Math.max(width, height) * 0.42;
  const g2 = ctx.createRadialGradient(width * 0.9, height * 0.92, 0, width * 0.9, height * 0.92, rSub);
  g2.addColorStop(0, `rgba(${rgb}, 0.05)`);
  g2.addColorStop(1, `rgba(${rgb}, 0)`);
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, width, height);

  // Crisp tinted edge hairline + subtle bright top rim for SS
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

/** Draw frameless bold grade glyph (returns rendered visual width for adjacent alignment) */
function drawFramelessGrade(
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

function drawHighlightedSubtitle(
  ctx: CanvasRenderingContext2D,
  report: ReportModel,
  locale: Locale,
  x: number,
  y: number,
  fontSize: number,
  maxW?: number,
) {
  const gr = report.radarSummary.grade;
  const gradeHexColor = GRADE_HEX[gr.grade];
  const countColor = gr.anomalyCount === 0 ? RADAR_COLORS.emerald : gradeHexColor;

  type Segment = { text: string; color: string; bold: boolean };
  const segs: Segment[] = [];

  const parts = getMessages(locale).home.grade.radarSub.parts;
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
    if (parts.anomalyPrefix) {
      segs.push({ text: parts.anomalyPrefix, color: C.slate400, bold: false });
    }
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

  const measureTotal = (sz: number) => {
    let w = 0;
    for (const seg of segs) {
      ctx.font = font(sz, seg.bold ? 600 : 400, SANS);
      w += ctx.measureText(seg.text).width;
    }
    return w;
  };

  let effSize = fontSize;
  if (maxW && maxW > 0) {
    const measured = measureTotal(fontSize);
    if (measured > maxW) {
      effSize = Math.max(13, Math.floor(fontSize * (maxW / measured) * 0.98));
    }
  }

  let cursor = x;
  for (const seg of segs) {
    const f = font(effSize, seg.bold ? 600 : 400, SANS);
    drawText(ctx, seg.text, cursor, y, { font: f, color: seg.color });
    ctx.font = f;
    cursor += ctx.measureText(seg.text).width;
  }
}

function ringColors(ring: RadarRing) {
  if (ring === 'inner') {
    return {
      tick: 'rgba(248, 113, 113, 0.55)',
      text: '#fca5a5',
      border: 'rgba(248, 113, 113, 0.38)',
    };
  }
  if (ring === 'middle') {
    return {
      tick: 'rgba(251, 191, 36, 0.55)',
      text: '#fde68a',
      border: 'rgba(251, 191, 36, 0.36)',
    };
  }
  if (ring === 'outer_hint') {
    return {
      tick: 'rgba(56, 189, 248, 0.45)',
      text: '#bae6fd',
      border: 'rgba(56, 189, 248, 0.3)',
    };
  }
  return {
    tick: 'rgba(148, 163, 184, 0.45)',
    text: '#cbd5e1',
    border: 'rgba(100, 116, 139, 0.44)',
  };
}

/**
 * Draw the exact 4-quadrant 3-ring anomaly scanner using the shared RADAR_GEO
 * and zero-overlap pill solver (100% consistent with RadarCard.svelte).
 */
function drawRadarScanner(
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
  const isPure = gr.grade === 'SS' || gr.grade === 'S';
  const originStroke = isPure ? 'rgba(74, 222, 128, 0.6)' : '#334155';

  ctx.save();
  ctx.translate(originX, originY);
  ctx.scale(s, s);

  // 1. Four Corner Quadrant Labels
  for (const q of QUADRANT_META) {
    drawText(ctx, cornerLabels[q.id], q.labelX, q.labelY - 3, {
      font: font(11.5, 500, SANS),
      color: cleanSet.has(q.id) ? '#8bb8a2' : '#64748b',
      align: q.anchor === 'start' ? 'left' : 'right',
    });
  }

  // 2. Outer Ring (R=108) + 12 × 30° Rim Ticks + Clean-Quadrant 90° Rim-Arc Locks
  ctx.fillStyle = 'rgba(11, 18, 32, 0.62)';
  ctx.strokeStyle = '#1e2d42';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx, cy, R_outer, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  for (let idx = 0; idx < 12; idx++) {
    const deg = idx * 30;
    const rad = (deg * Math.PI) / 180;
    const cardinal = deg % 90 === 0;
    const innerR = cardinal ? R_outer - 5 : R_outer - 3.2;
    const tickQuad: RadarQuadrantId | null = cardinal
      ? null
      : deg < 90
        ? 'BR'
        : deg < 180
          ? 'BL'
          : deg < 270
            ? 'TL'
            : 'TR';
    ctx.strokeStyle =
      tickQuad && cleanSet.has(tickQuad)
        ? 'rgba(74, 222, 128, 0.44)'
        : cardinal
          ? '#2b3f5a'
          : '#1d2c40';
    ctx.lineWidth = cardinal ? 1.15 : 0.95;
    ctx.beginPath();
    ctx.moveTo(cx + innerR * Math.cos(rad), cy + innerR * Math.sin(rad));
    ctx.lineTo(cx + R_outer * Math.cos(rad), cy + R_outer * Math.sin(rad));
    ctx.stroke();
  }

  const arcPad = (2.4 * Math.PI) / 180;
  ctx.save();
  ctx.strokeStyle = 'rgba(74, 222, 128, 0.56)';
  ctx.lineWidth = 1.55;
  ctx.lineCap = 'round';
  for (const q of QUADRANT_META) {
    if (!cleanSet.has(q.id)) continue;
    const a0 = (q.qBase * Math.PI) / 180 + arcPad;
    const a1 = ((q.qBase + 90) * Math.PI) / 180 - arcPad;
    ctx.beginPath();
    ctx.arc(cx, cy, R_outer, a0, a1);
    ctx.stroke();
  }
  ctx.restore();

  // 3. Middle Dashed Ring (R=74)
  ctx.save();
  ctx.strokeStyle = '#192638';
  ctx.lineWidth = 1;
  ctx.setLineDash([2.2, 3]);
  ctx.beginPath();
  ctx.arc(cx, cy, R_middle, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 4. Inner Solid Ring (R=42)
  ctx.strokeStyle = '#1e2d42';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, R_inner, 0, Math.PI * 2);
  ctx.stroke();

  // 5. Orthogonal Crosshair Axes (+)
  ctx.strokeStyle = '#1a273a';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - R_outer, cy);
  ctx.lineTo(cx + R_outer, cy);
  ctx.moveTo(cx, cy - R_outer);
  ctx.lineTo(cx, cy + R_outer);
  ctx.stroke();

  // 6. Quiet Exit Origin Crosshair (R=0, never a red dot)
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

  // 7. Zero-Overlap Solved Blips
  for (const node of solved) {
    const st = ringColors(node.ring);
    const { dx, dy, pillBox } = node;
    const nearX = Math.max(pillBox.x1, Math.min(dx, pillBox.x2));
    const nearY = Math.max(pillBox.y1, Math.min(dy, pillBox.y2));
    const vx = nearX - dx;
    const vy = nearY - dy;
    const dist = Math.hypot(vx, vy) || 1;
    const lx1 = dx + (vx / dist) * Math.min(5.2, dist);
    const ly1 = dy + (vy / dist) * Math.min(5.2, dist);

    // Connector line
    ctx.strokeStyle = st.tick;
    ctx.lineWidth = 1;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(lx1, ly1);
    ctx.lineTo(nearX, nearY);
    ctx.stroke();

    // Blip dot
    if (node.ring === 'inner') {
      ctx.fillStyle = 'rgba(248, 113, 113, 0.24)';
      ctx.beginPath();
      ctx.arc(dx, dy, 8.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = RADAR_COLORS.coral;
      ctx.beginPath();
      ctx.arc(dx, dy, 4.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (node.ring === 'middle') {
      ctx.fillStyle = 'rgba(251, 191, 36, 0.22)';
      ctx.beginPath();
      ctx.arc(dx, dy, 7.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = RADAR_COLORS.amber;
      ctx.beginPath();
      ctx.arc(dx, dy, 3.9, 0, Math.PI * 2);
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

    // Pill capsule + label
    ctx.fillStyle = 'rgba(16, 25, 42, 0.92)';
    ctx.strokeStyle = st.border;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.roundRect(pillBox.x1, pillBox.y1, node.pw, node.ph, 4);
    ctx.fill();
    ctx.stroke();

    drawText(ctx, node.label, pillBox.bx, pillBox.by + 0.4, {
      font: font(11, 600, SANS),
      color: st.text,
      align: 'center',
    });
  }

  ctx.restore();
}

function drawTerminalWhisper(
  ctx: CanvasRenderingContext2D,
  compare: CompareSession,
  x: number,
  y: number,
  w: number,
  h: number,
  locale: Locale,
  fontSize: number,
) {
  const term = compare.terminal;
  const diff = compare.comparison;
  if (!term || !diff) return;

  const isSplit = diff.state === 'different_exit';
  const isMatched = diff.state === 'same_ip';
  const tc = getMessages(locale).home.identity.terminalCompare;

  ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();

  const midY = y + h / 2;
  const dotCol = isSplit ? C.leak : isMatched ? C.sig : C.slate400;
  ctx.fillStyle = dotCol;
  ctx.beginPath();
  ctx.arc(x + 20, midY, 4.5, 0, Math.PI * 2);
  ctx.fill();

  const st = getMessages(locale).home.shareText;
  const label = isSplit
    ? st.terminalSplitLabel
    : isMatched
      ? st.terminalMatchedLabel
      : tc.sameNetBadge;

  drawText(ctx, label, x + 34, midY + 0.5, {
    font: font(fontSize, 500),
    color: isSplit ? C.leak : C.slate200,
  });

  const place = formatCompareLocation(term, locale);
  const op = formatCompareOperator(term, locale);
  const metaParts = [maskIP(term.ip), place, term.asn || op].filter(Boolean);
  const rightText = metaParts.join(' · ');
  ctx.font = font(fontSize - 1.5, 400, MONO);
  drawText(ctx, truncate(ctx, rightText, w * 0.56), x + w - 18, midY + 0.5, {
    font: font(fontSize - 1.5, 400, MONO),
    color: C.slate400,
    align: 'right',
  });
}

function drawImprovementWhisper(
  ctx: CanvasRenderingContext2D,
  diff: ScanDiff,
  x: number,
  y: number,
  w: number,
  h: number,
  locale: Locale,
  fontSize: number,
) {
  const m = getMessages(locale);
  const hist = m.home.history;
  const shortMap = m.home.diagnosis.findingShort as Record<string, string>;

  ctx.fillStyle = 'rgba(74, 222, 128, 0.07)';
  ctx.strokeStyle = 'rgba(74, 222, 128, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();
  ctx.stroke();

  const midY = y + h / 2;
  ctx.fillStyle = C.sig;
  ctx.beginPath();
  ctx.arc(x + 20, midY, 4.5, 0, Math.PI * 2);
  ctx.fill();

  const leftFont = font(fontSize, 500, SANS);
  ctx.font = leftFont;
  const leftLabel = hist.comparedPrev;
  const leftW = ctx.measureText(leftLabel).width;
  drawText(ctx, leftLabel, x + 34, midY + 0.5, {
    font: leftFont,
    color: C.slate200,
  });

  const resolved = [...diff.resolvedFindings].sort((a, b) => {
    const al = a.endsWith('-leak') ? 0 : 1;
    const bl = b.endsWith('-leak') ? 0 : 1;
    return al - bl;
  });
  const gradeFlow =
    diff.gradeChanged && diff.prevGrade !== '?' && diff.currentGrade !== '?'
      ? `${diff.prevGrade} → ${diff.currentGrade}`
      : '';
  let detail = '';
  if (resolved.length === 1) {
    detail = hist.posterResolved(shortMap[resolved[0]] ?? resolved[0]);
  } else if (resolved.length > 1) {
    detail = hist.posterResolvedMore(shortMap[resolved[0]] ?? resolved[0], resolved.length);
  } else if (diff.gradeImproved) {
    detail = hist.posterImprovedExit;
  }
  const rightText = [gradeFlow, detail].filter(Boolean).join(' · ');
  const rightFont = font(fontSize - 0.5, 500, SANS);
  ctx.font = rightFont;
  const maxRightW = Math.max(80, w - 34 - leftW - 24 - 18);
  drawText(ctx, truncate(ctx, rightText, maxRightW), x + w - 18, midY + 0.5, {
    font: rightFont,
    color: '#86efac',
    align: 'right',
  });
}

function originBadgeForPoster(
  report: ReportModel,
  locale: Locale,
): { label: string; color: string } | null {
  const status = report.identity.ipOrigin?.status;
  if (!status || status === 'unknown') return null;
  const oc = getMessages(locale).home.identity.ipOrigin;
  if (status === 'broadcast' || status === 'cloud_region') {
    return { label: oc.broadcast, color: '#7dd3fc' };
  }
  if (status === 'native') {
    return { label: oc.native, color: C.slate300 };
  }
  if (status === 'anycast') {
    return { label: oc.anycast, color: C.slate300 };
  }
  return null;
}

function drawCompactIdentityBlock(
  ctx: CanvasRenderingContext2D,
  report: ReportModel,
  locale: Locale,
  x: number,
  y: number,
  w: number,
  grade: RadarGrade,
) {
  const id = report.identity;
  const hex = GRADE_HEX[grade];
  const rgb = GRADE_RGB[grade];

  // Line 1: Country badge + Location · ISP/Org
  let cursorX = x;
  if (id.countryCode) {
    const pillW = drawBorderlessPill(
      ctx,
      cursorX,
      y,
      id.countryCode.toUpperCase(),
      hex,
      `rgba(${rgb}, 0.18)`,
      13.5,
      MONO,
    );
    cursorX += pillW + 12;
  }

  const line1Parts = [
    id.geo && id.geo !== '—' ? id.geo : '',
    id.org && id.org !== '—' ? id.org : '',
  ].filter(Boolean);
  const line1Text = line1Parts.join(' · ') || '—';
  const line1Font = font(18.5, 500, SANS);
  ctx.font = line1Font;
  drawText(ctx, truncate(ctx, line1Text, Math.max(80, x + w - cursorX)), cursorX, y + 0.5, {
    font: line1Font,
    color: C.slate200,
  });

  // Line 2: Exit Usage Type · IP Origin · ASN · Masked IP
  const usageLabel = id.status === 'ready' && id.usageLabel ? id.usageLabel : '';
  const originBadge = id.status === 'ready' ? originBadgeForPoster(report, locale) : null;
  const tailParts = [
    id.asn && id.asn !== '—' ? id.asn : '',
    id.masked && id.masked !== '—' ? id.masked : '',
  ].filter(Boolean);
  const line2Y = y + 36;
  const usageColor =
    (id.ipType === 'hosting' || id.ipType === 'datacenter' || id.ipType === 'relay') && report.scenario === 'strict'
      ? RADAR_COLORS.amber
      : C.slate200;
  let line2X = x;
  const drawSep = () => {
    const sepFont = font(15.5, 400, SANS);
    ctx.font = sepFont;
    drawText(ctx, ' · ', line2X, line2Y, { font: sepFont, color: C.slate500 });
    line2X += ctx.measureText(' · ').width;
  };
  if (usageLabel) {
    const usageFont = font(15.5, 500, SANS);
    ctx.font = usageFont;
    drawText(ctx, usageLabel, line2X, line2Y, {
      font: usageFont,
      color: usageColor,
    });
    line2X += ctx.measureText(usageLabel).width;
    if (originBadge || tailParts.length > 0) drawSep();
  }
  if (originBadge) {
    const originFont = font(15.5, 500, SANS);
    ctx.font = originFont;
    drawText(ctx, originBadge.label, line2X, line2Y, {
      font: originFont,
      color: originBadge.color,
    });
    line2X += ctx.measureText(originBadge.label).width;
    if (tailParts.length > 0) drawSep();
  }
  const tailText = tailParts.join(' · ') || (!usageLabel && !originBadge ? '—' : '');
  if (tailText) {
    const line2Font = font(15.5, 400, MONO);
    ctx.font = line2Font;
    drawText(ctx, truncate(ctx, tailText, Math.max(80, x + w - line2X)), line2X, line2Y, {
      font: line2Font,
      color: C.slate400,
    });
  }
}

function drawIdentityRow(
  ctx: CanvasRenderingContext2D,
  report: ReportModel,
  locale: Locale,
  x: number,
  y: number,
  w: number,
  grade: RadarGrade,
  textSize: number,
  includeAsn: boolean,
) {
  const id = report.identity;
  const hex = GRADE_HEX[grade];
  const rgb = GRADE_RGB[grade];

  const ipText = id.masked || '—';
  const ipFont = font(textSize - 2, 400, MONO);
  ctx.font = ipFont;
  const ipW = ctx.measureText(ipText).width;
  drawText(ctx, ipText, x + w, y + 0.5, {
    font: ipFont,
    color: C.slate400,
    align: 'right',
  });

  let cursorX = x;
  if (id.countryCode) {
    const pillW = drawBorderlessPill(
      ctx,
      cursorX,
      y,
      id.countryCode.toUpperCase(),
      hex,
      `rgba(${rgb}, 0.18)`,
      textSize - 4,
      MONO,
    );
    cursorX += pillW + 14;
  }

  const orgVal = id.org && id.org !== '—' ? id.org : '';
  const asnVal = includeAsn && id.asn && id.asn !== '—' && id.asn !== orgVal ? id.asn : '';
  const usageVal = id.status === 'ready' && id.usageLabel ? id.usageLabel : '';
  const originBadge = id.status === 'ready' ? originBadgeForPoster(report, locale) : null;
  const fullGeo = id.geo && id.geo !== '—' ? id.geo : '';
  const buildLeft = (geo: string) =>
    [geo, usageVal, originBadge?.label ?? '', orgVal, asnVal].filter(Boolean).join(' · ') || '—';

  const maxLeftW = Math.max(80, x + w - ipW - 24 - cursorX);
  let leftText = buildLeft(fullGeo);
  let chosenSize = textSize;
  ctx.font = font(chosenSize, 500, SANS);
  if (ctx.measureText(leftText).width > maxLeftW && id.countryCode && fullGeo.includes(' · ')) {
    // Country code pill is already rendered on the left; drop redundant country name when overflowing
    leftText = buildLeft(fullGeo.split(' · ')[0].trim());
  }
  if (ctx.measureText(leftText).width > maxLeftW && chosenSize >= 21) {
    chosenSize = textSize - 2;
    ctx.font = font(chosenSize, 500, SANS);
  }
  const leftFont = font(chosenSize, 500, SANS);
  drawText(ctx, truncate(ctx, leftText, maxLeftW), cursorX, y + 0.5, {
    font: leftFont,
    color: C.slate200,
  });
}

async function renderPortraitPoster(
  report: ReportModel,
  locale: Locale,
  compare: CompareSession | null,
  diff: ScanDiff | null,
): Promise<Blob> {
  const W = 1080;
  const H = 1350;
  const PX = 76;
  const innerW = W - PX * 2;

  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SCALE, SCALE);

  const m = getMessages(locale);
  const gr = report.radarSummary.grade;
  const gradeHexColor = GRADE_HEX[gr.grade];

  drawGradeBackdrop(ctx, W, H, gr.grade, 220, 210);

  // 1. Header
  const localeCfg = getLocaleConfig(locale);
  const topY = 72;
  drawCrosshairMark(ctx, PX + 13, topY, 13, C.radar);
  drawText(ctx, 'Detect', PX + 36, topY + 0.5, { font: font(27, 700, MONO), color: C.white });
  const dw = ctx.measureText('Detect').width;
  drawText(ctx, 'Radar', PX + 36 + dw, topY + 0.5, { font: font(27, 700, MONO), color: C.radar });
  if (localeCfg.brandTagline) {
    const rw = ctx.measureText('Radar').width;
    drawText(ctx, ` · ${localeCfg.brandTagline}`, PX + 36 + dw + rw + 4, topY + 1, {
      font: font(21, 500, SANS),
      color: C.slate300,
    });
  }

  const modeLabel = m.home.scenarios[report.scenario].label;
  const stamp = [modeLabel, formatDateOnly(report.meta.processedAt)].filter(Boolean).join(' · ');
  drawText(ctx, stamp, W - PX, topY + 0.5, {
    font: font(18, 400, MONO),
    color: C.slate400,
    align: 'right',
  });

  // 2. Hero Grade Header (matches RadarCard lockup: Giant Grade + Title + Anomaly Count)
  const gradeW = drawFramelessGrade(ctx, gr.grade, PX, 216, 132, 'left');
  const titleX = PX + Math.ceil(gradeW) + 32;
  const titleMaxW = W - PX - titleX;

  ctx.font = font(54, 700, SANS);
  drawText(ctx, truncate(ctx, gr.title, titleMaxW), titleX, 192, {
    font: font(54, 700, SANS),
    color: C.white,
  });
  drawHighlightedSubtitle(ctx, report, locale, titleX, 248, 25, titleMaxW);

  // 3. Large 4-Quadrant Anomaly Scanner Radar (instantly readable even at 132px thumb!)
  const whisperCount = (diff ? 1 : 0) + (compare ? 1 : 0);
  const radarW = whisperCount === 2 ? 636 : whisperCount === 1 ? 700 : 776;
  const radarX = Math.round((W - radarW) / 2);
  const radarY = whisperCount === 2 ? 304 : whisperCount === 1 ? 312 : 332;
  drawRadarScanner(ctx, report, locale, radarX, radarY, radarW);

  // Optional improvement / terminal comparison whisper strip(s)
  if (whisperCount === 2) {
    drawImprovementWhisper(ctx, diff!, PX, 916, innerW, 56, locale, 19);
    drawTerminalWhisper(ctx, compare!, PX, 984, innerW, 56, locale, 19);
  } else if (diff) {
    drawImprovementWhisper(ctx, diff, PX, 974, innerW, 56, locale, 19);
  } else if (compare) {
    drawTerminalWhisper(ctx, compare, PX, 974, innerW, 56, locale, 19);
  }

  // 4. Hairline + Masked Identity Strip
  const divY = 1090;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(PX, divY);
  ctx.lineTo(W - PX, divY);
  ctx.stroke();

  drawIdentityRow(ctx, report, locale, PX, 1156, innerW, gr.grade, 23, true);

  // 5. Viral Footer CTA
  const footY = 1254;
  drawText(ctx, resolvePosterFooterCta(gr.grade, locale), PX, footY, {
    font: font(22, 400, SANS),
    color: C.slate400,
  });
  if (localeCfg.searchFallback) {
    const suffix = ` · ${localeCfg.searchFallback}`;
    ctx.font = font(20, 400, SANS);
    const suffixW = ctx.measureText(suffix).width;
    drawText(ctx, suffix, W - PX, footY + 0.5, {
      font: font(20, 400, SANS),
      color: C.slate300,
      align: 'right',
    });
    drawText(ctx, localeCfg.siteDisplay, W - PX - suffixW, footY, {
      font: font(22, 600, MONO),
      color: gradeHexColor,
      align: 'right',
    });
  } else {
    drawText(ctx, localeCfg.siteDisplay, W - PX, footY, {
      font: font(22, 600, MONO),
      color: gradeHexColor,
      align: 'right',
    });
  }

  return toPngBlob(canvas, locale);
}

async function renderLandscapePoster(
  report: ReportModel,
  locale: Locale,
  compare: CompareSession | null,
  diff: ScanDiff | null,
): Promise<Blob> {
  const W = 1200;
  const H = 675;
  const PX = 56;
  const leftW = 484;
  const panelX = 584;
  const panelY = 42;
  const panelW = W - PX - panelX; // 560
  const panelH = H - panelY * 2; // 591

  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SCALE, SCALE);

  const m = getMessages(locale);
  const gr = report.radarSummary.grade;
  const gradeHexColor = GRADE_HEX[gr.grade];

  drawGradeBackdrop(ctx, W, H, gr.grade, 240, 230);

  // ── Right Half (55%): Recessed Full-Height Radar Viewport ──
  ctx.fillStyle = 'rgba(11, 18, 32, 0.54)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(panelX, panelY, panelW, panelH, 20);
  ctx.fill();
  ctx.stroke();

  const headerY = panelY + 32; // 74
  const modeLabel = m.home.scenarios[report.scenario].label;
  const stamp = [modeLabel, formatDateOnly(report.meta.processedAt)].filter(Boolean).join(' · ');
  drawText(ctx, stamp, panelX + panelW - 28, headerY + 0.5, {
    font: font(14, 400, MONO),
    color: C.slate400,
    align: 'right',
  });

  const radarW = 504;
  const radarH = Math.round((radarW * RADAR_GEO.H) / RADAR_GEO.W); // 451
  const radarX = Math.round(panelX + (panelW - radarW) / 2);
  const radarY = Math.round(headerY + 22 + (panelY + panelH - 18 - (headerY + 22) - radarH) / 2);
  drawRadarScanner(ctx, report, locale, radarX, radarY, radarW);

  // ── Left Half (45%): Editorial Verdict Column ──
  // 1. Brand Header (aligned to right panel's stamp baseline)
  const localeCfg = getLocaleConfig(locale);
  drawCrosshairMark(ctx, PX + 11, headerY, 11, C.radar);
  drawText(ctx, 'Detect', PX + 31, headerY + 0.5, { font: font(23, 700, MONO), color: C.white });
  const dw = ctx.measureText('Detect').width;
  drawText(ctx, 'Radar', PX + 31 + dw, headerY + 0.5, { font: font(23, 700, MONO), color: C.radar });
  if (localeCfg.brandTagline) {
    const rw = ctx.measureText('Radar').width;
    drawText(ctx, ` · ${localeCfg.brandTagline}`, PX + 31 + dw + rw + 3, headerY + 1, {
      font: font(17.5, 500, SANS),
      color: C.slate300,
    });
  }

  // 2. Hero Grade Lockup
  const whisperCount = (diff ? 1 : 0) + (compare ? 1 : 0);
  const isDouble = gr.grade.length > 1;
  const gradeSize =
    whisperCount === 2
      ? isDouble ? 112 : 128
      : whisperCount === 1
        ? isDouble ? 128 : 148
        : isDouble ? 146 : 168;
  const gradeCy = whisperCount === 2 ? 172 : whisperCount === 1 ? 190 : 210;
  drawFramelessGrade(ctx, gr.grade, PX, gradeCy, gradeSize, 'left');

  const titleSize = whisperCount === 2 ? 38 : whisperCount === 1 ? 42 : 46;
  const titleY = whisperCount === 2 ? 258 : whisperCount === 1 ? 294 : 326;
  ctx.font = font(titleSize, 700, SANS);
  drawText(ctx, truncate(ctx, gr.title, leftW), PX, titleY, {
    font: font(titleSize, 700, SANS),
    color: C.white,
  });
  drawHighlightedSubtitle(
    ctx,
    report,
    locale,
    PX,
    whisperCount === 2 ? 300 : whisperCount === 1 ? 340 : 376,
    whisperCount === 2 ? 18 : whisperCount === 1 ? 19.5 : 21,
    leftW,
  );

  // Optional improvement / terminal comparison whisper strip(s) (scoped to left column)
  if (whisperCount === 2) {
    drawImprovementWhisper(ctx, diff!, PX, 330, leftW, 40, locale, 14);
    drawTerminalWhisper(ctx, compare!, PX, 382, leftW, 40, locale, 14);
  } else if (diff) {
    drawImprovementWhisper(ctx, diff, PX, 376, leftW, 42, locale, 14);
  } else if (compare) {
    drawTerminalWhisper(ctx, compare, PX, 376, leftW, 42, locale, 14);
  }

  // 3. Left-Column Hairline + 2-Line Exit Identity Block
  const divY = 446;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(PX, divY);
  ctx.lineTo(PX + leftW, divY);
  ctx.stroke();

  drawCompactIdentityBlock(ctx, report, locale, PX, 488, leftW, gr.grade);

  const footY = localeCfg.searchFallback ? 588 : 604;
  const ctaFontSize = localeCfg.isWideLabels ? 14.5 : 15.5;
  const domainFontSize = localeCfg.isWideLabels ? 14.5 : 15.5;
  const domainText = localeCfg.siteDisplay;
  ctx.font = font(domainFontSize, 600, MONO);
  const domainW = ctx.measureText(domainText).width;
  drawText(ctx, domainText, PX + leftW, footY, {
    font: font(domainFontSize, 600, MONO),
    color: gradeHexColor,
    align: 'right',
  });
  ctx.font = font(ctaFontSize, 400, SANS);
  drawText(ctx, truncate(ctx, resolvePosterFooterCta(gr.grade, locale), leftW - domainW - 16), PX, footY, {
    font: font(ctaFontSize, 400, SANS),
    color: C.slate400,
  });
  if (localeCfg.searchFallback) {
    drawText(ctx, localeCfg.searchFallback, PX + leftW, footY + 26, {
      font: font(13.5, 400, SANS),
      color: C.slate400,
      align: 'right',
    });
  }

  return toPngBlob(canvas, locale);
}

export async function renderShareCard(
  report: ReportModel,
  opts: ShareCardOptions,
): Promise<Blob> {
  if (document.fonts?.ready) await document.fonts.ready;
  const locale: Locale = opts.locale ?? 'zh-CN';
  const compare =
    opts.terminalCompare?.status === 'completed' &&
    opts.terminalCompare.terminal &&
    opts.terminalCompare.comparison
      ? opts.terminalCompare
      : null;

  const diff = isPositiveScanImprovement(opts.scanDiff) ? opts.scanDiff : null;

  if (opts.layout === 'portrait') {
    return renderPortraitPoster(report, locale, compare, diff);
  }
  return renderLandscapePoster(report, locale, compare, diff);
}
