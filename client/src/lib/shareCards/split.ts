import { getLocaleConfig, getMessages, localePath, type Locale } from '../../i18n';
import { countryFlag } from '../countryFlag';
import { maskIP } from '../ipDisplay';
import type { SplitGroup, SplitLeaf, SplitView } from '../splitRoute';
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
  payment: 2,
  dev: 3,
  community: 4,
  crypto: 5,
  prediction: 6,
  domestic: 7,
};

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

function isSplitDomesticOnly(g: SplitGroup): boolean {
  if (g.bypassLeaves.length > 0) return false;
  const siteLeaves = g.leaves.filter((l) => l.kind === 'site');
  return siteLeaves.length > 0 && siteLeaves.every((l) => l.category === 'domestic');
}

function prioritizedSiteLeaves(g: SplitGroup): SplitLeaf[] {
  const normal = g.leaves
    .filter((l) => l.kind === 'site')
    .sort((a, b) => (SPLIT_CAT_PRIORITY[a.category ?? 'domestic'] ?? 9) - (SPLIT_CAT_PRIORITY[b.category ?? 'domestic'] ?? 9));
  return [...g.bypassLeaves, ...normal];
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

export async function renderSplitShareCard(data: SplitShareCardInput): Promise<Blob> {
  if (document.fonts?.ready) await document.fonts.ready;
  const locale: Locale = data.locale ?? 'zh-CN';
  const m = getMessages(locale);
  const sp = m.split;
  const tc = m.home.identity.terminalCompare;

  const diag = data.terminalDiagnostics ?? null;
  const rawProbes = diag?.ai_probes ?? [];
  const probeById = new Map(rawProbes.map((item) => [item.id, item]));
  const orderedProbes = SPLIT_AI_ORDER.map((id) => probeById.get(id)).filter((x): x is AIProbeItem => Boolean(x));
  const hasAIProbes = orderedProbes.length > 0;
  const aiAvailableCount = orderedProbes.filter((p) => p.status === 'available').length;
  const aiFailCount = orderedProbes.filter((p) => aiProbeTone(p.status).failed).length;

  const terminalMatchedGroup = data.view.groups.find((g) => g.terminalJoined) ?? null;
  const terminalExitGroup = data.view.terminalGroup ?? terminalMatchedGroup;
  const hasTerminalSection = Boolean(terminalExitGroup || diag);
  const hasSelfExit = data.view.groups.some((g) => g.isSelf);
  const terminalSameExit = Boolean(terminalMatchedGroup && (terminalMatchedGroup.isSelf || !hasSelfExit));
  const terminalIsSplit = Boolean(terminalExitGroup && !terminalSameExit && data.view.groups.length > 0);

  const maxBrowserGroups = hasTerminalSection ? 4 : 5;
  const visibleGroups = data.view.groups.slice(0, maxBrowserGroups);
  const extraBrowserCount = Math.max(0, data.view.groups.length - visibleGroups.length);
  const hasFailedNote = data.view.failed.length > 0;

  const SW = 1200;
  const SPAD_X = 52;
  const SPAD_TOP = 38;
  const SPAD_BOT = 32;
  const topBlockH = data.hasDrift && data.subline ? 104 : 84;
  const branchHeadH = 42;
  const branchGap = 14;
  const branchHeights = visibleGroups.map((g) => (prioritizedSiteLeaves(g).length > 0 ? branchHeadH + 34 : branchHeadH));
  const browserBandH = Math.max(
    64,
    branchHeights.reduce((acc, h) => acc + h, 0) + Math.max(0, visibleGroups.length - 1) * branchGap,
  );
  const extraMetaH = (extraBrowserCount > 0 ? 22 : 0) + (hasFailedNote ? 22 : 0);
  const dividerH = hasTerminalSection ? 34 : 0;
  const aiMatrixRows = hasAIProbes ? Math.ceil(orderedProbes.length / 3) : 0;
  const aiMatrixH = hasAIProbes ? aiMatrixRows * 38 + 14 : 0;
  const termBandH = hasTerminalSection ? branchHeadH + (hasAIProbes ? 10 + aiMatrixH : 0) : 0;
  const footerH = 44;

  const topologyTotalH = browserBandH + extraMetaH + dividerH + termBandH;
  const contentH = topBlockH + 22 + topologyTotalH + 24 + footerH;
  const SH = Math.max(675, SPAD_TOP + contentH + SPAD_BOT);
  const middleTop = SPAD_TOP + topBlockH;
  const middleBot = SH - SPAD_BOT - footerH;
  const browserStartY = middleTop + Math.max(22, Math.floor((middleBot - middleTop - topologyTotalH) / 2));

  const canvas = document.createElement('canvas');
  canvas.width = SW * SCALE;
  canvas.height = SH * SCALE;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(SCALE, SCALE);

  drawDeepSpaceGrid(ctx, SW, SH);

  const nonDomesticBrowserCount = data.view.groups.filter((g) => !isSplitDomesticOnly(g)).length;
  const hasBypass = data.view.bypassCount > 0;
  const hasSeverityLeak = terminalIsSplit || aiFailCount > 0 || hasBypass;
  const hasSeverityWarn = !hasSeverityLeak && (Boolean(data.hasDrift) || nonDomesticBrowserCount > 1);
  const glowRgb = hasSeverityLeak ? '248, 113, 113' : hasSeverityWarn ? '251, 191, 36' : '74, 222, 128';
  const glow = ctx.createRadialGradient(SW * 0.86, SH * 0.12, 0, SW * 0.86, SH * 0.12, 620);
  glow.addColorStop(0, `rgba(${glowRgb}, 0.11)`);
  glow.addColorStop(1, `rgba(${glowRgb}, 0)`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, SW, SH);

  const localeCfg = getLocaleConfig(locale);
  const headerY = SPAD_TOP + 10;
  drawCrosshairMark(ctx, SPAD_X + 9, headerY, 9, C.radar);
  drawText(ctx, 'Detect', SPAD_X + 26, headerY, { font: font(19, 700, MONO), color: C.white });
  const detectW = ctx.measureText('Detect').width;
  drawText(ctx, 'Radar', SPAD_X + 26 + detectW, headerY, { font: font(19, 700, MONO), color: C.radar });
  const radarW = ctx.measureText('Radar').width;
  let afterBrandX = SPAD_X + 26 + detectW + radarW;
  if (localeCfg.brandTagline) {
    const tag = ` ${localeCfg.brandTagline}`;
    drawText(ctx, tag, afterBrandX + 2, headerY + 0.5, { font: font(15.5, 500, SANS), color: C.slate200 });
    afterBrandX += ctx.measureText(tag).width + 2;
  }
  drawText(ctx, `· ${sp.share.cardSubtitle}`, afterBrandX + 8, headerY + 0.5, {
    font: font(14.5, 500),
    color: C.slate400,
  });

  let statusBadgeText = sp.share.badgeExits(data.view.exitCount);
  let statusBadgeColor: string = C.sig;
  let statusBadgeSoft: string = C.sigSoft;
  if (hasAIProbes) {
    const aiTag = `AI ${aiAvailableCount}/${orderedProbes.length}`;
    if (terminalIsSplit || aiFailCount > 0 || hasBypass) {
      statusBadgeText = `${sp.share.badgeExitsShort(data.view.exitCount)} · ${aiTag}`;
      statusBadgeColor = C.leak;
      statusBadgeSoft = C.leakSoft;
    } else {
      statusBadgeText = `${nonDomesticBrowserCount <= 1 ? sp.share.badgeUnified : sp.share.badgeExitsShort(data.view.exitCount)} · ${aiTag}`;
    }
  } else if (hasBypass) {
    statusBadgeText = `${sp.share.badgeExitsShort(data.view.exitCount)} · ${sp.h3BypassLabel}`;
    statusBadgeColor = C.leak;
    statusBadgeSoft = C.leakSoft;
  } else if (terminalIsSplit) {
    statusBadgeText = sp.share.badgeTerminalSplit(data.view.exitCount);
    statusBadgeColor = C.leak;
    statusBadgeSoft = C.leakSoft;
  } else if (hasSeverityWarn) {
    statusBadgeColor = C.warn;
    statusBadgeSoft = C.warnSoft;
  } else if (data.view.exitCount === 0) {
    statusBadgeColor = C.unknown;
    statusBadgeSoft = C.unknownSoft;
  }

  ctx.font = font(12.5, 500, MONO);
  const badgeW = Math.ceil(ctx.measureText(statusBadgeText).width + 18);
  drawBorderlessPill(ctx, SW - SPAD_X - badgeW, headerY, statusBadgeText, statusBadgeColor, statusBadgeSoft, 12.5, MONO);

  const headlineY = headerY + 42;
  ctx.font = font(27, 700);
  drawText(ctx, truncate(ctx, data.headline, SW - SPAD_X * 2), SPAD_X, headlineY, {
    font: font(27, 700),
    color: C.white,
  });
  if (data.hasDrift && data.subline) {
    ctx.font = font(13.5, 400);
    drawText(ctx, truncate(ctx, data.subline, SW - SPAD_X * 2), SPAD_X, headlineY + 28, {
      font: font(13.5, 400),
      color: C.slate400,
    });
  }

  const originX = SPAD_X;
  const originW = 122;
  const originH = 38;
  const trunkX = originX + originW + 34;
  const branchX = trunkX + 38;
  const branchW = SW - SPAD_X - branchX;

  const browserOriginMidY = browserStartY + browserBandH / 2;

  panel(ctx, originX, browserOriginMidY - originH / 2, originW, originH, 'rgba(15, 23, 42, 0.72)', 8);
  ctx.save();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.20)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(originX, browserOriginMidY - originH / 2, originW, originH, 8);
  ctx.stroke();
  ctx.restore();
  drawText(ctx, sp.browser, originX + originW / 2, browserOriginMidY + 0.5, {
    font: font(14, 600),
    color: C.slate200,
    align: 'center',
  });

  let curY = browserStartY;
  visibleGroups.forEach((g, idx) => {
    const bh = branchHeights[idx];
    const headMidY = curY + branchHeadH / 2;
    const domesticOnly = isSplitDomesticOnly(g);
    const hasGroupBypass = g.bypassLeaves.length > 0;
    const isSecondarySplit = !domesticOnly && hasSelfExit && !g.isSelf;

    const wireColor = hasGroupBypass
      ? 'rgba(248, 113, 113, 0.78)'
      : isSecondarySplit
        ? 'rgba(251, 191, 36, 0.72)'
        : 'rgba(148, 163, 184, 0.36)';
    drawRoundedOrthoWire(ctx, originX + originW + 5, browserOriginMidY, branchX - 7, headMidY, trunkX, wireColor, false);

    ctx.save();
    if (domesticOnly) ctx.globalAlpha = 0.76;

    panel(ctx, branchX, curY, branchW, branchHeadH, 'rgba(21, 31, 48, 0.72)', 8);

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

    ctx.font = font(13, 400, MONO);
    const rightMetaW = ctx.measureText(metaRight).width;
    drawText(ctx, metaRight, branchX + branchW - 15, headMidY + 0.5, {
      font: font(13, 400, MONO),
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

    const reservedRight = rightMetaW + 36 + (tagLabel ? 96 : 0);
    ctx.font = font(14.5, 600);
    const cleanTitle = truncate(ctx, titleStr, Math.max(120, branchW - reservedRight));
    drawText(ctx, cleanTitle, branchX + 15, headMidY + 0.5, {
      font: font(14.5, 600),
      color: C.slate100,
    });
    if (tagLabel) {
      const titleW = ctx.measureText(cleanTitle).width;
      drawBorderlessPill(ctx, branchX + 15 + titleW + 10, headMidY, tagLabel, tagColor, tagBg, 11.5);
    }

    if (siteLeaves.length > 0) {
      let px = branchX + 2;
      const py = curY + branchHeadH + 19;
      const maxPillRight = branchX + branchW - 44;
      let shown = 0;

      for (const leaf of siteLeaves) {
        const isBypassLeaf = Boolean(leaf.h3Bypass);
        const highlightWarn = !isBypassLeaf && isSecondarySplit && leaf.category === 'ai';
        const pillLabel = isBypassLeaf ? `${leaf.label} · HTTP/3` : leaf.label;
        ctx.font = font(12.5, isBypassLeaf || highlightWarn ? 500 : 400);
        const pw = Math.ceil(ctx.measureText(pillLabel).width + 18);
        if (shown > 0 && px + pw > maxPillRight) break;

        ctx.fillStyle = isBypassLeaf
          ? C.leakSoft
          : highlightWarn
            ? C.warnSoft
            : 'rgba(148, 163, 184, 0.07)';
        ctx.beginPath();
        ctx.roundRect(px, py - 12, pw, 24, 6);
        ctx.fill();
        if (!isBypassLeaf && !highlightWarn) {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        drawText(ctx, pillLabel, px + 9, py + 0.5, {
          font: font(12.5, isBypassLeaf || highlightWarn ? 500 : 400),
          color: isBypassLeaf ? C.leak : highlightWarn ? C.warn : C.slate300,
        });
        px += pw + 7;
        shown++;
      }

      const rem = siteLeaves.length - shown;
      if (rem > 0) {
        drawText(ctx, `+${rem}`, px + 3, py + 0.5, {
          font: font(12, 500, MONO),
          color: C.slate500,
        });
      }
    }

    ctx.restore();
    curY += bh + branchGap;
  });

  let noteY = browserStartY + browserBandH + 14;
  if (extraBrowserCount > 0) {
    drawText(
      ctx,
      sp.share.moreExits(extraBrowserCount),
      branchX + 2,
      noteY,
      { font: font(12, 400, MONO), color: C.slate500 },
    );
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
    const divY = browserStartY + browserBandH + extraMetaH + 17;
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(SPAD_X, divY);
    ctx.lineTo(SW - SPAD_X, divY);
    ctx.stroke();

    const termTopY = divY + 17;
    const termHeadMidY = termTopY + branchHeadH / 2;
    const termOriginMidY = termTopY + termBandH / 2;

    panel(ctx, originX, termOriginMidY - originH / 2, originW, originH, 'rgba(15, 23, 42, 0.72)', 8);
    ctx.save();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.20)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(originX, termOriginMidY - originH / 2, originW, originH, 8);
    ctx.stroke();
    ctx.restore();
    drawText(ctx, `>_ ${sp.terminal}`, originX + originW / 2, termOriginMidY + 0.5, {
      font: font(13.5, 600, MONO),
      color: C.slate200,
      align: 'center',
    });

    const termBad = terminalIsSplit || aiFailCount > 0;
    const termWireColor = termBad
      ? 'rgba(248, 113, 113, 0.78)'
      : terminalSameExit || (hasAIProbes && aiFailCount === 0)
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

    panel(ctx, branchX, termTopY, branchW, branchHeadH, 'rgba(21, 31, 48, 0.72)', 8);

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

    let rightCursor = branchX + branchW - 15;
    if (tIp) {
      ctx.font = font(13, 400, MONO);
      drawText(ctx, tIp, rightCursor, termHeadMidY + 0.5, {
        font: font(13, 400, MONO),
        color: C.slate400,
        align: 'right',
      });
      rightCursor -= ctx.measureText(tIp).width + 14;
    }
    if (routeTag) {
      const routeColor =
        diag?.proxy?.cli_mismatch || (diag?.proxy?.mode === 'direct' && aiFailCount > 0) || termBad
          ? C.leak
          : diag?.proxy?.tun_active
            ? C.sig
            : C.slate300;
      ctx.font = font(12.5, 500, MONO);
      drawText(ctx, routeTag, rightCursor, termHeadMidY + 0.5, {
        font: font(12.5, 500, MONO),
        color: routeColor,
        align: 'right',
      });
      rightCursor -= ctx.measureText(routeTag).width + 16;
    }

    ctx.font = font(14.5, 600);
    const maxTermTitleW = Math.max(140, rightCursor - (branchX + 15));
    drawText(ctx, truncate(ctx, tTitle, maxTermTitleW), branchX + 15, termHeadMidY + 0.5, {
      font: font(14.5, 600),
      color: terminalIsSplit ? '#fca5a5' : C.slate100,
    });

    if (hasAIProbes) {
      const matY = termTopY + branchHeadH + 10;
      panel(ctx, branchX, matY, branchW, aiMatrixH, 'rgba(15, 23, 42, 0.56)', 8);

      const padInnerX = 18;
      const colGap = 24;
      const colW = (branchW - padInnerX * 2 - colGap * 2) / 3;
      const rowH = 38;

      if (aiMatrixRows > 1) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(branchX + padInnerX, matY + 7 + rowH);
        ctx.lineTo(branchX + branchW - padInnerX, matY + 7 + rowH);
        ctx.stroke();
      }

      orderedProbes.forEach((item, idx) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const cx0 = branchX + padInnerX + col * (colW + colGap);
        const cyMid = matY + 7 + row * rowH + rowH / 2;
        const tone = aiProbeTone(item.status);
        const serviceName = tc.diagProbeName[item.id] ?? item.id;
        const readout = formatProbeReadout(item, locale);

        ctx.fillStyle = tone.color;
        ctx.beginPath();
        ctx.arc(cx0 + 3, cyMid, 3.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.font = font(12.5, 500, MONO);
        const readoutW = ctx.measureText(readout).width;
        drawText(ctx, readout, cx0 + colW, cyMid + 0.5, {
          font: font(12.5, 500, MONO),
          color: item.status === 'available' ? C.slate300 : tone.color,
          align: 'right',
        });

        ctx.font = font(13, 500, MONO);
        drawText(ctx, truncate(ctx, serviceName, Math.max(60, colW - readoutW - 18)), cx0 + 13, cyMid + 0.5, {
          font: font(13, 500, MONO),
          color: C.slate200,
        });
      });
    }
  }

  const footY = SH - SPAD_BOT - 6;
  const footUrl = `detectradar.com${localePath('/split-routing-test/', locale)}`;
  const footNote = sp.share.footerNote;
  drawText(ctx, footUrl, SPAD_X, footY, { font: font(13.5, 500, MONO), color: C.slate400 });
  if (localeCfg.searchFallback) {
    const footUrlW = ctx.measureText(footUrl).width;
    drawText(ctx, ` · ${localeCfg.searchFallback}`, SPAD_X + footUrlW + 2, footY + 0.5, {
      font: font(13, 400, SANS),
      color: C.slate400,
    });
  }
  drawText(ctx, footNote, SW - SPAD_X, footY, { font: font(12.5, 400, MONO), color: C.slate500, align: 'right' });

  return toPngBlob(canvas, locale);
}
