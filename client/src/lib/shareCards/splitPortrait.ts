import { getLocaleConfig, getMessages, type Locale } from '../../i18n';
import { countryFlag } from '../countryFlag';
import { maskIP } from '../ipDisplay';
import type { SplitCategory, SplitGroup, SplitLeaf } from '../splitRoute';
import {
  C,
  MONO,
  SANS,
  SCALE,
  drawBorderlessPill,
  drawDeepSpaceGrid,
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
  drawTerminalHeaderRow,
  externalSiteLeaves,
  isSplitDomesticOnly,
  resolveExitBadge,
  type SplitShareCardInput,
} from './splitShared';

const PORTRAIT_CATEGORY_ORDER: readonly SplitCategory[] = [
  'ai', 'social', 'community', 'dev', 'payment', 'crypto', 'prediction', 'domestic',
];

interface PortraitTier {
  headH: number;
  row1Off: number;
  row2Off: number;
  placeSize: number;
  subSize: number;
  statSize: number;
  tagSize: number;
  catSize: number;
  siteSize: number;
  siteGapX: number;
  lineH: number;
  catRowGap: number;
  bodyPadTop: number;
  bodyPadBot: number;
  cardGap: number;
  cardPadX: number;
  catColWide: number;
  catColNarrow: number;
  moreRowH: number;
}

const PORTRAIT_TIERS: readonly PortraitTier[] = [
  { headH: 92, row1Off: 30, row2Off: 64, placeSize: 22.5, subSize: 16.5, statSize: 17.5, tagSize: 14, catSize: 17, siteSize: 19, siteGapX: 22, lineH: 36, catRowGap: 14, bodyPadTop: 20, bodyPadBot: 22, cardGap: 24, cardPadX: 30, catColWide: 102, catColNarrow: 72, moreRowH: 44 },
  { headH: 84, row1Off: 27, row2Off: 58, placeSize: 20.5, subSize: 15.5, statSize: 16.5, tagSize: 13.5, catSize: 16, siteSize: 17.5, siteGapX: 20, lineH: 32, catRowGap: 11, bodyPadTop: 17, bodyPadBot: 19, cardGap: 20, cardPadX: 28, catColWide: 96, catColNarrow: 66, moreRowH: 42 },
  { headH: 74, row1Off: 24, row2Off: 50, placeSize: 18.5, subSize: 14, statSize: 15, tagSize: 12.5, catSize: 14.5, siteSize: 15.5, siteGapX: 18, lineH: 27, catRowGap: 9, bodyPadTop: 14, bodyPadBot: 16, cardGap: 16, cardPadX: 26, catColWide: 86, catColNarrow: 60, moreRowH: 38 },
  { headH: 64, row1Off: 21, row2Off: 44, placeSize: 17.5, subSize: 13.5, statSize: 14.5, tagSize: 12, catSize: 14, siteSize: 15, siteGapX: 16, lineH: 25, catRowGap: 7, bodyPadTop: 12, bodyPadBot: 14, cardGap: 12, cardPadX: 24, catColWide: 82, catColNarrow: 56, moreRowH: 36 },
];

interface PortraitLedgerRow {
  label: string;
  isBypass: boolean;
  isSecondaryWarn: boolean;
  items: { text: string; isBypass: boolean; x: number; lineIdx: number }[];
  lineCount: number;
  rawSiteCount: number;
}

function buildPortraitLedgerRows(
  ctx: CanvasRenderingContext2D,
  g: SplitGroup,
  locale: Locale,
  isSecondarySplit: boolean,
  sitesMaxW: number,
  tier: PortraitTier,
): PortraitLedgerRow[] {
  const sp = getMessages(locale).split;
  const rows: PortraitLedgerRow[] = [];
  const pack = (label: string, leaves: SplitLeaf[], isBypass: boolean, isSecondaryWarn: boolean): PortraitLedgerRow => {
    const items: PortraitLedgerRow['items'] = [];
    let lineIdx = 0;
    let cx = 0;
    for (const leaf of leaves) {
      const text = isBypass ? `${leaf.label} HTTP/3` : leaf.label;
      ctx.font = font(tier.siteSize, isBypass ? 500 : 400);
      const w = Math.ceil(ctx.measureText(text).width);
      if (cx > 0 && cx + w > sitesMaxW) { lineIdx += 1; cx = 0; }
      items.push({ text, isBypass, x: cx, lineIdx });
      cx += w + tier.siteGapX;
    }
    return { label, isBypass, isSecondaryWarn, items, lineCount: items.length > 0 ? lineIdx + 1 : 0, rawSiteCount: leaves.length };
  };

  if (g.bypassLeaves.length > 0) rows.push(pack(sp.mobileCat.bypass, g.bypassLeaves, true, false));
  const byCat = new Map<SplitCategory, SplitLeaf[]>();
  for (const leaf of externalSiteLeaves(g)) {
    if (!leaf.category) continue;
    const list = byCat.get(leaf.category) || [];
    list.push(leaf);
    byCat.set(leaf.category, list);
  }
  for (const cat of PORTRAIT_CATEGORY_ORDER) {
    const hits = byCat.get(cat);
    if (hits && hits.length > 0) rows.push(pack(sp.mobileCat[cat], hits, false, isSecondarySplit && cat === 'ai'));
  }
  return rows;
}

export async function renderSplitPortraitCard(data: SplitShareCardInput, locale: Locale): Promise<Blob> {
  const sp = getMessages(locale).split;
  const localeCfg = getLocaleConfig(locale);
  const sc = buildSplitCardContext(data, locale);
  const maxBrowserGroups = sc.hasTerminalSection ? 4 : 5;
  const visibleGroups = sc.sortedGroups.slice(0, maxBrowserGroups);
  const extraBrowserCount = Math.max(0, sc.sortedGroups.length - visibleGroups.length);

  const PW = 1080;
  const PH = 1350;
  const PX = 64;
  const innerW = PW - PX * 2;
  const canvas = document.createElement('canvas');
  canvas.width = PW * SCALE;
  canvas.height = PH * SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SCALE, SCALE);

  drawDeepSpaceGrid(ctx, PW, PH);
  const glow = ctx.createRadialGradient(PW * 0.84, PH * 0.1, 0, PW * 0.84, PH * 0.1, 680);
  glow.addColorStop(0, `rgba(${sc.badge.glowRgb}, 0.12)`);
  glow.addColorStop(1, `rgba(${sc.badge.glowRgb}, 0)`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, PW, PH);

  drawSplitBrandAndHeader(ctx, PX, 68, innerW, locale, sc.badge, { mark: 11.5, brand: 25, sub: 18, badge: 15 });
  ctx.font = font(42, 700);
  drawText(ctx, truncate(ctx, data.headline, innerW), PX, 134, { font: font(42, 700), color: C.white });
  if (data.subline) {
    ctx.font = font(18.5, 400);
    drawText(ctx, truncate(ctx, data.subline, innerW), PX, 180, { font: font(18.5, 400), color: data.hasDrift ? C.warn : C.slate400 });
  }

  const stageTop = data.subline ? 228 : 204;
  const stageH = 1246 - stageTop;
  const browserLabelH = sc.hasTerminalSection ? 28 : 0;
  const extraMetaH = (extraBrowserCount > 0 ? 30 : 0) + (sc.hasFailedNote ? 30 : 0);
  const aiMatrixRows = sc.hasAIProbes ? Math.ceil(sc.orderedProbes.length / 3) : 0;
  const aiRowH = 48;
  const aiMatrixH = sc.hasAIProbes ? aiMatrixRows * aiRowH + 16 : 0;
  const termBlockH = sc.hasTerminalSection ? 42 + 28 + 68 + (sc.hasAIProbes ? 14 + aiMatrixH : 0) : 0;

  const measurePortrait = (tier: PortraitTier, maxCatRows: number) => {
    const catColW = localeCfg.isWideLabels ? tier.catColWide : tier.catColNarrow;
    const sitesMaxW = innerW - tier.cardPadX * 2 - catColW;
    const cards = visibleGroups.map((g) => {
      const domesticOnly = isSplitDomesticOnly(g);
      const isSecondarySplit = !domesticOnly && sc.nonDomesticBrowserCount > 1 && g.key !== sc.primaryNonDomKey;
      const rows = buildPortraitLedgerRows(ctx, g, locale, isSecondarySplit, sitesMaxW, tier);
      const visible = rows.length > maxCatRows ? rows.slice(0, maxCatRows) : rows;
      const hidden = rows.length > maxCatRows ? rows.slice(maxCatRows) : [];
      const bodyRowsH = visible.reduce((sum, r, i) => sum + r.lineCount * tier.lineH + (i > 0 ? tier.catRowGap : 0), 0);
      const bodyH = visible.length > 0 ? tier.bodyPadTop + bodyRowsH + tier.bodyPadBot : 0;
      return { visible, hidden, totalH: tier.headH + bodyH + (hidden.length > 0 ? tier.moreRowH : 0) };
    });
    const browserCardsH = cards.reduce((sum, c) => sum + c.totalH, 0) + Math.max(0, cards.length - 1) * tier.cardGap;
    return { tier, catColW, cards, total: browserLabelH + browserCardsH + extraMetaH + termBlockH };
  };

  let chosen = measurePortrait(PORTRAIT_TIERS[PORTRAIT_TIERS.length - 1], 9);
  let foundFit = false;
  for (const candidate of PORTRAIT_TIERS) {
    const mCand = measurePortrait(candidate, 9);
    if (mCand.total <= stageH) { chosen = mCand; foundFit = true; break; }
  }
  if (!foundFit) {
    const densest = PORTRAIT_TIERS[PORTRAIT_TIERS.length - 1];
    for (let cap = 8; cap >= 2; cap--) {
      chosen = measurePortrait(densest, cap);
      if (chosen.total <= stageH) break;
    }
  }

  const { tier, catColW, cards, total } = chosen;
  const sitesX = PX + tier.cardPadX + catColW;
  let curY = stageTop + Math.min(72, Math.round(Math.max(0, stageH - total) * 0.36));

  if (sc.hasTerminalSection) {
    drawText(ctx, sp.browser, PX, curY + 11, { font: font(15, 500), color: C.slate400 });
    curY += browserLabelH;
  }

  visibleGroups.forEach((g, idx) => {
    const card = cards[idx];
    const domesticOnly = isSplitDomesticOnly(g);
    const hasGroupBypass = g.bypassLeaves.length > 0;
    const isSecondarySplit = !domesticOnly && sc.nonDomesticBrowserCount > 1 && g.key !== sc.primaryNonDomKey;
    const isTerminalLinked = Boolean(sc.terminalExitGroup && g.terminalJoined);
    const cardStroke = hasGroupBypass
      ? 'rgba(248, 113, 113, 0.40)'
      : isTerminalLinked ? (sc.terminalSameExit ? 'rgba(74, 222, 128, 0.36)' : 'rgba(251, 191, 36, 0.38)') : 'rgba(148, 163, 184, 0.18)';

    ctx.save();
    panel(ctx, PX, curY, innerW, card.totalH, hasGroupBypass ? 'rgba(127, 29, 29, 0.14)' : 'rgba(15, 23, 42, 0.72)', 15);
    ctx.strokeStyle = cardStroke;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(PX, curY, innerW, card.totalH, 15);
    ctx.stroke();

    const row1Y = curY + tier.row1Off;
    const row2Y = curY + tier.row2Off;
    const siteCount = externalSiteLeaves(g).length || g.bypassLeaves.length;
    const latText = typeof g.avgLatencyMs === 'number' ? `${g.avgLatencyMs}ms` : '';
    const countText = sp.mobileSiteCount(siteCount);
    let rightCursor = PX + innerW - tier.cardPadX;
    if (latText) {
      ctx.font = font(tier.statSize, 400, MONO);
      drawText(ctx, latText, rightCursor, row1Y, { font: font(tier.statSize, 400, MONO), color: C.slate400, align: 'right' });
      rightCursor -= ctx.measureText(latText).width + 11;
      ctx.font = font(tier.statSize - 1, 400);
      drawText(ctx, '·', rightCursor, row1Y, { font: font(tier.statSize - 1, 400), color: C.slate500, align: 'right' });
      rightCursor -= ctx.measureText('·').width + 11;
    }
    ctx.font = font(tier.statSize, 500, SANS);
    drawText(ctx, countText, rightCursor, row1Y, { font: font(tier.statSize, 500, SANS), color: C.slate200, align: 'right' });
    rightCursor -= ctx.measureText(countText).width + 20;

    const badge = resolveExitBadge(locale, { hasGroupBypass, domesticOnly, isSecondarySplit, nonDomesticBrowserCount: sc.nonDomesticBrowserCount, siteCount });
    const flag = countryFlag(g.countryCode);
    const maxTitleW = Math.max(200, rightCursor - (PX + tier.cardPadX) - (badge.label ? 132 : 0));
    ctx.font = font(tier.placeSize, 600);
    const cleanTitle = truncate(ctx, `${flag ? `${flag} ` : ''}${g.place}`.trim(), maxTitleW);
    drawText(ctx, cleanTitle, PX + tier.cardPadX, row1Y, { font: font(tier.placeSize, 600), color: '#f8fafc' });
    if (badge.label) drawBorderlessPill(ctx, PX + tier.cardPadX + ctx.measureText(cleanTitle).width + 14, row1Y, badge.label, badge.color, badge.bg, tier.tagSize);

    const subMeta = [maskIP(g.ip), g.asn, g.isWarp ? 'WARP' : '', g.isIPv6 ? 'IPv6' : ''].filter(Boolean).join('  ·  ');
    if (subMeta) drawText(ctx, subMeta, PX + tier.cardPadX, row2Y, { font: font(tier.subSize, 400, MONO), color: C.slate400 });

    if (card.visible.length > 0) {
      ctx.strokeStyle = hasGroupBypass ? 'rgba(248, 113, 113, 0.2)' : 'rgba(148, 163, 184, 0.11)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(PX + tier.cardPadX, curY + tier.headH);
      ctx.lineTo(PX + innerW - tier.cardPadX, curY + tier.headH);
      ctx.stroke();

      let ry = curY + tier.headH + tier.bodyPadTop;
      card.visible.forEach((row, rIdx) => {
        if (rIdx > 0) ry += tier.catRowGap;
        drawText(ctx, row.label, PX + tier.cardPadX, ry + tier.lineH / 2, { font: font(tier.catSize, row.isBypass ? 500 : 400), color: row.isBypass ? C.leak : C.slate500 });
        for (const item of row.items) {
          drawText(ctx, item.text, sitesX + item.x, ry + item.lineIdx * tier.lineH + tier.lineH / 2, { font: font(tier.siteSize, item.isBypass ? 500 : 400), color: item.isBypass ? '#fca5a5' : row.isSecondaryWarn ? C.warn : C.slate200 });
        }
        ry += row.lineCount * tier.lineH;
      });
    }

    if (card.hidden.length > 0) {
      const moreTop = curY + card.totalH - tier.moreRowH;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(PX, moreTop);
      ctx.lineTo(PX + innerW, moreTop);
      ctx.stroke();
      const hiddenPreview = card.hidden.slice(0, 3).map((r) => r.label).join(' / ');
      const hiddenSiteCount = card.hidden.reduce((sum, r) => sum + r.rawSiteCount, 0);
      drawText(ctx, `+ ${hiddenPreview} · ${sp.mobileSiteCount(hiddenSiteCount)}`, PX + innerW / 2, moreTop + tier.moreRowH / 2, { font: font(tier.catSize, 400), color: C.slate400, align: 'center' });
    }
    ctx.restore();
    curY += card.totalH + tier.cardGap;
  });

  if (extraBrowserCount > 0 || sc.hasFailedNote) {
    let noteY = curY - tier.cardGap + 20;
    if (extraBrowserCount > 0) {
      drawText(ctx, sp.share.moreExits(extraBrowserCount), PX + 2, noteY, { font: font(14, 400, MONO), color: C.slate500 });
      noteY += 30;
    }
    if (sc.hasFailedNote) {
      const failedText = `${sp.share.unreachableLabel}: ${data.view.failed.slice(0, 6).map((l) => l.label).join(' / ')}${data.view.failed.length > 6 ? ` +${data.view.failed.length - 6}` : ''}`;
      ctx.font = font(14, 400);
      drawText(ctx, truncate(ctx, failedText, innerW), PX + 2, noteY, { font: font(14, 400), color: C.slate500 });
    }
    curY += extraMetaH;
  }

  if (sc.hasTerminalSection) {
    const divY = curY - tier.cardGap + 21;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PX, divY);
    ctx.lineTo(PX + innerW, divY);
    ctx.stroke();

    curY = divY + 21;
    drawText(ctx, `>_ ${sp.terminal}`, PX, curY + 11, { font: font(15, 600, MONO), color: C.slate300 });
    curY += 28;

    const termBad = sc.terminalIsSplit || sc.badge.aiFailCount > 0;
    const termCardH = 68;
    panel(ctx, PX, curY, innerW, termCardH, 'rgba(15, 23, 42, 0.72)', 14);
    ctx.save();
    ctx.strokeStyle = termBad ? 'rgba(248, 113, 113, 0.42)' : sc.terminalSameExit || (sc.hasAIProbes && sc.badge.aiFailCount === 0) ? 'rgba(74, 222, 128, 0.36)' : 'rgba(148, 163, 184, 0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(PX, curY, innerW, termCardH, 14);
    ctx.stroke();
    ctx.restore();

    drawTerminalHeaderRow(ctx, sc, locale, { x: PX, y: curY, w: innerW, h: termCardH, padX: tier.cardPadX, titleSize: 18, metaSize: 15, routeSize: 14 });
    if (sc.hasAIProbes) {
      drawAIProbeMatrix(ctx, sc.orderedProbes, locale, {
        x: PX, y: curY + termCardH + 14, w: innerW, h: aiMatrixH, rowH: aiRowH,
        padX: 24, colGap: 28, radius: 12, padTop: 8, readoutSize: 14.5, nameSize: 15, dotR: 3.8, dividerColor: 'rgba(255, 255, 255, 0.06)',
      });
    }
  }

  drawSplitFooter(ctx, PX, 1296, innerW, locale, 15.5, 14.5, 14.5);
  return toPngBlob(canvas, locale);
}
