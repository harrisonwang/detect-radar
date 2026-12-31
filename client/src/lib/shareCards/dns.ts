import { getMessages, joinList, localePath, type Locale } from '../../i18n';
import { maskIP } from '../ipDisplay';
import type { DNSExit } from '../types';
import {
  MONO,
  SCALE,
  TOOL_PAD,
  TOOL_W,
  chip,
  dot,
  drawText,
  font,
  getSharePalette,
  panel,
  toPngBlob,
  truncate,
} from './canvas';
import {
  drawExitColumn,
  drawFlowDiamondStage,
  drawToolBackground,
  drawToolFooter,
  drawToolHeader,
  drawVerdictBand,
} from './flowStage';

interface DNSShareProviderRow {
  name: string;
  regions: string;
  type?: 'public' | 'access' | 'hosting';
  suspect: boolean;
}

interface DNSShareCardInput {
  time: number;
  verdictState: 'suspected' | 'clear' | 'unknown' | 'unobserved';
  verdictTitle: string;
  note: string;
  exit: DNSExit | null;
  exitNetworkName: string;
  exitRegion: string;
  exitTypeLabel: string;
  providers: DNSShareProviderRow[];
  resolverCount: number;
  ecsLeakSubnet?: string;
  locale?: Locale;
}

function exitColumnHeight(exit: DNSExit | null, exitTypeLabel: string): number {
  if (!exit?.ip) return 114;
  if (exitTypeLabel || exit.asn) return 184;
  return 148;
}

export async function renderDNSShareCard(data: DNSShareCardInput): Promise<Blob> {
  if (document.fonts?.ready) await document.fonts.ready;
  const pal = getSharePalette();
  const locale: Locale = data.locale ?? 'zh-CN';
  const m = getMessages(locale);
  const fl = m.dns.flow;
  const pg = m.dns.page;
  const sh = m.dns.share;

  const shown = data.providers.slice(0, 4);
  const hasMore = data.providers.length > shown.length;
  const rightNeededH =
    shown.length === 0
      ? 114
      : hasMore
        ? 72 + (shown.length - 1) * 46 + 34 + 28
        : 72 + (shown.length - 1) * 46 + 38;
  const cardY = 368;
  const cardW = TOOL_W - TOOL_PAD * 2;
  const lowerH = Math.max(exitColumnHeight(data.exit, data.exitTypeLabel), rightNeededH);
  const cardH = 102 + lowerH;
  const canvasH = cardY + cardH + TOOL_PAD + 28;

  const canvas = document.createElement('canvas');
  canvas.width = TOOL_W * SCALE;
  canvas.height = canvasH * SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SCALE, SCALE);

  drawToolBackground(ctx, canvasH);
  drawToolHeader(ctx, sh.cardSubtitle, data.time, locale);

  const verdictStyle =
    data.verdictState === 'suspected'
      ? { color: pal.leak, soft: pal.leakSoft, top: pal.stage3d.topLeak }
      : data.verdictState === 'clear'
        ? { color: pal.sig, soft: pal.sigSoft, top: pal.stage3d.topSig }
        : { color: pal.unknown, soft: pal.unknownSoft, top: pal.stage3d.topNeutral };

  const unobserved = data.verdictState === 'unobserved';
  const resNames =
    data.verdictState === 'suspected'
      ? data.providers.filter((p) => p.suspect).map((p) => p.name)
      : data.providers.map((p) => p.name);
  const resUnique = [...new Set((resNames.length ? resNames : data.providers.map((p) => p.name)).filter(Boolean))];
  const topNames = joinList(resUnique.slice(0, 2), locale);
  const upperTitle = unobserved
    ? fl.resolverUnobserved
    : resUnique.length
      ? resUnique.length > 2
        ? fl.moreProviders(topNames)
        : topNames
      : fl.resolverUnknown;
  const isEcsLeak = data.verdictState === 'suspected' && Boolean(data.ecsLeakSubnet);
  const maskedEcs = (() => {
    const raw = data.ecsLeakSubnet ?? '';
    if (!raw) return '';
    const slash = raw.indexOf('/');
    return slash > 0 ? `${maskIP(raw.slice(0, slash))}${raw.slice(slash)}` : maskIP(raw);
  })();
  const upperSub =
    data.verdictState === 'suspected'
      ? isEcsLeak
        ? fl.subSuspectedEcs
        : fl.subSuspected
      : data.verdictState === 'clear'
        ? fl.subClearCount(data.resolverCount)
        : unobserved
          ? fl.subUnobserved
          : pg.addressCount(data.resolverCount);

  drawFlowDiamondStage(ctx, TOOL_PAD, 102, TOOL_W - TOOL_PAD * 2, 250, {
    browserLabel: fl.browserNode,
    upperColor: verdictStyle.color,
    upperTopFill: verdictStyle.top,
    upperGlow: verdictStyle.soft,
    upperHalted: unobserved,
    upperTitle,
    upperSub,
    upperLeftBadge: fl.wireDns,
    upperRightBadge: unobserved ? fl.wireNoCapture : isEcsLeak ? fl.wireAuthEcs(maskedEcs) : fl.wireAuth,
    lowerExitLabel: data.exit?.ip ? `${data.exitNetworkName} · ${data.exitRegion}` : m.common.unavailable,
    lowerExitIP: data.exit?.ip ? maskIP(data.exit.ip) : '—',
    lowerExitSubSuffix: fl.exitSuffix,
    lowerLeftBadge: fl.wireHttps,
    lowerRightBadge: fl.wireApi,
    rightColor: verdictStyle.color,
    rightTitle: fl.authorityNode,
    rightSub: data.verdictTitle,
  });

  panel(ctx, TOOL_PAD, cardY, cardW, cardH);
  drawVerdictBand(ctx, cardY, cardW, verdictStyle.color, verdictStyle.soft, data.verdictTitle, data.note, locale);

  const midY = cardY + 102;
  const splitX = TOOL_PAD + 420;
  ctx.strokeStyle = pal.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(TOOL_PAD, midY);
  ctx.lineTo(TOOL_PAD + cardW, midY);
  ctx.moveTo(splitX, midY);
  ctx.lineTo(splitX, cardY + cardH);
  ctx.stroke();

  drawExitColumn(ctx, TOOL_PAD + 28, midY, splitX - TOOL_PAD - 56, data.exit, data.exitNetworkName, data.exitRegion, data.exitTypeLabel, locale);

  const rx = splitX + 28;
  const rightW = TOOL_PAD + cardW - 28 - rx;
  drawText(ctx, 'DNS', rx, midY + 28, { font: font(13, 500), color: pal.muted });
  drawText(ctx, pg.addressCount(data.resolverCount), rx + rightW, midY + 28, {
    font: font(12.5, 400, MONO),
    color: pal.muted,
    align: 'right',
  });

  if (shown.length === 0) {
    drawText(ctx, sh.noRecords, rx, midY + 72, { font: font(14), color: pal.muted });
  } else {
    shown.forEach((p, idx) => {
      const rowY = midY + 72 + idx * 46;
      if (idx > 0) {
        ctx.strokeStyle = pal.lineSubtle;
        ctx.beginPath();
        ctx.moveTo(rx, rowY - 23);
        ctx.lineTo(rx + rightW, rowY - 23);
        ctx.stroke();
      }
      let nx = rx;
      if (p.suspect) {
        dot(ctx, nx + 4, rowY, pal.leak, 'transparent', 3);
        nx += 14;
      }
      const tag = p.type === 'public' ? pg.tagPublic : p.type === 'access' ? pg.tagAccess : '';
      ctx.font = font(11.5, 500, MONO);
      const tagW = tag ? ctx.measureText(tag).width + 24 : 0;
      ctx.font = font(15, 600);
      const nameStr = truncate(ctx, p.name, rightW - (nx - rx) - tagW - 96);
      drawText(ctx, nameStr, nx, rowY, { font: font(15, 600), color: pal.primary });
      const nw = ctx.measureText(nameStr).width;
      if (p.regions) {
        ctx.font = font(13);
        const regMaxW = Math.max(40, rightW - (nx - rx) - nw - tagW - 18);
        drawText(ctx, truncate(ctx, p.regions, regMaxW), nx + nw + 10, rowY, { font: font(13), color: pal.muted });
      }
      if (tag) {
        ctx.font = font(11.5, 500, MONO);
        const cw = ctx.measureText(tag).width + 16;
        chip(ctx, rx + rightW - cw, rowY, tag, p.suspect ? pal.leak : pal.secondary, pal.panel, p.suspect ? pal.leakBorder : pal.border);
      }
    });
    if (hasMore) {
      const moreY = midY + 72 + (shown.length - 1) * 46 + 34;
      drawText(ctx, sh.moreProviders(data.providers.length - shown.length), rx, moreY, {
        font: font(12),
        color: pal.dim,
      });
    }
  }

  drawToolFooter(ctx, `detectradar.com${localePath('/dns-leak-test/', locale)}`, locale, canvasH);
  return toPngBlob(canvas, locale);
}
