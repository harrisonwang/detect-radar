import { getMessages, joinList, localePath, type Locale } from '../../i18n';
import { maskIP } from '../ipDisplay';
import type { DNSExit } from '../types';
import {
  C,
  MONO,
  SCALE,
  TOOL_H,
  TOOL_PAD,
  TOOL_W,
  chip,
  dot,
  drawText,
  font,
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

export interface DNSShareProviderRow {
  name: string;
  regions: string;
  type?: 'public' | 'access' | 'hosting';
  suspect: boolean;
}

export interface DNSShareCardInput {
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

const DNS_VERDICT_PALETTE: Record<DNSShareCardInput['verdictState'], { color: string; soft: string; glow: string }> = {
  suspected: { color: C.leak, soft: C.leakSoft, glow: 'rgba(248, 113, 113, 0.16)' },
  clear: { color: C.sig, soft: C.sigSoft, glow: 'rgba(74, 222, 128, 0.14)' },
  unknown: { color: C.unknown, soft: C.unknownSoft, glow: 'rgba(148, 163, 184, 0.12)' },
  unobserved: { color: C.unknown, soft: C.unknownSoft, glow: 'rgba(148, 163, 184, 0.12)' },
};

export async function renderDNSShareCard(data: DNSShareCardInput): Promise<Blob> {
  if (document.fonts?.ready) await document.fonts.ready;
  const locale: Locale = data.locale ?? 'zh-CN';
  const m = getMessages(locale);
  const fl = m.dns.flow;
  const pg = m.dns.page;
  const sh = m.dns.share;

  const canvas = document.createElement('canvas');
  canvas.width = TOOL_W * SCALE;
  canvas.height = TOOL_H * SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SCALE, SCALE);

  drawToolBackground(ctx);
  drawToolHeader(ctx, sh.cardSubtitle, data.time, locale);

  const pal = DNS_VERDICT_PALETTE[data.verdictState];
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
    upperColor: pal.color,
    upperTopFill: data.verdictState === 'suspected' ? '#5c1922' : data.verdictState === 'clear' ? '#12402b' : '#293548',
    upperGlow: pal.glow,
    upperHalted: unobserved,
    upperTitle,
    upperTitleColor: data.verdictState === 'suspected' ? '#fca5a5' : C.white,
    upperSub,
    upperSubColor: data.verdictState === 'suspected' ? C.leak : C.slate400,
    upperLeftBadge: fl.wireDns,
    upperRightBadge: unobserved ? fl.wireNoCapture : isEcsLeak ? fl.wireAuthEcs(maskedEcs) : fl.wireAuth,
    lowerExitLabel: data.exit?.ip ? `${data.exitNetworkName} · ${data.exitRegion}` : m.common.unavailable,
    lowerExitIP: data.exit?.ip ? maskIP(data.exit.ip) : '—',
    lowerExitSubSuffix: fl.exitSuffix,
    lowerLeftBadge: fl.wireHttps,
    lowerRightBadge: fl.wireApi,
    rightColor: pal.color,
    rightTitle: fl.authorityNode,
    rightSub: data.verdictTitle,
  });

  const cardY = 368;
  const cardW = TOOL_W - TOOL_PAD * 2;
  const cardH = TOOL_H - cardY - TOOL_PAD - 28;
  panel(ctx, TOOL_PAD, cardY, cardW, cardH);
  drawVerdictBand(ctx, cardY, cardW, pal.color, pal.soft, data.verdictTitle, data.note, locale);

  const midY = cardY + 102;
  const splitX = TOOL_PAD + 420;
  ctx.strokeStyle = C.line;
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
  drawText(ctx, 'DNS', rx, midY + 28, { font: font(13, 500), color: C.slate400 });
  drawText(ctx, pg.addressCount(data.resolverCount), rx + rightW, midY + 28, {
    font: font(12.5, 400, MONO),
    color: C.slate400,
    align: 'right',
  });

  if (data.providers.length === 0) {
    drawText(ctx, sh.noRecords, rx, midY + 72, { font: font(14), color: C.slate400 });
  } else {
    const shown = data.providers.slice(0, 4);
    shown.forEach((p, idx) => {
      const rowY = midY + 72 + idx * 46;
      if (idx > 0) {
        ctx.strokeStyle = 'rgba(255,255,255,0.05)';
        ctx.beginPath();
        ctx.moveTo(rx, rowY - 23);
        ctx.lineTo(rx + rightW, rowY - 23);
        ctx.stroke();
      }
      let nx = rx;
      if (p.suspect) {
        dot(ctx, nx + 4, rowY, C.leak, 'transparent', 3);
        nx += 14;
      }
      const tag = p.type === 'public' ? pg.tagPublic : p.type === 'access' ? pg.tagAccess : '';
      ctx.font = font(11.5, 500, MONO);
      const tagW = tag ? ctx.measureText(tag).width + 24 : 0;
      ctx.font = font(15, 600);
      const nameStr = truncate(ctx, p.name, rightW - (nx - rx) - tagW - 96);
      drawText(ctx, nameStr, nx, rowY, { font: font(15, 600), color: p.suspect ? C.leak : C.slate200 });
      const nw = ctx.measureText(nameStr).width;
      if (p.regions) {
        ctx.font = font(13);
        const regMaxW = Math.max(40, rightW - (nx - rx) - nw - tagW - 18);
        drawText(ctx, truncate(ctx, p.regions, regMaxW), nx + nw + 10, rowY, { font: font(13), color: C.slate400 });
      }
      if (tag) {
        ctx.font = font(11.5, 500, MONO);
        const cw = ctx.measureText(tag).width + 16;
        chip(ctx, rx + rightW - cw, rowY, tag, C.slate300, 'rgba(148,163,184,0.08)', C.line);
      }
    });
    if (data.providers.length > shown.length) {
      drawText(ctx, sh.moreProviders(data.providers.length - shown.length), rx, cardY + cardH - 18, {
        font: font(12),
        color: C.slate500,
      });
    }
  }

  drawToolFooter(ctx, `detectradar.com${localePath('/dns-leak-test/', locale)}`, locale);
  return toPngBlob(canvas, locale);
}
