import { getMessages, type Locale } from '../../i18n';
import { formatCompareLocation, formatCompareOperator } from '../comparePresentation';
import { maskIP } from '../ipDisplay';
import { GRADE_HEX, GRADE_RGB } from '../radarProjection';
import { RADAR_COLORS } from '../radarSolver';
import type { ReportModel } from '../report';
import { pickOwn } from '../recordLookup';
import type { ScanDiff } from '../scanHistory';
import { USAGE_KIND, type CompareSession, type RadarGrade } from '../types';
import { C, MONO, SANS, drawBorderlessPill, drawText, font, truncate } from './canvas';

export function resolvePosterFooterCta(grade: RadarGrade, locale: Locale): string {
  const gr = getMessages(locale).home.grade;
  return grade === 'SS' || grade === 'S' || grade === 'A' ? gr.posterCta : gr.posterCtaDiag;
}

export function formatDateOnly(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function drawTerminalWhisper(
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
  const st = getMessages(locale).home.shareText;

  ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();

  const midY = y + h / 2;
  ctx.fillStyle = isSplit ? C.leak : isMatched ? C.sig : C.slate400;
  ctx.beginPath();
  ctx.arc(x + 20, midY, 4.5, 0, Math.PI * 2);
  ctx.fill();

  const label = isSplit ? st.terminalSplitLabel : isMatched ? st.terminalMatchedLabel : tc.sameNetBadge;
  drawText(ctx, label, x + 34, midY + 0.5, { font: font(fontSize, 500), color: isSplit ? C.leak : C.slate200 });

  const rightText = [maskIP(term.ip), formatCompareLocation(term, locale), term.asn || formatCompareOperator(term, locale)].filter(Boolean).join(' · ');
  ctx.font = font(fontSize - 1.5, 400, MONO);
  drawText(ctx, truncate(ctx, rightText, w * 0.56), x + w - 18, midY + 0.5, { font: font(fontSize - 1.5, 400, MONO), color: C.slate400, align: 'right' });
}

export function drawImprovementWhisper(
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
  const shortMap: Record<string, string> = m.home.diagnosis.findingShort;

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
  const leftW = ctx.measureText(hist.comparedPrev).width;
  drawText(ctx, hist.comparedPrev, x + 34, midY + 0.5, { font: leftFont, color: C.slate200 });

  const resolved = [...diff.resolvedFindings].sort((a, b) => (a.endsWith('-leak') ? 0 : 1) - (b.endsWith('-leak') ? 0 : 1));
  const gradeFlow = diff.gradeChanged && diff.prevGrade !== '?' && diff.currentGrade !== '?' ? `${diff.prevGrade} → ${diff.currentGrade}` : '';
  const firstLabel = resolved.length > 0 ? pickOwn(shortMap, resolved[0], resolved[0]) : '';
  const detail = resolved.length === 1
    ? hist.posterResolved(firstLabel)
    : resolved.length > 1
      ? hist.posterResolvedMore(firstLabel, resolved.length)
      : diff.gradeImproved ? hist.posterImprovedExit : '';
  const rightFont = font(fontSize - 0.5, 500, SANS);
  ctx.font = rightFont;
  drawText(ctx, truncate(ctx, [gradeFlow, detail].filter(Boolean).join(' · '), Math.max(80, w - 34 - leftW - 42)), x + w - 18, midY + 0.5, {
    font: rightFont,
    color: '#86efac',
    align: 'right',
  });
}

function originBadgeForPoster(report: ReportModel, locale: Locale): { label: string; color: string } | null {
  const ipOrigin = report.identity.ipOrigin;
  const status = ipOrigin ? ipOrigin.status : undefined;
  if (!status || status === 'unknown') return null;
  const oc = getMessages(locale).home.identity.ipOrigin;
  if (status === 'broadcast' || status === 'cloud_region') return { label: oc.broadcast, color: '#7dd3fc' };
  if (status === 'native') return { label: oc.native, color: C.slate300 };
  if (status === 'anycast') return { label: oc.anycast, color: C.slate300 };
  return null;
}

export function drawCompactIdentityBlock(
  ctx: CanvasRenderingContext2D,
  report: ReportModel,
  locale: Locale,
  x: number,
  y: number,
  w: number,
  grade: RadarGrade,
) {
  const id = report.identity;
  let cursorX = x;
  if (id.countryCode) {
    cursorX += drawBorderlessPill(ctx, cursorX, y, id.countryCode.toUpperCase(), GRADE_HEX[grade], `rgba(${GRADE_RGB[grade]}, 0.18)`, 13.5, MONO) + 12;
  }

  const line1Text = [id.geo && id.geo !== '—' ? id.geo : '', id.org && id.org !== '—' ? id.org : ''].filter(Boolean).join(' · ') || '—';
  const line1Font = font(18.5, 500, SANS);
  ctx.font = line1Font;
  drawText(ctx, truncate(ctx, line1Text, Math.max(80, x + w - cursorX)), cursorX, y + 0.5, { font: line1Font, color: C.slate200 });

  const usageLabel = id.status === 'ready' && id.usageLabel ? id.usageLabel : '';
  const originBadge = id.status === 'ready' ? originBadgeForPoster(report, locale) : null;
  const tailParts = [id.asn && id.asn !== '—' ? id.asn : '', id.masked && id.masked !== '—' ? id.masked : ''].filter(Boolean);
  const line2Y = y + 36;
  const usageColor = (id.ipType === USAGE_KIND.HOSTING || id.ipType === USAGE_KIND.RELAY) && report.scenario === 'strict' ? RADAR_COLORS.amber : C.slate200;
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
    drawText(ctx, usageLabel, line2X, line2Y, { font: usageFont, color: usageColor });
    line2X += ctx.measureText(usageLabel).width;
    if (originBadge || tailParts.length > 0) drawSep();
  }
  if (originBadge) {
    const originFont = font(15.5, 500, SANS);
    ctx.font = originFont;
    drawText(ctx, originBadge.label, line2X, line2Y, { font: originFont, color: originBadge.color });
    line2X += ctx.measureText(originBadge.label).width;
    if (tailParts.length > 0) drawSep();
  }
  const tailText = tailParts.join(' · ') || (!usageLabel && !originBadge ? '—' : '');
  if (tailText) {
    const line2Font = font(15.5, 400, MONO);
    ctx.font = line2Font;
    drawText(ctx, truncate(ctx, tailText, Math.max(80, x + w - line2X)), line2X, line2Y, { font: line2Font, color: C.slate400 });
  }
}

export function drawIdentityRow(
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
  const ipText = id.masked || '—';
  const ipFont = font(textSize - 2, 400, MONO);
  ctx.font = ipFont;
  const ipW = ctx.measureText(ipText).width;
  drawText(ctx, ipText, x + w, y + 0.5, { font: ipFont, color: C.slate400, align: 'right' });

  let cursorX = x;
  if (id.countryCode) {
    cursorX += drawBorderlessPill(ctx, cursorX, y, id.countryCode.toUpperCase(), GRADE_HEX[grade], `rgba(${GRADE_RGB[grade]}, 0.18)`, textSize - 4, MONO) + 14;
  }

  const orgVal = id.org && id.org !== '—' ? id.org : '';
  const asnVal = includeAsn && id.asn && id.asn !== '—' && id.asn !== orgVal ? id.asn : '';
  const usageVal = id.status === 'ready' && id.usageLabel ? id.usageLabel : '';
  const originBadge = id.status === 'ready' ? originBadgeForPoster(report, locale) : null;
  const originLabel = originBadge ? originBadge.label : '';
  const fullGeo = id.geo && id.geo !== '—' ? id.geo : '';
  const buildLeft = (geo: string) => [geo, usageVal, originLabel, orgVal, asnVal].filter(Boolean).join(' · ') || '—';

  const maxLeftW = Math.max(80, x + w - ipW - 24 - cursorX);
  let leftText = buildLeft(fullGeo);
  let chosenSize = textSize;
  ctx.font = font(chosenSize, 500, SANS);
  if (ctx.measureText(leftText).width > maxLeftW && id.countryCode && fullGeo.includes(' · ')) {
    leftText = buildLeft(fullGeo.split(' · ')[0].trim());
  }
  if (ctx.measureText(leftText).width > maxLeftW && chosenSize >= 21) {
    chosenSize = textSize - 2;
    ctx.font = font(chosenSize, 500, SANS);
  }
  drawText(ctx, truncate(ctx, leftText, maxLeftW), cursorX, y + 0.5, { font: font(chosenSize, 500, SANS), color: C.slate200 });
}
