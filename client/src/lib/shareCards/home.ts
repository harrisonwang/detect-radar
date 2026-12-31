import { getLocaleConfig, getMessages, type Locale } from '../../i18n';
import { RADAR_GEO } from '../radarSolver';
import type { ReportModel } from '../report';
import { isPositiveScanImprovement, type ScanDiff } from '../scanHistory';
import type { CompareSession } from '../types';
import { MONO, SANS, SCALE, drawCanvasBackdrop, drawCrosshairMark, drawText, font, getSharePalette, panel, toPngBlob, truncate } from './canvas';
import {
  drawCompactIdentityBlock,
  drawIdentityRow,
  drawImprovementWhisper,
  drawTerminalWhisper,
  formatDateOnly,
  resolvePosterFooterCta,
} from './homeIdentity';
import {
  drawFramelessGrade,
  drawHighlightedSubtitle,
  drawRadarScanner,
} from './homeRadar';

export type ShareCardLayout = 'landscape' | 'portrait';

interface ShareCardOptions {
  locale?: Locale;
  terminalCompare?: CompareSession | null;
  scanDiff?: ScanDiff | null;
  layout?: ShareCardLayout;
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

  const pal = getSharePalette();
  const m = getMessages(locale);
  const gr = report.radarSummary.grade;
  const localeCfg = getLocaleConfig(locale);

  drawCanvasBackdrop(ctx, W, H);

  const topY = 72;
  drawCrosshairMark(ctx, PX + 13, topY, 13, pal.sig);
  drawText(ctx, 'DetectRadar', PX + 36, topY + 0.5, { font: font(27, 700, MONO), color: pal.strong });
  if (localeCfg.brandTagline) {
    const bw = ctx.measureText('DetectRadar').width;
    drawText(ctx, ` · ${localeCfg.brandTagline}`, PX + 36 + bw + 4, topY + 1, { font: font(21, 500, SANS), color: pal.muted });
  }

  const stamp = [m.home.scenarios[report.scenario].label, formatDateOnly(report.meta.processedAt)].filter(Boolean).join(' · ');
  drawText(ctx, stamp, W - PX, topY + 0.5, { font: font(18, 400, MONO), color: pal.muted, align: 'right' });

  const gradeW = drawFramelessGrade(ctx, gr.grade, PX, 216, 132, 'left');
  const titleX = PX + Math.ceil(gradeW) + 32;
  const titleMaxW = W - PX - titleX;
  ctx.font = font(54, 700, SANS);
  drawText(ctx, truncate(ctx, gr.title, titleMaxW), titleX, 192, { font: font(54, 700, SANS), color: pal.strong });
  drawHighlightedSubtitle(ctx, report, locale, titleX, 248, 25, titleMaxW);

  const whisperCount = (diff ? 1 : 0) + (compare ? 1 : 0);
  const radarW = whisperCount === 2 ? 636 : whisperCount === 1 ? 700 : 776;
  drawRadarScanner(ctx, report, locale, Math.round((W - radarW) / 2), whisperCount === 2 ? 304 : whisperCount === 1 ? 312 : 332, radarW);

  if (diff && compare) {
    drawImprovementWhisper(ctx, diff, PX, 916, innerW, 56, locale, 19);
    drawTerminalWhisper(ctx, compare, PX, 984, innerW, 56, locale, 19);
  } else if (diff) {
    drawImprovementWhisper(ctx, diff, PX, 974, innerW, 56, locale, 19);
  } else if (compare) {
    drawTerminalWhisper(ctx, compare, PX, 974, innerW, 56, locale, 19);
  }

  ctx.strokeStyle = pal.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(PX, 1090);
  ctx.lineTo(W - PX, 1090);
  ctx.stroke();

  drawIdentityRow(ctx, report, locale, PX, 1156, innerW, gr.grade, 23, true);

  const footY = 1254;
  drawText(ctx, resolvePosterFooterCta(gr.grade, locale), PX, footY, { font: font(22, 400, SANS), color: pal.muted });
  if (localeCfg.searchFallback) {
    const suffix = ` · ${localeCfg.searchFallback}`;
    ctx.font = font(20, 400, SANS);
    const suffixW = ctx.measureText(suffix).width;
    drawText(ctx, suffix, W - PX, footY + 0.5, { font: font(20, 400, SANS), color: pal.secondary, align: 'right' });
    drawText(ctx, localeCfg.siteDisplay, W - PX - suffixW, footY, { font: font(22, 600, MONO), color: pal.strong, align: 'right' });
  } else {
    drawText(ctx, localeCfg.siteDisplay, W - PX, footY, { font: font(22, 600, MONO), color: pal.strong, align: 'right' });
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
  const panelW = W - PX - panelX;
  const panelH = H - panelY * 2;
  const canvas = document.createElement('canvas');
  canvas.width = W * SCALE;
  canvas.height = H * SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SCALE, SCALE);

  const pal = getSharePalette();
  const m = getMessages(locale);
  const gr = report.radarSummary.grade;
  const localeCfg = getLocaleConfig(locale);

  drawCanvasBackdrop(ctx, W, H);
  panel(ctx, panelX, panelY, panelW, panelH, pal.panel, 20, pal.line);

  const headerY = panelY + 32;
  const stamp = [m.home.scenarios[report.scenario].label, formatDateOnly(report.meta.processedAt)].filter(Boolean).join(' · ');
  drawText(ctx, stamp, panelX + panelW - 28, headerY + 0.5, { font: font(14, 400, MONO), color: pal.muted, align: 'right' });

  const radarW = 504;
  const radarH = Math.round((radarW * RADAR_GEO.H) / RADAR_GEO.W);
  drawRadarScanner(ctx, report, locale, Math.round(panelX + (panelW - radarW) / 2), Math.round(headerY + 22 + (panelY + panelH - 18 - (headerY + 22) - radarH) / 2), radarW);

  drawCrosshairMark(ctx, PX + 11, headerY, 11, pal.sig);
  drawText(ctx, 'DetectRadar', PX + 31, headerY + 0.5, { font: font(23, 700, MONO), color: pal.strong });
  if (localeCfg.brandTagline) {
    const bw = ctx.measureText('DetectRadar').width;
    drawText(ctx, ` · ${localeCfg.brandTagline}`, PX + 31 + bw + 3, headerY + 1, { font: font(17.5, 500, SANS), color: pal.muted });
  }

  const whisperCount = (diff ? 1 : 0) + (compare ? 1 : 0);
  const isDouble = gr.grade.length > 1;
  const gradeSize = whisperCount === 2 ? (isDouble ? 112 : 128) : whisperCount === 1 ? (isDouble ? 128 : 148) : (isDouble ? 146 : 168);
  drawFramelessGrade(ctx, gr.grade, PX, whisperCount === 2 ? 172 : whisperCount === 1 ? 190 : 210, gradeSize, 'left');

  const titleSize = whisperCount === 2 ? 38 : whisperCount === 1 ? 42 : 46;
  ctx.font = font(titleSize, 700, SANS);
  drawText(ctx, truncate(ctx, gr.title, leftW), PX, whisperCount === 2 ? 258 : whisperCount === 1 ? 294 : 326, { font: font(titleSize, 700, SANS), color: pal.strong });
  drawHighlightedSubtitle(ctx, report, locale, PX, whisperCount === 2 ? 300 : whisperCount === 1 ? 340 : 376, whisperCount === 2 ? 18 : whisperCount === 1 ? 19.5 : 21, leftW);

  if (diff && compare) {
    drawImprovementWhisper(ctx, diff, PX, 330, leftW, 40, locale, 14);
    drawTerminalWhisper(ctx, compare, PX, 382, leftW, 40, locale, 14);
  } else if (diff) {
    drawImprovementWhisper(ctx, diff, PX, 376, leftW, 42, locale, 14);
  } else if (compare) {
    drawTerminalWhisper(ctx, compare, PX, 376, leftW, 42, locale, 14);
  }

  ctx.strokeStyle = pal.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(PX, 446);
  ctx.lineTo(PX + leftW, 446);
  ctx.stroke();

  drawCompactIdentityBlock(ctx, report, locale, PX, 488, leftW, gr.grade);

  const footY = localeCfg.searchFallback ? 588 : 604;
  const textSize = localeCfg.isWideLabels ? 14.5 : 15.5;
  ctx.font = font(textSize, 600, MONO);
  const domainW = ctx.measureText(localeCfg.siteDisplay).width;
  drawText(ctx, localeCfg.siteDisplay, PX + leftW, footY, { font: font(textSize, 600, MONO), color: pal.strong, align: 'right' });
  ctx.font = font(textSize, 400, SANS);
  drawText(ctx, truncate(ctx, resolvePosterFooterCta(gr.grade, locale), leftW - domainW - 16), PX, footY, { font: font(textSize, 400, SANS), color: pal.muted });
  if (localeCfg.searchFallback) {
    drawText(ctx, localeCfg.searchFallback, PX + leftW, footY + 26, { font: font(13.5, 400, SANS), color: pal.muted, align: 'right' });
  }
  return toPngBlob(canvas, locale);
}

export async function renderShareCard(report: ReportModel, opts: ShareCardOptions): Promise<Blob> {
  if (document.fonts && document.fonts.ready) await document.fonts.ready;
  const locale: Locale = opts.locale || 'zh-CN';
  const tc = opts.terminalCompare;
  const compare = tc && tc.status === 'completed' && tc.terminal && tc.comparison ? tc : null;
  const diff = isPositiveScanImprovement(opts.scanDiff) ? opts.scanDiff : null;
  if (opts.layout === 'portrait') return renderPortraitPoster(report, locale, compare, diff);
  return renderLandscapePoster(report, locale, compare, diff);
}
