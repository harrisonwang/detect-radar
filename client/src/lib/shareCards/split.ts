import { getLocaleConfig, getMessages, localePath, type Locale } from '../../i18n';
import { countryFlag } from '../countryFlag';
import { maskIP } from '../ipDisplay';
import type { SplitCategory, SplitGroup, SplitLeaf, SplitView } from '../splitRoute';
import type { AIProbeID, AIProbeItem, AIProbeStatus, TerminalDiagnostics, TerminalProxyInfo } from '../types';
import {
  C,
  MONO,
  SANS,
  SCALE,
  drawBorderlessPill,
  drawCrosshairMark,
  drawDeepSpaceGrid,
  drawRoundedOrthoWire,
  drawText,
  font,
  panel,
  toPngBlob,
  truncate,
} from './canvas';

export interface SplitShareCardInput {
  time: number;
  headline: string;
  subline: string;
  view: SplitView;
  hasDrift?: boolean;
  terminalDiagnostics?: TerminalDiagnostics | null;
  layout?: 'portrait' | 'landscape';
  locale?: Locale;
}

const SPLIT_AI_ORDER: readonly AIProbeID[] = [
  'claude_code',
  'codex',
  'antigravity',
  'claude_api',
  'gpt_api',
  'gemini_api',
];

const SPLIT_CAT_PRIORITY: Record<string, number> = {
  ai: 0,
  social: 1,
  community: 2,
  dev: 3,
  payment: 4,
  crypto: 5,
  prediction: 6,
  domestic: 7,
};

const PORTRAIT_CATEGORY_ORDER: readonly SplitCategory[] = [
  'ai',
  'social',
  'community',
  'dev',
  'payment',
  'crypto',
  'prediction',
  'domestic',
];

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
  {
    branchHeadH: 48,
    headTitleSize: 16,
    headMetaSize: 14,
    tagSize: 12.5,
    chipH: 28,
    chipFont: 13.5,
    chipGapX: 7,
    chipRowGap: 8,
    pillsPadTop: 10,
    pillsPadBot: 6,
    branchGap: 20,
    maxChipRows: 3,
    dividerH: 30,
    aiRowH: 38,
  },
  {
    branchHeadH: 42,
    headTitleSize: 14.5,
    headMetaSize: 13,
    tagSize: 12,
    chipH: 24,
    chipFont: 12.5,
    chipGapX: 6,
    chipRowGap: 6,
    pillsPadTop: 8,
    pillsPadBot: 4,
    branchGap: 14,
    maxChipRows: 2,
    dividerH: 28,
    aiRowH: 35,
  },
  {
    branchHeadH: 36,
    headTitleSize: 13.5,
    headMetaSize: 12,
    tagSize: 11.5,
    chipH: 22,
    chipFont: 12,
    chipGapX: 6,
    chipRowGap: 5,
    pillsPadTop: 6,
    pillsPadBot: 3,
    branchGap: 10,
    maxChipRows: 1,
    dividerH: 24,
    aiRowH: 32,
  },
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
  {
    headH: 92,
    row1Off: 30,
    row2Off: 64,
    placeSize: 22.5,
    subSize: 16.5,
    statSize: 17.5,
    tagSize: 14,
    catSize: 17,
    siteSize: 19,
    siteGapX: 22,
    lineH: 36,
    catRowGap: 14,
    bodyPadTop: 20,
    bodyPadBot: 22,
    cardGap: 24,
    cardPadX: 30,
    catColWide: 102,
    catColNarrow: 72,
    moreRowH: 44,
  },
  {
    headH: 84,
    row1Off: 27,
    row2Off: 58,
    placeSize: 20.5,
    subSize: 15.5,
    statSize: 16.5,
    tagSize: 13.5,
    catSize: 16,
    siteSize: 17.5,
    siteGapX: 20,
    lineH: 32,
    catRowGap: 11,
    bodyPadTop: 17,
    bodyPadBot: 19,
    cardGap: 20,
    cardPadX: 28,
    catColWide: 96,
    catColNarrow: 66,
    moreRowH: 42,
  },
  {
    headH: 74,
    row1Off: 24,
    row2Off: 50,
    placeSize: 18.5,
    subSize: 14,
    statSize: 15,
    tagSize: 12.5,
    catSize: 14.5,
    siteSize: 15.5,
    siteGapX: 18,
    lineH: 27,
    catRowGap: 9,
    bodyPadTop: 14,
    bodyPadBot: 16,
    cardGap: 16,
    cardPadX: 26,
    catColWide: 86,
    catColNarrow: 60,
    moreRowH: 38,
  },
  {
    headH: 64,
    row1Off: 21,
    row2Off: 44,
    placeSize: 17.5,
    subSize: 13.5,
    statSize: 14.5,
    tagSize: 12,
    catSize: 14,
    siteSize: 15,
    siteGapX: 16,
    lineH: 25,
    catRowGap: 7,
    bodyPadTop: 12,
    bodyPadBot: 14,
    cardGap: 12,
    cardPadX: 24,
    catColWide: 82,
    catColNarrow: 56,
    moreRowH: 36,
  },
];

function formatCompactRouteTag(proxy: TerminalProxyInfo | undefined, locale: Locale): string {
  if (!proxy) return '';
  const tc = getMessages(locale).home.identity.terminalCompare;
  switch (proxy.mode) {
    case 'tun':
      return proxy.fake_ip_dns ? tc.routeTunFakeIPShort : tc.routeTunShort;
    case 'tun_and_proxy':
      return proxy.fake_ip_dns ? `${tc.routeTunProxyShort} · Fake-IP` : tc.routeTunProxyShort;
    case 'system_proxy':
      return proxy.tun_active === false ? `${tc.routeSysProxyShort} · ${tc.diagTunOff}` : tc.routeSysProxyShort;
    case 'pac':
      return proxy.tun_active === false ? `${tc.routePacShort} · ${tc.diagTunOff}` : tc.routePacShort;
    case 'env_proxy':
      return tc.routeEnvShort;
    case 'direct':
      return tc.routeDirectShort;
    default:
      return '';
  }
}

function externalSiteLeaves(g: SplitGroup): SplitLeaf[] {
  return g.leaves.filter((l) => l.kind === 'site');
}

function isSplitDomesticOnly(g: SplitGroup): boolean {
  if (g.bypassLeaves.length > 0) return false;
  const siteLeaves = externalSiteLeaves(g);
  return siteLeaves.length > 0 && siteLeaves.every((l) => l.category === 'domestic');
}

function prioritizedSiteLeaves(g: SplitGroup): SplitLeaf[] {
  const normal = externalSiteLeaves(g).sort(
    (a, b) => (SPLIT_CAT_PRIORITY[a.category ?? 'domestic'] ?? 9) - (SPLIT_CAT_PRIORITY[b.category ?? 'domestic'] ?? 9),
  );
  return [...g.bypassLeaves, ...normal];
}

function getPrimaryNonDomKey(groups: SplitGroup[]): string {
  const nonDom = groups
    .filter((g) => !isSplitDomesticOnly(g) && (externalSiteLeaves(g).length > 0 || g.bypassLeaves.length > 0))
    .sort((a, b) => {
      const diff = externalSiteLeaves(b).length - externalSiteLeaves(a).length;
      if (diff !== 0) return diff;
      return a.key.localeCompare(b.key);
    });
  return nonDom[0]?.key ?? '';
}

function sortShareGroups(groups: SplitGroup[]): SplitGroup[] {
  return [...groups].sort((a, b) => {
    const aBypass = a.bypassLeaves.length > 0 ? 1 : 0;
    const bBypass = b.bypassLeaves.length > 0 ? 1 : 0;
    if (aBypass !== bBypass) return bBypass - aBypass;

    const aDom = isSplitDomesticOnly(a) ? 1 : 0;
    const bDom = isSplitDomesticOnly(b) ? 1 : 0;
    if (aDom !== bDom) return aDom - bDom;

    const diff = externalSiteLeaves(b).length - externalSiteLeaves(a).length;
    if (diff !== 0) return diff;
    return a.key.localeCompare(b.key);
  });
}

function aiProbeTone(st: AIProbeStatus): { color: string; failed: boolean } {
  if (st === 'available') return { color: C.sig, failed: false };
  if (st === 'geo_blocked' || st === 'tls_error') return { color: C.warn, failed: true };
  if (st === 'restricted' || st === 'timeout' || st === 'unreachable') return { color: C.leak, failed: true };
  return { color: C.unknown, failed: false };
}

function formatProbeReadout(item: AIProbeItem, locale: Locale): string {
  const tc = getMessages(locale).home.identity.terminalCompare;
  const lat =
    typeof item.latency_ms === 'number' && item.latency_ms > 0
      ? item.latency_ms >= 1000
        ? `${(item.latency_ms / 1000).toFixed(1)}s`
        : `${item.latency_ms}ms`
      : '';
  if (item.status === 'available') {
    return lat || tc.aiShortStatus.available;
  }
  const stLabel = tc.aiShortStatus[item.status] ?? item.status;
  return lat && item.status !== 'timeout' && item.status !== 'unreachable' ? `${stLabel} ${lat}` : stLabel;
}

function computeStatusBadge(
  data: SplitShareCardInput,
  locale: Locale,
  orderedProbes: AIProbeItem[],
  terminalIsSplit: boolean,
  nonDomesticBrowserCount: number,
) {
  const sp = getMessages(locale).split;
  const hasAIProbes = orderedProbes.length > 0;
  const aiAvailableCount = orderedProbes.filter((p) => p.status === 'available').length;
  const aiFailCount = orderedProbes.filter((p) => aiProbeTone(p.status).failed).length;
  const hasBypass = data.view.bypassCount > 0;
  const hasSeverityLeak = terminalIsSplit || aiFailCount > 0 || hasBypass;
  const hasSeverityWarn = !hasSeverityLeak && (Boolean(data.hasDrift) || nonDomesticBrowserCount > 1);
  const glowRgb = hasSeverityLeak ? '248, 113, 113' : hasSeverityWarn ? '251, 191, 36' : '74, 222, 128';

  let text = sp.share.badgeExits(data.view.exitCount);
  let color: string = C.sig;
  let soft: string = C.sigSoft;
  if (hasAIProbes) {
    const aiTag = `AI ${aiAvailableCount}/${orderedProbes.length}`;
    if (terminalIsSplit || aiFailCount > 0 || hasBypass) {
      text = `${sp.share.badgeExitsShort(data.view.exitCount)} · ${aiTag}`;
      color = C.leak;
      soft = C.leakSoft;
    } else {
      text = `${nonDomesticBrowserCount <= 1 ? sp.share.badgeUnified : sp.share.badgeExitsShort(data.view.exitCount)} · ${aiTag}`;
    }
  } else if (hasBypass) {
    text = `${sp.share.badgeExitsShort(data.view.exitCount)} · ${sp.h3BypassLabel}`;
    color = C.leak;
    soft = C.leakSoft;
  } else if (terminalIsSplit) {
    text = sp.share.badgeTerminalSplit(data.view.exitCount);
    color = C.leak;
    soft = C.leakSoft;
  } else if (hasSeverityWarn) {
    color = C.warn;
    soft = C.warnSoft;
  } else if (data.view.exitCount === 0) {
    color = C.unknown;
    soft = C.unknownSoft;
  }

  return { text, color, soft, glowRgb, aiFailCount };
}

function drawSplitBrandAndHeader(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  locale: Locale,
  badge: { text: string; color: string; soft: string },
  sizes: { mark: number; brand: number; sub: number; badge: number },
) {
  const sp = getMessages(locale).split;
  const localeCfg = getLocaleConfig(locale);
  drawCrosshairMark(ctx, x + sizes.mark, y, sizes.mark, C.radar);
  const textX = x + sizes.mark * 2 + 8;
  drawText(ctx, 'Detect', textX, y, { font: font(sizes.brand, 700, MONO), color: C.white });
  const detectW = ctx.measureText('Detect').width;
  drawText(ctx, 'Radar', textX + detectW, y, { font: font(sizes.brand, 700, MONO), color: C.radar });
  const radarW = ctx.measureText('Radar').width;
  let afterBrandX = textX + detectW + radarW;
  if (localeCfg.brandTagline) {
    const tag = ` ${localeCfg.brandTagline}`;
    drawText(ctx, tag, afterBrandX + 2, y + 0.5, { font: font(sizes.sub + 1, 500, SANS), color: C.slate200 });
    afterBrandX += ctx.measureText(tag).width + 2;
  }
  drawText(ctx, `· ${sp.share.cardSubtitle}`, afterBrandX + 8, y + 0.5, {
    font: font(sizes.sub, 500),
    color: C.slate400,
  });

  ctx.font = font(sizes.badge, 500, MONO);
  const badgeW = Math.ceil(ctx.measureText(badge.text).width + 20);
  drawBorderlessPill(ctx, x + w - badgeW, y, badge.text, badge.color, badge.soft, sizes.badge, MONO);
}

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
  const reserveOverflow = 46;
  let shown = 0;

  for (let i = 0; i < leaves.length; i++) {
    const leaf = leaves[i];
    const isBypass = Boolean(leaf.h3Bypass);
    const highlightWarn = !isBypass && isSecondarySplit && leaf.category === 'ai';
    const label = isBypass ? `${leaf.label} · HTTP/3` : leaf.label;
    ctx.font = font(tier.chipFont, isBypass || highlightWarn ? 500 : 400);
    const w = Math.ceil(ctx.measureText(label).width + padX * 2);
    const hasMore = i < leaves.length - 1;
    const limitX = row === tier.maxChipRows - 1 && hasMore ? startX + maxW - reserveOverflow : startX + maxW;

    if (cx > startX && cx + w > limitX) {
      if (row + 1 >= tier.maxChipRows) break;
      row += 1;
      cx = startX;
    }

    placed.push({ label, x: cx, y: row * (tier.chipH + tier.chipRowGap), w, isBypass, highlightWarn });
    cx += w + tier.chipGapX;
    shown += 1;
  }

  return {
    rows: shown > 0 ? row + 1 : 0,
    placed,
    remaining: leaves.length - shown,
    lastRowEndX: cx,
    lastRowIdx: row,
  };
}

async function renderSplitLandscapeCard(data: SplitShareCardInput, locale: Locale): Promise<Blob> {
  const m = getMessages(locale);
  const sp = m.split;
  const tc = m.home.identity.terminalCompare;

  const diag = data.terminalDiagnostics ?? null;
  const rawProbes = diag?.ai_probes ?? [];
  const probeById = new Map(rawProbes.map((item) => [item.id, item]));
  const orderedProbes = SPLIT_AI_ORDER.map((id) => probeById.get(id)).filter((x): x is AIProbeItem => Boolean(x));
  const hasAIProbes = orderedProbes.length > 0;

  const terminalMatchedGroup = data.view.groups.find((g) => g.terminalJoined) ?? null;
  const terminalExitGroup = data.view.terminalGroup ?? terminalMatchedGroup;
  const hasTerminalSection = Boolean(terminalExitGroup || diag);
  const nonDomesticGroups = data.view.groups.filter((g) => !isSplitDomesticOnly(g));
  const nonDomesticBrowserCount = nonDomesticGroups.length;
  const primaryNonDomKey = getPrimaryNonDomKey(data.view.groups);
  const terminalSameExit = Boolean(
    terminalMatchedGroup && (nonDomesticBrowserCount === 0 || !isSplitDomesticOnly(terminalMatchedGroup)),
  );
  const terminalIsSplit = Boolean(terminalExitGroup && !terminalSameExit && data.view.groups.length > 0);

  const sortedGroups = sortShareGroups(data.view.groups);
  const hasFailedNote = data.view.failed.length > 0;
  const maxBrowserGroups = hasTerminalSection
    ? hasAIProbes && (hasFailedNote || data.hasDrift || sortedGroups.length > 4)
      ? 3
      : 4
    : hasFailedNote || data.hasDrift
      ? 4
      : 5;
  const visibleGroups = sortedGroups.slice(0, maxBrowserGroups);
  const extraBrowserCount = Math.max(0, sortedGroups.length - visibleGroups.length);

  const SW = 1200;
  const SH = 675;
  const SPAD_X = 52;
  const SPAD_TOP = 34;
  const SPAD_BOT = 26;
  const headerY = SPAD_TOP + 10;
  const headlineY = headerY + 46;
  const sublineY = headlineY + 32;
  const middleTop = data.subline ? sublineY + 26 : headlineY + 30;
  const footerH = 34;
  const middleBot = SH - SPAD_BOT - footerH - 12;
  const middleH = middleBot - middleTop;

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

  const extraMetaH = (extraBrowserCount > 0 ? 22 : 0) + (hasFailedNote ? 22 : 0);
  const aiMatrixRows = hasAIProbes ? Math.ceil(orderedProbes.length / 3) : 0;

  const measureLandscape = (tier: LandscapeTier) => {
    const pillLayouts = visibleGroups.map((g) => {
      const domesticOnly = isSplitDomesticOnly(g);
      const isSecondarySplit = !domesticOnly && nonDomesticBrowserCount > 1 && g.key !== primaryNonDomKey;
      const leaves = prioritizedSiteLeaves(g);
      return layoutLandscapePills(ctx, leaves, isSecondarySplit, branchX + 2, branchW - 4, tier);
    });
    const branchHeights = pillLayouts.map((pl) => {
      if (pl.rows === 0) return tier.branchHeadH;
      return (
        tier.branchHeadH +
        tier.pillsPadTop +
        pl.rows * tier.chipH +
        Math.max(0, pl.rows - 1) * tier.chipRowGap +
        tier.pillsPadBot
      );
    });
    const browserBandH = Math.max(
      56,
      branchHeights.reduce((acc, h) => acc + h, 0) + Math.max(0, visibleGroups.length - 1) * tier.branchGap,
    );
    const dividerH = hasTerminalSection ? tier.dividerH : 0;
    const aiMatrixH = hasAIProbes ? aiMatrixRows * tier.aiRowH + 12 : 0;
    const termBandH = hasTerminalSection ? tier.branchHeadH + (hasAIProbes ? 8 + aiMatrixH : 0) : 0;
    const total = browserBandH + extraMetaH + dividerH + termBandH;
    return { tier, pillLayouts, branchHeights, browserBandH, dividerH, aiMatrixH, termBandH, total };
  };

  let layout = measureLandscape(LANDSCAPE_TIERS[LANDSCAPE_TIERS.length - 1]);
  for (const candidate of LANDSCAPE_TIERS) {
    const mCand = measureLandscape(candidate);
    if (mCand.total <= middleH) {
      layout = mCand;
      break;
    }
  }

  const { tier, pillLayouts, branchHeights, browserBandH, dividerH, aiMatrixH, termBandH, total: topologyTotalH } = layout;
  const slack = Math.max(0, middleH - topologyTotalH);
  const topOffset = Math.min(52, Math.round(slack * 0.42));
  const browserStartY = middleTop + topOffset;

  drawDeepSpaceGrid(ctx, SW, SH);

  const badge = computeStatusBadge(data, locale, orderedProbes, terminalIsSplit, nonDomesticBrowserCount);
  const glow = ctx.createRadialGradient(SW * 0.86, SH * 0.12, 0, SW * 0.86, SH * 0.12, 620);
  glow.addColorStop(0, `rgba(${badge.glowRgb}, 0.11)`);
  glow.addColorStop(1, `rgba(${badge.glowRgb}, 0)`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, SW, SH);

  const localeCfg = getLocaleConfig(locale);
  drawSplitBrandAndHeader(ctx, SPAD_X, headerY, SW - SPAD_X * 2, locale, badge, {
    mark: 9.5,
    brand: 20,
    sub: 15,
    badge: 13,
  });

  ctx.font = font(30, 700);
  drawText(ctx, truncate(ctx, data.headline, SW - SPAD_X * 2), SPAD_X, headlineY, {
    font: font(30, 700),
    color: C.white,
  });
  if (data.subline) {
    ctx.font = font(15, 400);
    drawText(ctx, truncate(ctx, data.subline, SW - SPAD_X * 2), SPAD_X, sublineY, {
      font: font(15, 400),
      color: data.hasDrift ? C.warn : C.slate400,
    });
  }

  const browserOriginMidY = browserStartY + browserBandH / 2;

  panel(ctx, originX, browserOriginMidY - originH / 2, originW, originH, 'rgba(15, 23, 42, 0.72)', 8);
  ctx.save();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(originX, browserOriginMidY - originH / 2, originW, originH, 8);
  ctx.stroke();
  ctx.restore();
  drawText(ctx, sp.browser, originX + originW / 2, browserOriginMidY + 0.5, {
    font: font(15, 600),
    color: C.slate200,
    align: 'center',
  });

  let curY = browserStartY;
  visibleGroups.forEach((g, idx) => {
    const bh = branchHeights[idx];
    const pl = pillLayouts[idx];
    const headMidY = curY + tier.branchHeadH / 2;
    const domesticOnly = isSplitDomesticOnly(g);
    const hasGroupBypass = g.bypassLeaves.length > 0;
    const isSecondarySplit = !domesticOnly && nonDomesticBrowserCount > 1 && g.key !== primaryNonDomKey;

    const wireColor = hasGroupBypass
      ? 'rgba(248, 113, 113, 0.78)'
      : isSecondarySplit
        ? 'rgba(251, 191, 36, 0.72)'
        : 'rgba(148, 163, 184, 0.36)';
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
    const metaRight = [
      g.isWarp ? 'WARP' : '',
      maskIP(g.ip),
      typeof g.avgLatencyMs === 'number' ? `${g.avgLatencyMs}ms` : '',
      g.isIPv6 ? 'IPv6' : '',
    ]
      .filter(Boolean)
      .join('  ');

    ctx.font = font(tier.headMetaSize, 400, MONO);
    const rightMetaW = ctx.measureText(metaRight).width;
    drawText(ctx, metaRight, branchX + branchW - 16, headMidY + 0.5, {
      font: font(tier.headMetaSize, 400, MONO),
      color: C.slate400,
      align: 'right',
    });

    let tagLabel = '';
    let tagColor: string = C.slate400;
    let tagBg = 'rgba(148, 163, 184, 0.10)';
    const siteLeaves = prioritizedSiteLeaves(g);
    if (hasGroupBypass) {
      tagLabel = sp.h3BypassLabel;
      tagColor = C.leak;
      tagBg = C.leakSoft;
    } else if (domesticOnly) {
      tagLabel = sp.share.tagDirect;
    } else if (isSecondarySplit) {
      tagLabel = sp.share.tagSplit;
      tagColor = C.warn;
      tagBg = C.warnSoft;
    } else if (nonDomesticBrowserCount === 1 && siteLeaves.length >= 8) {
      tagLabel = sp.share.tagUnifiedSites(siteLeaves.length);
      tagColor = C.sig;
      tagBg = C.sigSoft;
    }

    const reservedRight = rightMetaW + 38 + (tagLabel ? 104 : 0);
    ctx.font = font(tier.headTitleSize, 600);
    const cleanTitle = truncate(ctx, titleStr, Math.max(130, branchW - reservedRight));
    drawText(ctx, cleanTitle, branchX + 16, headMidY + 0.5, {
      font: font(tier.headTitleSize, 600),
      color: C.slate100,
    });
    if (tagLabel) {
      const titleW = ctx.measureText(cleanTitle).width;
      drawBorderlessPill(ctx, branchX + 16 + titleW + 10, headMidY, tagLabel, tagColor, tagBg, tier.tagSize);
    }

    if (pl.rows > 0) {
      const pillsBaseY = curY + tier.branchHeadH + tier.pillsPadTop;
      const padX = Math.round(tier.chipFont * 0.72);
      for (const ch of pl.placed) {
        const cy = pillsBaseY + ch.y;
        ctx.fillStyle = ch.isBypass
          ? C.leakSoft
          : ch.highlightWarn
            ? C.warnSoft
            : 'rgba(148, 163, 184, 0.08)';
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
        const rx = pl.lastRowEndX + 3;
        const ry = pillsBaseY + pl.lastRowIdx * (tier.chipH + tier.chipRowGap) + tier.chipH / 2 + 0.5;
        drawText(ctx, `+${pl.remaining}`, rx, ry, {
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
    drawText(ctx, sp.share.moreExits(extraBrowserCount), branchX + 2, noteY, {
      font: font(12, 400, MONO),
      color: C.slate500,
    });
    noteY += 22;
  }
  if (hasFailedNote) {
    const failedText = `${sp.share.unreachableLabel}: ${data.view.failed
      .slice(0, 5)
      .map((l) => l.label)
      .join(' / ')}${data.view.failed.length > 5 ? ` +${data.view.failed.length - 5}` : ''}`;
    ctx.font = font(12, 400);
    drawText(ctx, truncate(ctx, failedText, branchW), branchX + 2, noteY, {
      font: font(12, 400),
      color: C.slate500,
    });
  }

  if (hasTerminalSection) {
    const divY = browserStartY + browserBandH + extraMetaH + dividerH / 2;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(SPAD_X, divY);
    ctx.lineTo(SW - SPAD_X, divY);
    ctx.stroke();

    const termTopY = divY + dividerH / 2;
    const termHeadMidY = termTopY + tier.branchHeadH / 2;
    const termOriginMidY = termTopY + termBandH / 2;

    panel(ctx, originX, termOriginMidY - originH / 2, originW, originH, 'rgba(15, 23, 42, 0.72)', 8);
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(originX, termOriginMidY - originH / 2, originW, originH, 8);
    ctx.stroke();
    ctx.restore();
    drawText(ctx, `>_ ${sp.terminal}`, originX + originW / 2, termOriginMidY + 0.5, {
      font: font(14, 600, MONO),
      color: C.slate200,
      align: 'center',
    });

    const termBad = terminalIsSplit || badge.aiFailCount > 0;
    const termWireColor = termBad
      ? 'rgba(248, 113, 113, 0.78)'
      : terminalSameExit || (hasAIProbes && badge.aiFailCount === 0)
        ? 'rgba(74, 222, 128, 0.60)'
        : 'rgba(148, 163, 184, 0.36)';
    drawRoundedOrthoWire(
      ctx,
      originX + originW + 5,
      termOriginMidY,
      branchX - 7,
      termHeadMidY,
      trunkX,
      termWireColor,
      termBad,
    );

    panel(ctx, branchX, termTopY, branchW, tier.branchHeadH, 'rgba(21, 31, 48, 0.76)', 9);

    const tFlag = terminalExitGroup ? countryFlag(terminalExitGroup.countryCode) : '';
    const tPlaceBase = terminalExitGroup
      ? `${tFlag ? `${tFlag} ` : ''}${terminalExitGroup.place}`.trim()
      : sp.terminal;
    const tRelationSuffix =
      terminalExitGroup && terminalSameExit
        ? sp.share.terminalSameSuffix
        : terminalIsSplit
          ? sp.share.terminalSplitSuffix
          : '';
    const tTitle = `${tPlaceBase}${tRelationSuffix}`;
    const routeTag = formatCompactRouteTag(diag?.proxy, locale);
    const tIp = terminalExitGroup?.ip ? maskIP(terminalExitGroup.ip) : '';

    let rightCursor = branchX + branchW - 16;
    if (tIp) {
      ctx.font = font(tier.headMetaSize, 400, MONO);
      drawText(ctx, tIp, rightCursor, termHeadMidY + 0.5, {
        font: font(tier.headMetaSize, 400, MONO),
        color: C.slate400,
        align: 'right',
      });
      rightCursor -= ctx.measureText(tIp).width + 14;
    }
    if (routeTag) {
      const routeColor =
        diag?.proxy?.cli_mismatch || (diag?.proxy?.mode === 'direct' && badge.aiFailCount > 0) || termBad
          ? C.leak
          : diag?.proxy?.tun_active
            ? C.sig
            : C.slate300;
      ctx.font = font(tier.headMetaSize - 0.5, 500, MONO);
      drawText(ctx, routeTag, rightCursor, termHeadMidY + 0.5, {
        font: font(tier.headMetaSize - 0.5, 500, MONO),
        color: routeColor,
        align: 'right',
      });
      rightCursor -= ctx.measureText(routeTag).width + 16;
    }

    ctx.font = font(tier.headTitleSize, 600);
    const maxTermTitleW = Math.max(140, rightCursor - (branchX + 16));
    drawText(ctx, truncate(ctx, tTitle, maxTermTitleW), branchX + 16, termHeadMidY + 0.5, {
      font: font(tier.headTitleSize, 600),
      color: terminalIsSplit ? '#fca5a5' : C.slate100,
    });

    if (hasAIProbes) {
      const matY = termTopY + tier.branchHeadH + 8;
      panel(ctx, branchX, matY, branchW, aiMatrixH, 'rgba(15, 23, 42, 0.56)', 9);

      const padInnerX = 18;
      const colGap = 24;
      const colW = (branchW - padInnerX * 2 - colGap * 2) / 3;

      if (aiMatrixRows > 1) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(branchX + padInnerX, matY + 6 + tier.aiRowH);
        ctx.lineTo(branchX + branchW - padInnerX, matY + 6 + tier.aiRowH);
        ctx.stroke();
      }

      orderedProbes.forEach((item, idx) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const cx0 = branchX + padInnerX + col * (colW + colGap);
        const cyMid = matY + 6 + row * tier.aiRowH + tier.aiRowH / 2;
        const tone = aiProbeTone(item.status);
        const serviceName = tc.diagProbeName[item.id] ?? item.id;
        const readout = formatProbeReadout(item, locale);

        ctx.fillStyle = tone.color;
        ctx.beginPath();
        ctx.arc(cx0 + 3, cyMid, 3.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.font = font(12, 500, MONO);
        const readoutW = ctx.measureText(readout).width;
        drawText(ctx, readout, cx0 + colW, cyMid + 0.5, {
          font: font(12, 500, MONO),
          color: item.status === 'available' ? C.slate300 : tone.color,
          align: 'right',
        });

        ctx.font = font(12.5, 500, MONO);
        drawText(ctx, truncate(ctx, serviceName, Math.max(60, colW - readoutW - 18)), cx0 + 13, cyMid + 0.5, {
          font: font(12.5, 500, MONO),
          color: C.slate200,
        });
      });
    }
  }

  const footY = SH - SPAD_BOT - 6;
  const footUrl = `detectradar.com${localePath('/split-routing-test/', locale)}`;
  drawText(ctx, footUrl, SPAD_X, footY, { font: font(13, 500, MONO), color: C.slate400 });
  if (localeCfg.searchFallback) {
    const footUrlW = ctx.measureText(footUrl).width;
    drawText(ctx, ` · ${localeCfg.searchFallback}`, SPAD_X + footUrlW + 2, footY + 0.5, {
      font: font(12.5, 400, SANS),
      color: C.slate400,
    });
  }
  drawText(ctx, sp.share.footerNote, SW - SPAD_X, footY, {
    font: font(12, 400, MONO),
    color: C.slate500,
    align: 'right',
  });

  return toPngBlob(canvas, locale);
}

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

  const pack = (
    label: string,
    leaves: SplitLeaf[],
    isBypass: boolean,
    isSecondaryWarn: boolean,
  ): PortraitLedgerRow => {
    const items: PortraitLedgerRow['items'] = [];
    let lineIdx = 0;
    let cx = 0;

    for (const leaf of leaves) {
      const text = isBypass ? `${leaf.label} HTTP/3` : leaf.label;
      ctx.font = font(tier.siteSize, isBypass ? 500 : 400);
      const w = Math.ceil(ctx.measureText(text).width);
      if (cx > 0 && cx + w > sitesMaxW) {
        lineIdx += 1;
        cx = 0;
      }
      items.push({ text, isBypass, x: cx, lineIdx });
      cx += w + tier.siteGapX;
    }

    return {
      label,
      isBypass,
      isSecondaryWarn,
      items,
      lineCount: items.length > 0 ? lineIdx + 1 : 0,
      rawSiteCount: leaves.length,
    };
  };

  if (g.bypassLeaves.length > 0) {
    rows.push(pack(sp.mobileCat.bypass, g.bypassLeaves, true, false));
  }

  const byCat = new Map<SplitCategory, SplitLeaf[]>();
  for (const leaf of externalSiteLeaves(g)) {
    if (!leaf.category) continue;
    const list = byCat.get(leaf.category) ?? [];
    list.push(leaf);
    byCat.set(leaf.category, list);
  }

  for (const cat of PORTRAIT_CATEGORY_ORDER) {
    const hits = byCat.get(cat);
    if (!hits || hits.length === 0) continue;
    rows.push(pack(sp.mobileCat[cat], hits, false, isSecondarySplit && cat === 'ai'));
  }

  return rows;
}

async function renderSplitPortraitCard(data: SplitShareCardInput, locale: Locale): Promise<Blob> {
  const m = getMessages(locale);
  const sp = m.split;
  const tc = m.home.identity.terminalCompare;
  const localeCfg = getLocaleConfig(locale);

  const diag = data.terminalDiagnostics ?? null;
  const rawProbes = diag?.ai_probes ?? [];
  const probeById = new Map(rawProbes.map((item) => [item.id, item]));
  const orderedProbes = SPLIT_AI_ORDER.map((id) => probeById.get(id)).filter((x): x is AIProbeItem => Boolean(x));
  const hasAIProbes = orderedProbes.length > 0;

  const terminalMatchedGroup = data.view.groups.find((g) => g.terminalJoined) ?? null;
  const terminalExitGroup = data.view.terminalGroup ?? terminalMatchedGroup;
  const hasTerminalSection = Boolean(terminalExitGroup || diag);
  const nonDomesticGroups = data.view.groups.filter((g) => !isSplitDomesticOnly(g));
  const nonDomesticBrowserCount = nonDomesticGroups.length;
  const primaryNonDomKey = getPrimaryNonDomKey(data.view.groups);
  const terminalSameExit = Boolean(
    terminalMatchedGroup && (nonDomesticBrowserCount === 0 || !isSplitDomesticOnly(terminalMatchedGroup)),
  );
  const terminalIsSplit = Boolean(terminalExitGroup && !terminalSameExit && data.view.groups.length > 0);

  const sortedGroups = sortShareGroups(data.view.groups);
  const maxBrowserGroups = hasTerminalSection ? 4 : 5;
  const visibleGroups = sortedGroups.slice(0, maxBrowserGroups);
  const extraBrowserCount = Math.max(0, sortedGroups.length - visibleGroups.length);
  const hasFailedNote = data.view.failed.length > 0;

  const PW = 1080;
  const PH = 1350;
  const PX = 64;
  const innerW = PW - PX * 2; // 952

  const canvas = document.createElement('canvas');
  canvas.width = PW * SCALE;
  canvas.height = PH * SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SCALE, SCALE);

  drawDeepSpaceGrid(ctx, PW, PH);

  const badge = computeStatusBadge(data, locale, orderedProbes, terminalIsSplit, nonDomesticBrowserCount);
  const glow = ctx.createRadialGradient(PW * 0.84, PH * 0.1, 0, PW * 0.84, PH * 0.1, 680);
  glow.addColorStop(0, `rgba(${badge.glowRgb}, 0.12)`);
  glow.addColorStop(1, `rgba(${badge.glowRgb}, 0)`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, PW, PH);

  drawSplitBrandAndHeader(ctx, PX, 68, innerW, locale, badge, {
    mark: 11.5,
    brand: 25,
    sub: 18,
    badge: 15,
  });

  ctx.font = font(42, 700);
  drawText(ctx, truncate(ctx, data.headline, innerW), PX, 134, {
    font: font(42, 700),
    color: C.white,
  });
  if (data.subline) {
    ctx.font = font(18.5, 400);
    drawText(ctx, truncate(ctx, data.subline, innerW), PX, 180, {
      font: font(18.5, 400),
      color: data.hasDrift ? C.warn : C.slate400,
    });
  }

  const stageTop = data.subline ? 228 : 204;
  const stageBot = 1246;
  const stageH = stageBot - stageTop;

  const cardX = PX;
  const cardW = innerW;
  const browserLabelH = hasTerminalSection ? 28 : 0;
  const extraMetaH = (extraBrowserCount > 0 ? 30 : 0) + (hasFailedNote ? 30 : 0);
  const aiMatrixRows = hasAIProbes ? Math.ceil(orderedProbes.length / 3) : 0;
  const aiRowH = 48;
  const aiMatrixH = hasAIProbes ? aiMatrixRows * aiRowH + 16 : 0;
  const termBlockH = hasTerminalSection ? 42 + 28 + 68 + (hasAIProbes ? 14 + aiMatrixH : 0) : 0;

  const measurePortrait = (tier: PortraitTier, maxCatRows: number) => {
    const catColW = localeCfg.isWideLabels ? tier.catColWide : tier.catColNarrow;
    const sitesMaxW = cardW - tier.cardPadX * 2 - catColW;
    const cards = visibleGroups.map((g) => {
      const domesticOnly = isSplitDomesticOnly(g);
      const isSecondarySplit = !domesticOnly && nonDomesticBrowserCount > 1 && g.key !== primaryNonDomKey;
      const rows = buildPortraitLedgerRows(ctx, g, locale, isSecondarySplit, sitesMaxW, tier);
      const canTruncate = rows.length > maxCatRows;
      const visible = canTruncate ? rows.slice(0, maxCatRows) : rows;
      const hidden = canTruncate ? rows.slice(maxCatRows) : [];
      const bodyRowsH = visible.reduce((sum, r, i) => {
        return sum + r.lineCount * tier.lineH + (i > 0 ? tier.catRowGap : 0);
      }, 0);
      const bodyH = visible.length > 0 ? tier.bodyPadTop + bodyRowsH + tier.bodyPadBot : 0;
      const totalH = tier.headH + bodyH + (hidden.length > 0 ? tier.moreRowH : 0);
      return { visible, hidden, bodyH, totalH };
    });
    const browserCardsH =
      cards.reduce((sum, c) => sum + c.totalH, 0) + Math.max(0, cards.length - 1) * tier.cardGap;
    const total = browserLabelH + browserCardsH + extraMetaH + termBlockH;
    return { tier, catColW, cards, total };
  };

  let chosen = measurePortrait(PORTRAIT_TIERS[PORTRAIT_TIERS.length - 1], 9);
  let foundFit = false;
  for (const candidate of PORTRAIT_TIERS) {
    const mCand = measurePortrait(candidate, 9);
    if (mCand.total <= stageH) {
      chosen = mCand;
      foundFit = true;
      break;
    }
  }
  if (!foundFit) {
    const densest = PORTRAIT_TIERS[PORTRAIT_TIERS.length - 1];
    for (let cap = 8; cap >= 2; cap--) {
      const mCand = measurePortrait(densest, cap);
      chosen = mCand;
      if (mCand.total <= stageH) break;
    }
  }

  const { tier, catColW, cards, total } = chosen;
  const sitesX = cardX + tier.cardPadX + catColW;
  const slack = Math.max(0, stageH - total);
  const topOffset = Math.min(72, Math.round(slack * 0.36));
  let curY = stageTop + topOffset;

  if (hasTerminalSection) {
    drawText(ctx, sp.browser, cardX, curY + 11, {
      font: font(15, 500),
      color: C.slate400,
    });
    curY += browserLabelH;
  }

  visibleGroups.forEach((g, idx) => {
    const card = cards[idx];
    const domesticOnly = isSplitDomesticOnly(g);
    const hasGroupBypass = g.bypassLeaves.length > 0;
    const isSecondarySplit = !domesticOnly && nonDomesticBrowserCount > 1 && g.key !== primaryNonDomKey;
    const isTerminalLinked = Boolean(terminalExitGroup && g.terminalJoined);

    const cardFill = hasGroupBypass ? 'rgba(127, 29, 29, 0.14)' : 'rgba(15, 23, 42, 0.72)';
    const cardStroke = hasGroupBypass
      ? 'rgba(248, 113, 113, 0.40)'
      : isTerminalLinked
        ? terminalSameExit
          ? 'rgba(74, 222, 128, 0.36)'
          : 'rgba(251, 191, 36, 0.38)'
        : 'rgba(148, 163, 184, 0.18)';

    ctx.save();
    panel(ctx, cardX, curY, cardW, card.totalH, cardFill, 15);
    ctx.strokeStyle = cardStroke;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(cardX, curY, cardW, card.totalH, 15);
    ctx.stroke();

    const row1Y = curY + tier.row1Off;
    const row2Y = curY + tier.row2Off;

    const siteCount = externalSiteLeaves(g).length || g.bypassLeaves.length;
    const latText = typeof g.avgLatencyMs === 'number' ? `${g.avgLatencyMs}ms` : '';
    const countText = sp.mobileSiteCount(siteCount);
    let rightCursor = cardX + cardW - tier.cardPadX;
    if (latText) {
      ctx.font = font(tier.statSize, 400, MONO);
      drawText(ctx, latText, rightCursor, row1Y, {
        font: font(tier.statSize, 400, MONO),
        color: C.slate400,
        align: 'right',
      });
      rightCursor -= ctx.measureText(latText).width + 11;
      ctx.font = font(tier.statSize - 1, 400);
      drawText(ctx, '·', rightCursor, row1Y, {
        font: font(tier.statSize - 1, 400),
        color: C.slate500,
        align: 'right',
      });
      rightCursor -= ctx.measureText('·').width + 11;
    }
    ctx.font = font(tier.statSize, 500, SANS);
    drawText(ctx, countText, rightCursor, row1Y, {
      font: font(tier.statSize, 500, SANS),
      color: C.slate200,
      align: 'right',
    });
    rightCursor -= ctx.measureText(countText).width + 20;

    let tagLabel = '';
    let tagColor: string = C.slate400;
    let tagBg = 'rgba(148, 163, 184, 0.12)';
    if (hasGroupBypass) {
      tagLabel = sp.h3BypassLabel;
      tagColor = C.leak;
      tagBg = C.leakSoft;
    } else if (domesticOnly) {
      tagLabel = sp.share.tagDirect;
    } else if (isSecondarySplit) {
      tagLabel = sp.share.tagSplit;
      tagColor = C.warn;
      tagBg = C.warnSoft;
    } else if (nonDomesticBrowserCount === 1 && siteCount >= 8) {
      tagLabel = sp.share.tagUnifiedSites(siteCount);
      tagColor = C.sig;
      tagBg = C.sigSoft;
    }

    const flag = countryFlag(g.countryCode);
    const titleStr = `${flag ? `${flag} ` : ''}${g.place}`.trim();
    const maxTitleW = Math.max(200, rightCursor - (cardX + tier.cardPadX) - (tagLabel ? 132 : 0));
    ctx.font = font(tier.placeSize, 600);
    const cleanTitle = truncate(ctx, titleStr, maxTitleW);
    drawText(ctx, cleanTitle, cardX + tier.cardPadX, row1Y, {
      font: font(tier.placeSize, 600),
      color: '#f8fafc',
    });
    if (tagLabel) {
      const titleW = ctx.measureText(cleanTitle).width;
      drawBorderlessPill(ctx, cardX + tier.cardPadX + titleW + 14, row1Y, tagLabel, tagColor, tagBg, tier.tagSize);
    }

    const subMeta = [
      maskIP(g.ip),
      g.asn,
      g.isWarp ? 'WARP' : '',
      g.isIPv6 ? 'IPv6' : '',
    ]
      .filter(Boolean)
      .join('  ·  ');
    if (subMeta) {
      drawText(ctx, subMeta, cardX + tier.cardPadX, row2Y, {
        font: font(tier.subSize, 400, MONO),
        color: C.slate400,
      });
    }

    if (card.visible.length > 0) {
      ctx.strokeStyle = hasGroupBypass ? 'rgba(248, 113, 113, 0.2)' : 'rgba(148, 163, 184, 0.11)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cardX + tier.cardPadX, curY + tier.headH);
      ctx.lineTo(cardX + cardW - tier.cardPadX, curY + tier.headH);
      ctx.stroke();

      let ry = curY + tier.headH + tier.bodyPadTop;
      card.visible.forEach((row, rIdx) => {
        if (rIdx > 0) ry += tier.catRowGap;
        drawText(ctx, row.label, cardX + tier.cardPadX, ry + tier.lineH / 2, {
          font: font(tier.catSize, row.isBypass ? 500 : 400),
          color: row.isBypass ? C.leak : C.slate500,
        });
        for (const item of row.items) {
          drawText(ctx, item.text, sitesX + item.x, ry + item.lineIdx * tier.lineH + tier.lineH / 2, {
            font: font(tier.siteSize, item.isBypass ? 500 : 400),
            color: item.isBypass ? '#fca5a5' : row.isSecondaryWarn ? C.warn : C.slate200,
          });
        }
        ry += row.lineCount * tier.lineH;
      });
    }

    if (card.hidden.length > 0) {
      const moreTop = curY + card.totalH - tier.moreRowH;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cardX, moreTop);
      ctx.lineTo(cardX + cardW, moreTop);
      ctx.stroke();

      const hiddenPreview = card.hidden
        .slice(0, 3)
        .map((r) => r.label)
        .join(' / ');
      const hiddenSiteCount = card.hidden.reduce((sum, r) => sum + r.rawSiteCount, 0);
      drawText(ctx, `+ ${hiddenPreview} · ${sp.mobileSiteCount(hiddenSiteCount)}`, cardX + cardW / 2, moreTop + tier.moreRowH / 2, {
        font: font(tier.catSize, 400),
        color: C.slate400,
        align: 'center',
      });
    }

    ctx.restore();
    curY += card.totalH + tier.cardGap;
  });

  if (extraBrowserCount > 0 || hasFailedNote) {
    let noteY = curY - tier.cardGap + 20;
    if (extraBrowserCount > 0) {
      drawText(ctx, sp.share.moreExits(extraBrowserCount), cardX + 2, noteY, {
        font: font(14, 400, MONO),
        color: C.slate500,
      });
      noteY += 30;
    }
    if (hasFailedNote) {
      const failedText = `${sp.share.unreachableLabel}: ${data.view.failed
        .slice(0, 6)
        .map((l) => l.label)
        .join(' / ')}${data.view.failed.length > 6 ? ` +${data.view.failed.length - 6}` : ''}`;
      ctx.font = font(14, 400);
      drawText(ctx, truncate(ctx, failedText, cardW), cardX + 2, noteY, {
        font: font(14, 400),
        color: C.slate500,
      });
    }
    curY += extraMetaH;
  }

  if (hasTerminalSection) {
    const divY = curY - tier.cardGap + 21;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cardX, divY);
    ctx.lineTo(cardX + cardW, divY);
    ctx.stroke();

    curY = divY + 21;
    drawText(ctx, `>_ ${sp.terminal}`, cardX, curY + 11, {
      font: font(15, 600, MONO),
      color: C.slate300,
    });
    curY += 28;

    const termBad = terminalIsSplit || badge.aiFailCount > 0;
    const termCardH = 68;
    panel(ctx, cardX, curY, cardW, termCardH, 'rgba(15, 23, 42, 0.72)', 14);
    ctx.save();
    ctx.strokeStyle = termBad
      ? 'rgba(248, 113, 113, 0.42)'
      : terminalSameExit || (hasAIProbes && badge.aiFailCount === 0)
        ? 'rgba(74, 222, 128, 0.36)'
        : 'rgba(148, 163, 184, 0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(cardX, curY, cardW, termCardH, 14);
    ctx.stroke();
    ctx.restore();

    const tHeadMidY = curY + termCardH / 2;
    const tFlag = terminalExitGroup ? countryFlag(terminalExitGroup.countryCode) : '';
    const tPlaceBase = terminalExitGroup
      ? `${tFlag ? `${tFlag} ` : ''}${terminalExitGroup.place}`.trim()
      : sp.terminal;
    const tRelationSuffix =
      terminalExitGroup && terminalSameExit
        ? sp.share.terminalSameSuffix
        : terminalIsSplit
          ? sp.share.terminalSplitSuffix
          : '';
    const tTitle = `${tPlaceBase}${tRelationSuffix}`;
    const routeTag = formatCompactRouteTag(diag?.proxy, locale);
    const tIp = terminalExitGroup?.ip ? maskIP(terminalExitGroup.ip) : '';

    let rightCursor = cardX + cardW - tier.cardPadX;
    if (tIp) {
      ctx.font = font(15, 400, MONO);
      drawText(ctx, tIp, rightCursor, tHeadMidY + 0.5, {
        font: font(15, 400, MONO),
        color: C.slate400,
        align: 'right',
      });
      rightCursor -= ctx.measureText(tIp).width + 16;
    }
    if (routeTag) {
      const routeColor =
        diag?.proxy?.cli_mismatch || (diag?.proxy?.mode === 'direct' && badge.aiFailCount > 0) || termBad
          ? C.leak
          : diag?.proxy?.tun_active
            ? C.sig
            : C.slate300;
      ctx.font = font(14, 500, MONO);
      drawText(ctx, routeTag, rightCursor, tHeadMidY + 0.5, {
        font: font(14, 500, MONO),
        color: routeColor,
        align: 'right',
      });
      rightCursor -= ctx.measureText(routeTag).width + 18;
    }

    ctx.font = font(18, 600);
    const maxTermTitleW = Math.max(180, rightCursor - (cardX + tier.cardPadX));
    drawText(ctx, truncate(ctx, tTitle, maxTermTitleW), cardX + tier.cardPadX, tHeadMidY + 0.5, {
      font: font(18, 600),
      color: terminalIsSplit ? '#fca5a5' : C.slate100,
    });

    if (hasAIProbes) {
      const matY = curY + termCardH + 14;
      panel(ctx, cardX, matY, cardW, aiMatrixH, 'rgba(15, 23, 42, 0.58)', 12);

      const padInnerX = 24;
      const colGap = 28;
      const colW = (cardW - padInnerX * 2 - colGap * 2) / 3;

      if (aiMatrixRows > 1) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cardX + padInnerX, matY + 8 + aiRowH);
        ctx.lineTo(cardX + cardW - padInnerX, matY + 8 + aiRowH);
        ctx.stroke();
      }

      orderedProbes.forEach((item, idx) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const cx0 = cardX + padInnerX + col * (colW + colGap);
        const cyMid = matY + 8 + row * aiRowH + aiRowH / 2;
        const tone = aiProbeTone(item.status);
        const serviceName = tc.diagProbeName[item.id] ?? item.id;
        const readout = formatProbeReadout(item, locale);

        ctx.fillStyle = tone.color;
        ctx.beginPath();
        ctx.arc(cx0 + 4, cyMid, 3.8, 0, Math.PI * 2);
        ctx.fill();

        ctx.font = font(14.5, 500, MONO);
        const readoutW = ctx.measureText(readout).width;
        drawText(ctx, readout, cx0 + colW, cyMid + 0.5, {
          font: font(14.5, 500, MONO),
          color: item.status === 'available' ? C.slate300 : tone.color,
          align: 'right',
        });

        ctx.font = font(15, 500, MONO);
        drawText(ctx, truncate(ctx, serviceName, Math.max(70, colW - readoutW - 22)), cx0 + 16, cyMid + 0.5, {
          font: font(15, 500, MONO),
          color: C.slate200,
        });
      });
    }
  }

  const footY = 1296;
  const footUrl = `detectradar.com${localePath('/split-routing-test/', locale)}`;
  drawText(ctx, footUrl, PX, footY, { font: font(15.5, 500, MONO), color: C.slate400 });
  if (localeCfg.searchFallback) {
    const footUrlW = ctx.measureText(footUrl).width;
    drawText(ctx, ` · ${localeCfg.searchFallback}`, PX + footUrlW + 2, footY + 0.5, {
      font: font(14.5, 400, SANS),
      color: C.slate400,
    });
  }
  drawText(ctx, sp.share.footerNote, PW - PX, footY, {
    font: font(14.5, 400, MONO),
    color: C.slate500,
    align: 'right',
  });

  return toPngBlob(canvas, locale);
}

export async function renderSplitShareCard(data: SplitShareCardInput): Promise<Blob> {
  if (document.fonts?.ready) await document.fonts.ready;
  const locale: Locale = data.locale ?? 'zh-CN';
  if (data.layout === 'portrait') {
    return renderSplitPortraitCard(data, locale);
  }
  return renderSplitLandscapeCard(data, locale);
}
