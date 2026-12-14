import { getMessages, localePath, type Locale } from '../../i18n';
import { canonicalIP, sameIP, sameIPv6Prefix64 } from '../ip';
import { maskIP } from '../ipDisplay';
import type { DNSExit } from '../types';
import type { WebRTCVerdictReason, WebRTCVerdictState } from '../webrtcCheck';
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
} from './canvas';
import {
  drawExitColumn,
  drawFlowDiamondStage,
  drawToolBackground,
  drawToolFooter,
  drawToolHeader,
  drawVerdictBand,
} from './flowStage';

export interface WebRTCShareCardInput {
  time: number;
  verdictState: WebRTCVerdictState;
  verdictTitle: string;
  verdictReason: WebRTCVerdictReason;
  verdictNote: string;
  exit: DNSExit | null;
  exitNetworkName: string;
  exitRegion: string;
  exitTypeLabel: string;
  apiSupported: boolean;
  publicIPs: string[];
  suspectIPs: string[];
  localIPs: { ip: string; scope: string }[];
  mdnsCount: number;
  ipv6Global: string | null;
  locale?: Locale;
}

const WEBRTC_VERDICT_PALETTE: Record<WebRTCVerdictState, { color: string; soft: string; glow: string }> = {
  leaked: { color: C.leak, soft: C.leakSoft, glow: 'rgba(248, 113, 113, 0.16)' },
  clear: { color: C.sig, soft: C.sigSoft, glow: 'rgba(74, 222, 128, 0.14)' },
  unknown: { color: C.unknown, soft: C.unknownSoft, glow: 'rgba(148, 163, 184, 0.12)' },
};

function webrtcUpperCopy(data: WebRTCShareCardInput, locale: Locale): { title: string; sub: string } {
  const fl = getMessages(locale).webrtc.flow;
  switch (data.verdictReason) {
    case 'disabled':
      return { title: fl.titleDisabled, sub: fl.subDisabled };
    case 'no-candidates':
      return { title: fl.titleNoCands, sub: fl.subNoCands };
    case 'mdns-protected':
      return { title: fl.titleMdns, sub: fl.subMdns(data.mdnsCount) };
    case 'local-exposed':
      return {
        title: fl.titleLocal,
        sub: data.localIPs[0] ? fl.subLocalSingle(maskIP(data.localIPs[0].ip)) : fl.subLocalFallback,
      };
    case 'reverse-split': {
      const ip = data.suspectIPs[0] ?? data.publicIPs[0];
      return {
        title: fl.titlePublic,
        sub: ip ? fl.subReverseSplitSingle(maskIP(ip)) : fl.subReverseSplitFallback,
      };
    }
    case 'public-leak': {
      const ip = data.suspectIPs[0] ?? data.publicIPs[0];
      return {
        title: fl.titlePublic,
        sub: ip ? fl.subLeakSingle(maskIP(ip)) : fl.subLeakFallback,
      };
    }
    case 'dual-stack':
      return {
        title: fl.titlePublic,
        sub: fl.subDual(data.publicIPs[0] ? maskIP(data.publicIPs[0]) : undefined),
      };
    case 'same-prefix':
      return {
        title: fl.titleIPv6,
        sub: fl.subPrefix(data.publicIPs[0] ? maskIP(data.publicIPs[0]) : undefined),
      };
    case 'same-network':
      return {
        title: fl.titleSameNet,
        sub: fl.subSameNet(data.publicIPs[0] ? maskIP(data.publicIPs[0]) : undefined),
      };
    case 'assessment-unavailable':
      return {
        title: fl.titlePublic,
        sub: fl.subUnavail(data.publicIPs[0] ? maskIP(data.publicIPs[0]) : undefined),
      };
    case 'missing-exit':
      return {
        title: fl.titlePublic,
        sub: data.publicIPs[0] ? maskIP(data.publicIPs[0]) : fl.subMissingExit,
      };
    case 'matches-exit':
    default:
      return {
        title: fl.titlePublic,
        sub: fl.subMatch(data.publicIPs[0] ? maskIP(data.publicIPs[0]) : undefined),
      };
  }
}

export async function renderWebRTCShareCard(data: WebRTCShareCardInput): Promise<Blob> {
  if (document.fonts?.ready) await document.fonts.ready;
  const locale: Locale = data.locale ?? 'zh-CN';
  const m = getMessages(locale);
  const fl = m.webrtc.flow;
  const pg = m.webrtc.page;
  const sh = m.webrtc.share;

  const canvas = document.createElement('canvas');
  canvas.width = TOOL_W * SCALE;
  canvas.height = TOOL_H * SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SCALE, SCALE);

  drawToolBackground(ctx);
  drawToolHeader(ctx, sh.cardSubtitle, data.time, locale);

  const pal = WEBRTC_VERDICT_PALETTE[data.verdictState];
  const halted = !data.apiSupported || data.verdictReason === 'no-candidates';
  const upperColor = halted ? C.unknown : pal.color;
  const upperTopFill =
    data.verdictState === 'leaked'
      ? '#5c1922'
      : !halted && data.verdictState === 'clear'
        ? '#12402b'
        : '#293548';
  const upperCopy = webrtcUpperCopy(data, locale);

  drawFlowDiamondStage(ctx, TOOL_PAD, 102, TOOL_W - TOOL_PAD * 2, 250, {
    browserLabel: fl.browserNode,
    upperColor,
    upperTopFill,
    upperGlow: halted ? 'rgba(148, 163, 184, 0.12)' : pal.glow,
    upperHalted: halted,
    upperTitle: upperCopy.title,
    upperTitleColor: data.verdictState === 'leaked' ? '#fca5a5' : C.white,
    upperSub: upperCopy.sub,
    upperSubColor: data.verdictState === 'leaked' ? C.leak : C.slate400,
    upperLeftBadge: fl.wireStun,
    upperRightBadge: halted ? fl.wireNoReturn : fl.wireLocalRead,
    lowerExitLabel: data.exit?.ip ? `${data.exitNetworkName} · ${data.exitRegion}` : m.common.unavailable,
    lowerExitIP: data.exit?.ip ? maskIP(data.exit.ip) : '—',
    lowerExitSubSuffix: m.dns.flow.exitSuffix,
    lowerLeftBadge: fl.wireHttps,
    lowerRightBadge: fl.wireApi,
    rightColor: pal.color,
    rightTitle: fl.judgeNode,
    rightSub: data.verdictTitle,
  });

  const cardY = 368;
  const cardW = TOOL_W - TOOL_PAD * 2;
  const cardH = TOOL_H - cardY - TOOL_PAD - 28;
  panel(ctx, TOOL_PAD, cardY, cardW, cardH);
  drawVerdictBand(ctx, cardY, cardW, pal.color, pal.soft, data.verdictTitle, data.verdictNote, locale);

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

  const lx = TOOL_PAD + 28;
  drawExitColumn(ctx, lx, midY, splitX - TOOL_PAD - 56, data.exit, data.exitNetworkName, data.exitRegion, data.exitTypeLabel, locale);

  ctx.strokeStyle = C.line;
  ctx.beginPath();
  ctx.moveTo(lx, midY + 180);
  ctx.lineTo(splitX - 28, midY + 180);
  ctx.stroke();

  const stats: [string, string][] = [
    [sh.statPublic, sh.countUnit(data.publicIPs.length)],
    [sh.statLocal, sh.countUnit(data.localIPs.length)],
    [sh.statMdns, sh.countUnit(data.mdnsCount)],
  ];
  stats.forEach(([label, val], idx) => {
    const sy = midY + 206 + idx * 28;
    drawText(ctx, label, lx, sy, { font: font(13), color: C.slate400 });
    drawText(ctx, val, splitX - 28, sy, { font: font(13, 600, MONO), color: C.slate200, align: 'right' });
  });

  const rx = splitX + 28;
  const rightW = TOOL_PAD + cardW - 28 - rx;
  const suspectSet = new Set(data.suspectIPs.map((ip) => canonicalIP(ip)));
  drawText(ctx, 'WebRTC', rx, midY + 28, { font: font(13, 500), color: C.slate400 });

  const pubShown = data.apiSupported ? Math.min(2, data.publicIPs.length) : 0;
  const r1Y = midY + 66;
  drawText(ctx, pg.publicIPLabel, rx, r1Y, { font: font(14, 500), color: C.slate200 });
  if (!data.apiSupported) {
    ctx.font = font(11.5, 500, MONO);
    const cw = ctx.measureText(pg.disabledBadge).width + 16;
    chip(ctx, rx + rightW - cw, r1Y, pg.disabledBadge, C.slate300, 'rgba(148,163,184,0.08)', C.line);
  } else if (data.publicIPs.length === 0) {
    drawText(ctx, pg.noPublicIP, rx + rightW, r1Y, { font: font(13), color: C.slate400, align: 'right' });
  } else {
    data.publicIPs.slice(0, 2).forEach((ip, idx) => {
      const canon = canonicalIP(ip);
      const iy = r1Y + 28 + idx * 26;
      const isSuspect = suspectSet.has(canon);
      const matchesExit = sameIP(canon, data.exit?.ip);
      const samePrefix = !matchesExit && sameIPv6Prefix64(canon, data.exit?.ip);
      let tx = rx;
      if (isSuspect) {
        dot(ctx, tx + 4, iy, C.leak, 'transparent', 3);
        tx += 14;
      }
      drawText(ctx, maskIP(canon), tx, iy, {
        font: font(14, 500, MONO),
        color: isSuspect ? C.leak : C.slate200,
      });
      const tag = isSuspect
        ? pg.tagDifferent
        : matchesExit
          ? pg.tagMatch
          : samePrefix
            ? pg.tagSamePrefix
            : data.verdictReason === 'dual-stack'
              ? pg.tagSameISP
              : data.verdictReason === 'same-network'
                ? pg.tagSharedExit
                : '';
      if (tag) {
        ctx.font = font(11.5, 500, MONO);
        const tw = ctx.measureText(tag).width + 16;
        chip(
          ctx,
          rx + rightW - tw,
          iy,
          tag,
          isSuspect ? C.leak : C.slate300,
          isSuspect ? C.leakSoft : 'rgba(148,163,184,0.08)',
          isSuspect ? 'rgba(248,113,113,0.35)' : C.line,
        );
      }
    });
  }

  const sep1Y = pubShown > 0 ? r1Y + 28 + (pubShown - 1) * 26 + 20 : r1Y + 34;
  ctx.strokeStyle = C.line;
  ctx.beginPath();
  ctx.moveTo(rx, sep1Y);
  ctx.lineTo(rx + rightW, sep1Y);
  ctx.stroke();

  const localShown = data.apiSupported ? Math.min(2, data.localIPs.length) : 0;
  const r2Y = sep1Y + 26;
  drawText(ctx, pg.localAddrLabel, rx, r2Y, { font: font(14, 500), color: C.slate200 });
  if (!data.apiSupported) {
    drawText(ctx, pg.apiDisabled, rx + rightW, r2Y, { font: font(13), color: C.slate400, align: 'right' });
  } else if (data.localIPs.length === 0 && data.mdnsCount > 0) {
    const label = pg.mdnsHidden;
    ctx.font = font(11.5, 500, MONO);
    const cw = ctx.measureText(label).width + 16;
    chip(ctx, rx + rightW - cw, r2Y, label, C.sig, C.sigSoft, 'rgba(74,222,128,0.35)');
  } else if (data.localIPs.length === 0) {
    drawText(ctx, pg.localNotExposed, rx + rightW, r2Y, { font: font(13), color: C.slate400, align: 'right' });
  } else {
    data.localIPs.slice(0, 2).forEach((item, idx) => {
      const iy = r2Y + 28 + idx * 24;
      drawText(ctx, maskIP(item.ip), rx, iy, { font: font(14, 500, MONO), color: C.slate200 });
      ctx.font = font(11.5, 500, MONO);
      const cw = ctx.measureText(item.scope).width + 16;
      chip(ctx, rx + rightW - cw, iy, item.scope, C.slate300, 'rgba(148,163,184,0.08)', C.line);
    });
  }

  const sep2Y = localShown > 0 ? r2Y + 28 + (localShown - 1) * 24 + 20 : r2Y + 34;
  ctx.strokeStyle = C.line;
  ctx.beginPath();
  ctx.moveTo(rx, sep2Y);
  ctx.lineTo(rx + rightW, sep2Y);
  ctx.stroke();

  const r3Y = sep2Y + 26;
  drawText(ctx, pg.ipv6AddrLabel, rx, r3Y, { font: font(14, 500), color: C.slate200 });
  if (data.ipv6Global) {
    drawText(ctx, maskIP(data.ipv6Global), rx + rightW, r3Y, {
      font: font(14, 500, MONO),
      color: C.slate200,
      align: 'right',
    });
  } else {
    drawText(ctx, data.apiSupported ? pg.ipv6None : sh.ipv6SkippedCard, rx + rightW, r3Y, {
      font: font(13),
      color: C.slate400,
      align: 'right',
    });
  }

  drawToolFooter(ctx, `detectradar.com${localePath('/webrtc-leak-test/', locale)}`, locale);
  return toPngBlob(canvas, locale);
}
