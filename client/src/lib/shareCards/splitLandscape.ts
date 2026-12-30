import { getMessages, type Locale } from '../../i18n';
import { countryFlag } from '../countryFlag';
import { maskIP } from '../ipDisplay';
import type { SplitLeaf } from '../splitRoute';
import {
  C,
  MONO,
  SCALE,
  drawBorderlessPill,
  drawDeepSpaceGrid,
  drawRoundedOrthoWire,
  drawText,
  font,
  panel,
  toPngBlob,
  truncate,
} from './canvas';
import {
  buildSplitCardContext,
  drawAIProbeMatrix,
  drawSplitBrandAndHeader,
  drawSplitFooter,
  drawSplitOriginNode,
  drawTerminalHeaderRow,
  isSplitDomesticOnly,
  prioritizedSiteLeaves,
  resolveExitBadge,
  type SplitShareCardInput,
} from './splitShared';

interface LandscapeTier {
  branchHeadH: number;
  headTitleSize: number;
  headMetaSize: number;
  tagSize: number;
  chipH: number;
  chipFont: number;
  chipGapX: number;
  chipRowGap: number;
  pillsPadTop: number;
  pillsPadBot: number;
  branchGap: number;
  maxChipRows: number;
  dividerH: number;
  aiRowH: number;
}

const LANDSCAPE_TIERS: readonly LandscapeTier[] = [
  { branchHeadH: 48, headTitleSize: 16, headMetaSize: 14, tagSize: 12.5, chipH: 28, chipFont: 13.5, chipGapX: 7, chipRowGap: 8, pillsPadTop: 10, pillsPadBot: 6, branchGap: 20, maxChipRows: 3, dividerH: 30, aiRowH: 38 },
  { branchHeadH: 42, headTitleSize: 14.5, headMetaSize: 13, tagSize: 12, chipH: 24, chipFont: 12.5, chipGapX: 6, chipRowGap: 6, pillsPadTop: 8, pillsPadBot: 4, branchGap: 14, maxChipRows: 2, dividerH: 28, aiRowH: 35 },
  { branchHeadH: 36, headTitleSize: 13.5, headMetaSize: 12, tagSize: 11.5, chipH: 22, chipFont: 12, chipGapX: 6, chipRowGap: 5, pillsPadTop: 6, pillsPadBot: 3, branchGap: 10, maxChipRows: 1, dividerH: 24, aiRowH: 32 },
];

interface LandscapePillPlacement {
  label: string;
  x: number;
  y: number;
  w: number;
  isBypass: boolean;
  highlightWarn: boolean;
}

function layoutLandscapePills(
  ctx: CanvasRenderingContext2D,
  leaves: SplitLeaf[],
  isSecondarySplit: boolean,
  startX: number,
  maxW: number,
  tier: LandscapeTier,
): { rows: number; placed: LandscapePillPlacement[]; remaining: number; lastRowEndX: number; lastRowIdx: number } {
  if (leaves.length === 0 || tier.maxChipRows <= 0) {
    return { rows: 0, placed: [], remaining: leaves.length, lastRowEndX: startX, lastRowIdx: 0 };
  }
  const padX = Math.round(tier.chipFont * 0.72);
  const placed: LandscapePillPlacement[] = [];
  let row = 0;
  let cx = startX;
  let shown = 0;
  for (let i = 0; i < leaves.length; i++) {
    const leaf = leaves[i];
    const isBypass = Boolean(leaf.h3Bypass);
    const highlightWarn = !isBypass && isSecondarySplit && leaf.category === 'ai';
    const label = isBypass ? `${leaf.label} · HTTP/3` : leaf.label;
    ctx.font = font(tier.chipFont, isBypass || highlightWarn ? 500 : 400);
    const w = Math.ceil(ctx.measureText(label).width + padX * 2);
    const limitX = row === tier.maxChipRows - 1 && i < leaves.length - 1 ? startX + maxW - 46 : startX + maxW;
    if (cx > startX && cx + w > limitX) {
      if (row + 1 >= tier.maxChipRows) break;
      row += 1;
      cx = startX;
    }
    placed.push({ label, x: cx, y: row * (tier.chipH + tier.chipRowGap), w, isBypass, highlightWarn });
    cx += w + tier.chipGapX;
    shown += 1;
  }
  return { rows: shown > 0 ? row + 1 : 0, placed, remaining: leaves.length - shown, lastRowEndX: cx, lastRowIdx: row };
}

export async function renderSplitLandscapeCard(data: SplitShareCardInput, locale: Locale): Promise<Blob> {
  const sp = getMessages(locale).split;
  const sc = buildSplitCardContext(data, locale);
  const maxBrowserGroups = sc.hasTerminalSection
    ? sc.hasAIProbes && (sc.hasFailedNote || data.hasDrift || sc.sortedGroups.length > 4) ? 3 : 4
    : sc.hasFailedNote || data.hasDrift ? 4 : 5;
  const visibleGroups = sc.sortedGroups.slice(0, maxBrowserGroups);
  const extraBrowserCount = Math.max(0, sc.sortedGroups.length - visibleGroups.length);

  const SW = 1200;
  const SH = 675;
  const SPAD_X = 52;
  const headerY = 44;
  const headlineY = 90;
  const sublineY = 122;
  const middleTop = data.subline ? sublineY + 26 : headlineY + 30;
  const middleH = SH - 26 - 34 - 12 - middleTop;

  const originX = SPAD_X;
  const originW = 126;
  const originH = 42;
  const trunkX = originX + originW + 34;
  const branchX = trunkX + 38;
  const branchW = SW - SPAD_X - branchX;

  const canvas = document.createElement('canvas');
  canvas.width = SW * SCALE;
  canvas.height = SH * SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SCALE, SCALE);

  const extraMetaH = (extraBrowserCount > 0 ? 22 : 0) + (sc.hasFailedNote ? 22 : 0);
  const aiMatrixRows = sc.hasAIProbes ? Math.ceil(sc.orderedProbes.length / 3) : 0;

  const measureLandscape = (tier: LandscapeTier) => {
    const pillLayouts = visibleGroups.map((g) => {
      const domesticOnly = isSplitDomesticOnly(g);
      const isSecondarySplit = !domesticOnly && sc.nonDomesticBrowserCount > 1 && g.key !== sc.primaryNonDomKey;
      return layoutLandscapePills(ctx, prioritizedSiteLeaves(g), isSecondarySplit, branchX + 2, branchW - 4, tier);
    });
    const branchHeights = pillLayouts.map((pl) =>
      pl.rows === 0 ? tier.branchHeadH : tier.branchHeadH + tier.pillsPadTop + pl.rows * tier.chipH + Math.max(0, pl.rows - 1) * tier.chipRowGap + tier.pillsPadBot,
    );
    const browserBandH = Math.max(56, branchHeights.reduce((acc, h) => acc + h, 0) + Math.max(0, visibleGroups.length - 1) * tier.branchGap);
    const dividerH = sc.hasTerminalSection ? tier.dividerH : 0;
    const aiMatrixH = sc.hasAIProbes ? aiMatrixRows * tier.aiRowH + 12 : 0;
    const termBandH = sc.hasTerminalSection ? tier.branchHeadH + (sc.hasAIProbes ? 8 + aiMatrixH : 0) : 0;
    return { tier, pillLayouts, branchHeights, browserBandH, dividerH, aiMatrixH, termBandH, total: browserBandH + extraMetaH + dividerH + termBandH };
  };

  let layout = measureLandscape(LANDSCAPE_TIERS[LANDSCAPE_TIERS.length - 1]);
  for (const candidate of LANDSCAPE_TIERS) {
    const mCand = measureLandscape(candidate);
    if (mCand.total <= middleH) { layout = mCand; break; }
  }

  const { tier, pillLayouts, branchHeights, browserBandH, dividerH, aiMatrixH, termBandH, total: topologyTotalH } = layout;
  const browserStartY = middleTop + Math.min(52, Math.round(Math.max(0, middleH - topologyTotalH) * 0.42));

  drawDeepSpaceGrid(ctx, SW, SH);
  const glow = ctx.createRadialGradient(SW * 0.86, SH * 0.12, 0, SW * 0.86, SH * 0.12, 620);
  glow.addColorStop(0, `rgba(${sc.badge.glowRgb}, 0.11)`);
  glow.addColorStop(1, `rgba(${sc.badge.glowRgb}, 0)`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, SW, SH);

  drawSplitBrandAndHeader(ctx, SPAD_X, headerY, SW - SPAD_X * 2, locale, sc.badge, { mark: 9.5, brand: 20, sub: 15, badge: 13 });
  ctx.font = font(30, 700);
  drawText(ctx, truncate(ctx, data.headline, SW - SPAD_X * 2), SPAD_X, headlineY, { font: font(30, 700), color: C.white });
  if (data.subline) {
    ctx.font = font(15, 400);
    drawText(ctx, truncate(ctx, data.subline, SW - SPAD_X * 2), SPAD_X, sublineY, { font: font(15, 400), color: data.hasDrift ? C.warn : C.slate400 });
  }

  const browserOriginMidY = browserStartY + browserBandH / 2;
  drawSplitOriginNode(ctx, originX, browserOriginMidY, originW, originH, sp.browser, false);

  let curY = browserStartY;
  visibleGroups.forEach((g, idx) => {
    const bh = branchHeights[idx];
    const pl = pillLayouts[idx];
    const headMidY = curY + tier.branchHeadH / 2;
    const domesticOnly = isSplitDomesticOnly(g);
    const hasGroupBypass = g.bypassLeaves.length > 0;
    const isSecondarySplit = !domesticOnly && sc.nonDomesticBrowserCount > 1 && g.key !== sc.primaryNonDomKey;
    const wireColor = hasGroupBypass ? 'rgba(248, 113, 113, 0.78)' : isSecondarySplit ? 'rgba(251, 191, 36, 0.72)' : 'rgba(148, 163, 184, 0.36)';
    drawRoundedOrthoWire(ctx, originX + originW + 5, browserOriginMidY, branchX - 7, headMidY, trunkX, wireColor, false);

    ctx.save();
    if (domesticOnly) ctx.globalAlpha = 0.8;
    panel(ctx, branchX, curY, branchW, tier.branchHeadH, 'rgba(21, 31, 48, 0.76)', 9);
    ctx.strokeStyle = hasGroupBypass ? 'rgba(248, 113, 113, 0.36)' : 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(branchX, curY, branchW, tier.branchHeadH, 9);
    ctx.stroke();

    const flag = countryFlag(g.countryCode);
    const titleStr = `${flag ? `${flag} ` : ''}${g.place}`.trim();
    const metaRight = [g.isWarp ? 'WARP' : '', maskIP(g.ip), typeof g.avgLatencyMs === 'number' ? `${g.avgLatencyMs}ms` : '', g.isIPv6 ? 'IPv6' : ''].filter(Boolean).join('  ');
    ctx.font = font(tier.headMetaSize, 400, MONO);
    const rightMetaW = ctx.measureText(metaRight).width;
    drawText(ctx, metaRight, branchX + branchW - 16, headMidY + 0.5, { font: font(tier.headMetaSize, 400, MONO), color: C.slate400, align: 'right' });

    const badge = resolveExitBadge(locale, {
      hasGroupBypass, domesticOnly, isSecondarySplit,
      nonDomesticBrowserCount: sc.nonDomesticBrowserCount,
      siteCount: prioritizedSiteLeaves(g).length,
    });
    const reservedRight = rightMetaW + 38 + (badge.label ? 104 : 0);
    ctx.font = font(tier.headTitleSize, 600);
    const cleanTitle = truncate(ctx, titleStr, Math.max(130, branchW - reservedRight));
    drawText(ctx, cleanTitle, branchX + 16, headMidY + 0.5, { font: font(tier.headTitleSize, 600), color: C.slate100 });
    if (badge.label) {
      drawBorderlessPill(ctx, branchX + 16 + ctx.measureText(cleanTitle).width + 10, headMidY, badge.label, badge.color, badge.bg, tier.tagSize);
    }

    if (pl.rows > 0) {
      const pillsBaseY = curY + tier.branchHeadH + tier.pillsPadTop;
      const padX = Math.round(tier.chipFont * 0.72);
      for (const ch of pl.placed) {
        const cy = pillsBaseY + ch.y;
        ctx.fillStyle = ch.isBypass ? C.leakSoft : ch.highlightWarn ? C.warnSoft : 'rgba(148, 163, 184, 0.08)';
        ctx.beginPath();
        ctx.roundRect(ch.x, cy, ch.w, tier.chipH, 6.5);
        ctx.fill();
        if (!ch.isBypass && !ch.highlightWarn) {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.075)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        drawText(ctx, ch.label, ch.x + padX, cy + tier.chipH / 2 + 0.5, {
          font: font(tier.chipFont, ch.isBypass || ch.highlightWarn ? 500 : 400),
          color: ch.isBypass ? C.leak : ch.highlightWarn ? C.warn : C.slate200,
        });
      }
      if (pl.remaining > 0) {
        drawText(ctx, `+${pl.remaining}`, pl.lastRowEndX + 3, pillsBaseY + pl.lastRowIdx * (tier.chipH + tier.chipRowGap) + tier.chipH / 2 + 0.5, {
          font: font(Math.max(11.5, tier.chipFont - 0.5), 500, MONO),
          color: C.slate500,
        });
      }
    }
    ctx.restore();
    curY += bh + tier.branchGap;
  });

  let noteY = browserStartY + browserBandH + 14;
  if (extraBrowserCount > 0) {
    drawText(ctx, sp.share.moreExits(extraBrowserCount), branchX + 2, noteY, { font: font(12, 400, MONO), color: C.slate500 });
    noteY += 22;
  }
  if (sc.hasFailedNote) {
    const failedText = `${sp.share.unreachableLabel}: ${data.view.failed.slice(0, 5).map((l) => l.label).join(' / ')}${data.view.failed.length > 5 ? ` +${data.view.failed.length - 5}` : ''}`;
    ctx.font = font(12, 400);
    drawText(ctx, truncate(ctx, failedText, branchW), branchX + 2, noteY, { font: font(12, 400), color: C.slate500 });
  }

  if (sc.hasTerminalSection) {
    const divY = browserStartY + browserBandH + extraMetaH + dividerH / 2;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(SPAD_X, divY);
    ctx.lineTo(SW - SPAD_X, divY);
    ctx.stroke();

    const termTopY = divY + dividerH / 2;
    const termOriginMidY = termTopY + termBandH / 2;
    drawSplitOriginNode(ctx, originX, termOriginMidY, originW, originH, `>_ ${sp.terminal}`, true);

    const termBad = sc.terminalIsSplit || sc.badge.aiFailCount > 0;
    const termWireColor = termBad ? 'rgba(248, 113, 113, 0.78)' : sc.terminalSameExit || (sc.hasAIProbes && sc.badge.aiFailCount === 0) ? 'rgba(74, 222, 128, 0.60)' : 'rgba(148, 163, 184, 0.36)';
    drawRoundedOrthoWire(ctx, originX + originW + 5, termOriginMidY, branchX - 7, termTopY + tier.branchHeadH / 2, trunkX, termWireColor, termBad);
    panel(ctx, branchX, termTopY, branchW, tier.branchHeadH, 'rgba(21, 31, 48, 0.76)', 9);
    drawTerminalHeaderRow(ctx, sc, locale, { x: branchX, y: termTopY, w: branchW, h: tier.branchHeadH, padX: 16, titleSize: tier.headTitleSize, metaSize: tier.headMetaSize, routeSize: tier.headMetaSize - 0.5 });

    if (sc.hasAIProbes) {
      drawAIProbeMatrix(ctx, sc.orderedProbes, locale, {
        x: branchX, y: termTopY + tier.branchHeadH + 8, w: branchW, h: aiMatrixH, rowH: tier.aiRowH,
        padX: 18, colGap: 24, radius: 9, padTop: 6, readoutSize: 12, nameSize: 12.5, dotR: 3.2, dividerColor: 'rgba(255, 255, 255, 0.05)',
      });
    }
  }

  drawSplitFooter(ctx, SPAD_X, SH - 32, SW - SPAD_X * 2, locale, 13, 12.5, 12);
  return toPngBlob(canvas, locale);
}
