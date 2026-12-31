import { getLocaleConfig, getMessages, localePath, type Locale } from '../../i18n';
import { countryFlag } from '../countryFlag';
import { maskIP } from '../ipDisplay';
import { pickOwn } from '../recordLookup';
import type { SplitGroup, SplitLeaf, SplitView } from '../splitRoute';
import {
  SPLIT_AI_ORDER,
  externalSiteLeaves,
  formatAILatency,
  formatCompactProxyMode,
  isAIProblem,
  isSplitDomesticOnly,
  sortSplitGroups,
} from '../terminalRouteFormat';
import type { AIProbeItem, AIProbeStatus, TerminalDiagnostics, TerminalProxyInfo } from '../types';
import {
  MONO,
  SANS,
  drawBorderlessPill,
  drawCrosshairMark,
  drawText,
  font,
  getSharePalette,
  panel,
  truncate,
} from './canvas';

export { externalSiteLeaves, isSplitDomesticOnly };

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

const SPLIT_CAT_PRIORITY: Record<string, number> = {
  ai: 0, social: 1, community: 2, dev: 3, payment: 4, crypto: 5, prediction: 6, domestic: 7,
};

interface SplitCardContext {
  diag: TerminalDiagnostics | null;
  proxy: TerminalProxyInfo | undefined;
  orderedProbes: AIProbeItem[];
  hasAIProbes: boolean;
  terminalExitGroup: SplitGroup | null;
  hasTerminalSection: boolean;
  nonDomesticBrowserCount: number;
  primaryNonDomKey: string;
  terminalSameExit: boolean;
  terminalIsSplit: boolean;
  sortedGroups: SplitGroup[];
  hasFailedNote: boolean;
  badge: ReturnType<typeof computeStatusBadge>;
}

export function prioritizedSiteLeaves(g: SplitGroup): SplitLeaf[] {
  const normal = externalSiteLeaves(g).sort((a, b) => {
    const pa = a.category ? pickOwn(SPLIT_CAT_PRIORITY, a.category, 9) : 9;
    const pb = b.category ? pickOwn(SPLIT_CAT_PRIORITY, b.category, 9) : 9;
    return pa - pb;
  });
  return [...g.bypassLeaves, ...normal];
}

function getPrimaryNonDomKey(groups: SplitGroup[]): string {
  const nonDom = groups
    .filter((g) => !isSplitDomesticOnly(g) && (externalSiteLeaves(g).length > 0 || g.bypassLeaves.length > 0))
    .sort((a, b) => {
      const diff = externalSiteLeaves(b).length - externalSiteLeaves(a).length;
      return diff !== 0 ? diff : a.key.localeCompare(b.key);
    });
  return nonDom.length > 0 ? nonDom[0].key : '';
}

function formatCompactRouteTag(proxy: TerminalProxyInfo | undefined, locale: Locale): string {
  return formatCompactProxyMode(proxy, locale, { includeTunOff: true, includeFakeIpOnTunAndProxy: true });
}

function aiProbeTone(st: AIProbeStatus): { color: string; failed: boolean } {
  const pal = getSharePalette();
  if (st === 'available') return { color: pal.sig, failed: false };
  if (st === 'geo_blocked' || st === 'tls_error') return { color: pal.warn, failed: true };
  if (isAIProblem(st)) return { color: pal.leak, failed: true };
  return { color: pal.unknown, failed: false };
}

function formatProbeReadout(item: AIProbeItem, locale: Locale): string {
  const tc = getMessages(locale).home.identity.terminalCompare;
  const lat = formatAILatency(item.latency_ms);
  if (item.status === 'available') return lat || tc.aiShortStatus.available;
  const statusMap: Record<string, string> = tc.aiShortStatus;
  const stLabel = pickOwn(statusMap, item.status, item.status);
  return lat && item.status !== 'timeout' && item.status !== 'unreachable' ? `${stLabel} ${lat}` : stLabel;
}

function computeStatusBadge(
  data: SplitShareCardInput,
  locale: Locale,
  orderedProbes: AIProbeItem[],
  terminalIsSplit: boolean,
  nonDomesticBrowserCount: number,
) {
  const pal = getSharePalette();
  const sp = getMessages(locale).split;
  const hasAIProbes = orderedProbes.length > 0;
  const aiAvailableCount = orderedProbes.filter((p) => p.status === 'available').length;
  const aiFailCount = orderedProbes.filter((p) => aiProbeTone(p.status).failed).length;
  const hasBypass = data.view.bypassCount > 0;
  const hasSeverityLeak = terminalIsSplit || aiFailCount > 0 || hasBypass;
  const hasSeverityWarn = !hasSeverityLeak && (Boolean(data.hasDrift) || nonDomesticBrowserCount > 1);

  let text = sp.share.badgeExits(data.view.exitCount);
  let color: string = pal.sig;
  let border: string = pal.sigBorder;
  if (hasAIProbes) {
    const aiTag = `AI ${aiAvailableCount}/${orderedProbes.length}`;
    if (terminalIsSplit || aiFailCount > 0 || hasBypass) {
      text = `${sp.share.badgeExitsShort(data.view.exitCount)} · ${aiTag}`;
      color = pal.leak;
      border = pal.leakBorder;
    } else {
      text = `${nonDomesticBrowserCount <= 1 ? sp.share.badgeUnified : sp.share.badgeExitsShort(data.view.exitCount)} · ${aiTag}`;
    }
  } else if (hasBypass) {
    text = `${sp.share.badgeExitsShort(data.view.exitCount)} · ${sp.h3BypassLabel}`;
    color = pal.leak;
    border = pal.leakBorder;
  } else if (terminalIsSplit) {
    text = sp.share.badgeTerminalSplit(data.view.exitCount);
    color = pal.leak;
    border = pal.leakBorder;
  } else if (hasSeverityWarn) {
    color = pal.warn;
    border = pal.warnBorder;
  } else if (data.view.exitCount === 0) {
    color = pal.unknown;
    border = pal.border;
  }
  return { text, color, bg: pal.panel, border, aiFailCount };
}

export function buildSplitCardContext(data: SplitShareCardInput, locale: Locale): SplitCardContext {
  const diag = data.terminalDiagnostics || null;
  const proxy = diag ? diag.proxy : undefined;
  const rawProbes = diag && diag.ai_probes ? diag.ai_probes : [];
  const probeById = new Map(rawProbes.map((item) => [item.id, item]));
  const orderedProbes = SPLIT_AI_ORDER.map((id) => probeById.get(id)).filter((x): x is AIProbeItem => Boolean(x));
  const terminalMatchedGroup = data.view.groups.find((g) => g.terminalJoined) || null;
  const terminalExitGroup = data.view.terminalGroup || terminalMatchedGroup;
  const nonDomesticBrowserCount = data.view.groups.filter((g) => !isSplitDomesticOnly(g)).length;
  const terminalSameExit = Boolean(terminalMatchedGroup && (nonDomesticBrowserCount === 0 || !isSplitDomesticOnly(terminalMatchedGroup)));
  const terminalIsSplit = Boolean(terminalExitGroup && !terminalSameExit && data.view.groups.length > 0);
  return {
    diag,
    proxy,
    orderedProbes,
    hasAIProbes: orderedProbes.length > 0,
    terminalExitGroup,
    hasTerminalSection: Boolean(terminalExitGroup || diag),
    nonDomesticBrowserCount,
    primaryNonDomKey: getPrimaryNonDomKey(data.view.groups),
    terminalSameExit,
    terminalIsSplit,
    sortedGroups: sortSplitGroups(data.view.groups, false),
    hasFailedNote: data.view.failed.length > 0,
    badge: computeStatusBadge(data, locale, orderedProbes, terminalIsSplit, nonDomesticBrowserCount),
  };
}

export function resolveExitBadge(
  locale: Locale,
  opts: { hasGroupBypass: boolean; domesticOnly: boolean; isSecondarySplit: boolean; nonDomesticBrowserCount: number; siteCount: number },
): { label: string; color: string; bg: string; border: string } {
  const pal = getSharePalette();
  const sp = getMessages(locale).split;
  if (opts.hasGroupBypass) return { label: sp.h3BypassLabel, color: pal.leak, bg: pal.panel, border: pal.leakBorder };
  if (opts.domesticOnly) return { label: sp.share.tagDirect, color: pal.muted, bg: pal.panelAlt, border: pal.border };
  if (opts.isSecondarySplit) return { label: sp.share.tagSplit, color: pal.warn, bg: pal.panel, border: pal.warnBorder };
  if (opts.nonDomesticBrowserCount === 1 && opts.siteCount >= 8) {
    return { label: sp.share.tagUnifiedSites(opts.siteCount), color: pal.sig, bg: pal.panel, border: pal.sigBorder };
  }
  return { label: '', color: pal.muted, bg: pal.panelAlt, border: pal.border };
}

export function drawSplitBrandAndHeader(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  locale: Locale,
  badge: { text: string; color: string; bg: string; border: string },
  sizes: { mark: number; brand: number; sub: number; badge: number },
): void {
  const pal = getSharePalette();
  const sp = getMessages(locale).split;
  const localeCfg = getLocaleConfig(locale);
  drawCrosshairMark(ctx, x + sizes.mark, y, sizes.mark, pal.sig);
  const textX = x + sizes.mark * 2 + 8;
  drawText(ctx, 'DetectRadar', textX, y, { font: font(sizes.brand, 700, MONO), color: pal.strong });
  let afterBrandX = textX + ctx.measureText('DetectRadar').width;
  if (localeCfg.brandTagline) {
    const tag = ` ${localeCfg.brandTagline}`;
    drawText(ctx, tag, afterBrandX + 2, y + 0.5, { font: font(sizes.sub + 1, 500, SANS), color: pal.secondary });
    afterBrandX += ctx.measureText(tag).width + 2;
  }
  drawText(ctx, `· ${sp.share.cardSubtitle}`, afterBrandX + 8, y + 0.5, { font: font(sizes.sub, 500), color: pal.muted });
  ctx.font = font(sizes.badge, 500, MONO);
  const badgeW = Math.ceil(ctx.measureText(badge.text).width + 16);
  drawBorderlessPill(ctx, x + w - badgeW, y, badge.text, badge.color, badge.bg, sizes.badge, MONO, badge.border);
}

export function drawSplitOriginNode(
  ctx: CanvasRenderingContext2D,
  x: number,
  midY: number,
  w: number,
  h: number,
  label: string,
  mono = false,
): void {
  const pal = getSharePalette();
  panel(ctx, x, midY - h / 2, w, h, pal.panel, 8, pal.border);
  drawText(ctx, label, x + w / 2, midY + 0.5, { font: font(mono ? 14 : 15, 600, mono ? MONO : SANS), color: pal.primary, align: 'center' });
}

export function drawTerminalHeaderRow(
  ctx: CanvasRenderingContext2D,
  sc: SplitCardContext,
  locale: Locale,
  box: { x: number; y: number; w: number; h: number; padX: number; titleSize: number; metaSize: number; routeSize: number },
): void {
  const pal = getSharePalette();
  const sp = getMessages(locale).split;
  const midY = box.y + box.h / 2;
  const tg = sc.terminalExitGroup;
  const tFlag = tg ? countryFlag(tg.countryCode) : '';
  const tPlace = tg ? `${tFlag ? `${tFlag} ` : ''}${tg.place}`.trim() : sp.terminal;
  const suffix = tg && sc.terminalSameExit ? sp.share.terminalSameSuffix : sc.terminalIsSplit ? sp.share.terminalSplitSuffix : '';
  const routeTag = formatCompactRouteTag(sc.proxy, locale);
  const tIp = tg && tg.ip ? maskIP(tg.ip) : '';
  const termBad = sc.terminalIsSplit || sc.badge.aiFailCount > 0;

  let rightCursor = box.x + box.w - box.padX;
  if (tIp) {
    ctx.font = font(box.metaSize, 400, MONO);
    drawText(ctx, tIp, rightCursor, midY + 0.5, { font: font(box.metaSize, 400, MONO), color: pal.muted, align: 'right' });
    rightCursor -= ctx.measureText(tIp).width + 14;
  }
  if (routeTag) {
    const badRoute = Boolean((sc.proxy && sc.proxy.cli_mismatch) || (sc.proxy && sc.proxy.mode === 'direct' && sc.badge.aiFailCount > 0) || termBad);
    const routeColor = badRoute ? pal.leak : sc.proxy && sc.proxy.tun_active ? pal.sig : pal.secondary;
    ctx.font = font(box.routeSize, 500, MONO);
    drawText(ctx, routeTag, rightCursor, midY + 0.5, { font: font(box.routeSize, 500, MONO), color: routeColor, align: 'right' });
    rightCursor -= ctx.measureText(routeTag).width + 16;
  }
  ctx.font = font(box.titleSize, 600);
  drawText(ctx, truncate(ctx, `${tPlace}${suffix}`, Math.max(140, rightCursor - (box.x + box.padX))), box.x + box.padX, midY + 0.5, {
    font: font(box.titleSize, 600),
    color: sc.terminalIsSplit ? pal.leak : pal.strong,
  });
}

export function drawAIProbeMatrix(
  ctx: CanvasRenderingContext2D,
  probes: AIProbeItem[],
  locale: Locale,
  opts: { x: number; y: number; w: number; h: number; rowH: number; padX: number; colGap: number; radius: number; padTop: number; readoutSize: number; nameSize: number; dotR: number },
): void {
  const pal = getSharePalette();
  const tc = getMessages(locale).home.identity.terminalCompare;
  const probeNames: Record<string, string> = tc.diagProbeName;
  const rows = Math.ceil(probes.length / 3);
  panel(ctx, opts.x, opts.y, opts.w, opts.h, pal.panelAlt, opts.radius, pal.line);
  const colW = (opts.w - opts.padX * 2 - opts.colGap * 2) / 3;
  if (rows > 1) {
    ctx.strokeStyle = pal.lineSubtle;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(opts.x + opts.padX, opts.y + opts.padTop + opts.rowH);
    ctx.lineTo(opts.x + opts.w - opts.padX, opts.y + opts.padTop + opts.rowH);
    ctx.stroke();
  }
  probes.forEach((item, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const cx0 = opts.x + opts.padX + col * (colW + opts.colGap);
    const cyMid = opts.y + opts.padTop + row * opts.rowH + opts.rowH / 2;
    const tone = aiProbeTone(item.status);
    const serviceName = pickOwn(probeNames, item.id, item.id);
    const readout = formatProbeReadout(item, locale);
    ctx.fillStyle = tone.color;
    ctx.beginPath();
    ctx.arc(cx0 + opts.dotR, cyMid, opts.dotR, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = font(opts.readoutSize, 500, MONO);
    const readoutW = ctx.measureText(readout).width;
    drawText(ctx, readout, cx0 + colW, cyMid + 0.5, { font: font(opts.readoutSize, 500, MONO), color: item.status === 'available' ? pal.secondary : tone.color, align: 'right' });
    ctx.font = font(opts.nameSize, 500, MONO);
    drawText(ctx, truncate(ctx, serviceName, Math.max(60, colW - readoutW - 18)), cx0 + opts.dotR * 2 + 7, cyMid + 0.5, { font: font(opts.nameSize, 500, MONO), color: pal.primary });
  });
}

export function drawSplitFooter(ctx: CanvasRenderingContext2D, x: number, footY: number, w: number, locale: Locale, urlSize: number, subSize: number, noteSize: number): void {
  const pal = getSharePalette();
  const sp = getMessages(locale).split;
  const localeCfg = getLocaleConfig(locale);
  const footUrl = `detectradar.com${localePath('/split-routing-test/', locale)}`;
  drawText(ctx, footUrl, x, footY, { font: font(urlSize, 500, MONO), color: pal.secondary });
  if (localeCfg.searchFallback) {
    const footUrlW = ctx.measureText(footUrl).width;
    drawText(ctx, ` · ${localeCfg.searchFallback}`, x + footUrlW + 2, footY + 0.5, { font: font(subSize, 400, SANS), color: pal.muted });
  }
  drawText(ctx, sp.share.footerNote, x + w, footY, { font: font(noteSize, 400, MONO), color: pal.dim, align: 'right' });
}
