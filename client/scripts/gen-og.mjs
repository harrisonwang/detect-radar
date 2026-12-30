#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { buildIpOgPages } from './og-ip-graphic.mjs';

const execFileAsync = promisify(execFile);
const clientDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(clientDir, 'public');
const CHROME =
  process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const BRAND_SVG = `<svg viewBox="0 0 576 512" aria-hidden="true"><path fill="#4ADE80" d="M288-16c17.7 0 32 14.3 32 32l0 18.3c98.1 14 175.7 91.6 189.7 189.7l18.3 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-18.3 0c-14 98.1-91.6 175.7-189.7 189.7l0 18.3c0 17.7-14.3 32-32 32s-32-14.3-32-32l0-18.3C157.9 463.7 80.3 386.1 66.3 288L48 288c-17.7 0-32-14.3-32-32s14.3-32 32-32l18.3 0C80.3 125.9 157.9 48.3 256 34.3L256 16c0-17.7 14.3-32 32-32zM131.2 288c12.7 62.7 62.1 112.1 124.8 124.8l0-12.8c0-17.7 14.3-32 32-32s32 14.3 32 32l0 12.8c62.7-12.7 112.1-62.1 124.8-124.8L432 288c-17.7 0-32-14.3-32-32s14.3-32 32-32l12.8 0C432.1 161.3 382.7 111.9 320 99.2l0 12.8c0 17.7-14.3 32-32 32s-32-14.3-32-32l0-12.8C193.3 111.9 143.9 161.3 131.2 224l12.8 0c17.7 0 32 14.3 32 32s-14.3 32-32 32l-12.8 0zM288 208a48 48 0 1 1 0 96 48 48 0 1 1 0-96z"/></svg>`;

function pillW(label, minW = 64) {
  let w = 24;
  for (const ch of label) {
    w += /[\u3000-\u9fff]/.test(ch) ? 14 : 8.2;
  }
  return Math.max(minW, Math.ceil(w));
}

function renderScannerOgGraphic({ grade, gradeColor, title, subHtml, quadrants, blips }) {
  const cx = 152;
  const cy = 136;
  const rOuter = 108;
  const rMiddle = 74;
  const rInner = 42;
  const blipsSvg = blips
    .map((b) => {
      const isHint = b.ring === 'outer_hint';
      const dotSvg = isHint
        ? `<circle cx="${b.dx}" cy="${b.dy}" r="3.9" fill="rgba(56,189,248,0.16)" stroke="#38bdf8" stroke-width="1.5" />`
        : `<circle cx="${b.dx}" cy="${b.dy}" r="7.6" fill="${b.color}" fill-opacity="0.22" /><circle cx="${b.dx}" cy="${b.dy}" r="4.1" fill="${b.color}" />`;
      return `
        <line x1="${b.lx1}" y1="${b.ly1}" x2="${b.lx2}" y2="${b.ly2}" stroke="${b.tick}" stroke-width="1" stroke-linecap="round" />
        ${dotSvg}
        <rect x="${b.px}" y="${b.py}" width="${b.pw}" height="21" rx="4" fill="rgba(16,25,42,0.92)" stroke="${b.border}" stroke-width="0.9" />
        <text x="${b.px + b.pw / 2}" y="${b.py + 14.3}" text-anchor="middle" fill="${b.textColor}" font-size="11" font-weight="600">${b.label}</text>`;
    })
    .join('');

  return `
    <div class="right scanner-wrap">
      <div class="scanner-card">
        <div class="sc-head">
          <span class="sc-grade" style="color:${gradeColor}">${grade}</span>
          <div class="sc-meta">
            <div class="sc-title">${title}</div>
            <div class="sc-sub">${subHtml}</div>
          </div>
        </div>
        <svg viewBox="0 0 304 272" width="380" height="340" style="display:block;margin:4px auto 0;overflow:visible">
          <text x="6" y="21" text-anchor="start" fill="#64748b" font-size="11.5" font-weight="500">${quadrants.TL}</text>
          <text x="298" y="21" text-anchor="end" fill="#64748b" font-size="11.5" font-weight="500">${quadrants.TR}</text>
          <text x="6" y="261" text-anchor="start" fill="#64748b" font-size="11.5" font-weight="500">${quadrants.BL}</text>
          <text x="298" y="261" text-anchor="end" fill="#64748b" font-size="11.5" font-weight="500">${quadrants.BR}</text>
          <circle cx="${cx}" cy="${cy}" r="${rOuter}" fill="#0b1220" fill-opacity="0.58" stroke="#1e2d42" stroke-width="1.2" />
          <circle cx="${cx}" cy="${cy}" r="${rMiddle}" fill="none" stroke="#192638" stroke-width="1" stroke-dasharray="2.2 3" />
          <circle cx="${cx}" cy="${cy}" r="${rInner}" fill="none" stroke="#1e2d42" stroke-width="1" />
          <line x1="${cx - rOuter}" y1="${cy}" x2="${cx + rOuter}" y2="${cy}" stroke="#1a273a" stroke-width="1" />
          <line x1="${cx}" y1="${cy - rOuter}" x2="${cx}" y2="${cy + rOuter}" stroke="#1a273a" stroke-width="1" />
          <line x1="${cx - 4.5}" y1="${cy}" x2="${cx + 4.5}" y2="${cy}" stroke="#334155" stroke-width="1.1" />
          <line x1="${cx}" y1="${cy - 4.5}" x2="${cx}" y2="${cy + 4.5}" stroke="#334155" stroke-width="1.1" />
          <circle cx="${cx}" cy="${cy}" r="2.1" fill="#334155" />
          ${blipsSvg}
        </svg>
      </div>
    </div>`;
}

function renderDiamondFlowOgGraphic({
  id,
  accent,
  accentSoft,
  accentTitleColor,
  accentSubColor,
  topGrad,
  browserLabel,
  upperTitle,
  upperSub,
  upperSubMono,
  lowerTitle,
  lowerSub,
  lowerSubMono,
  judgeLabel,
  verdictLabel,
  wireUL,
  wireUR,
  wireLL,
  wireLR,
}) {
  const ulW = pillW(wireUL, 76);
  const urW = pillW(wireUR, 76);
  const llW = pillW(wireLL, 68);
  const lrW = pillW(wireLR, 60);
  const p = `ogf-${id}`;
  const monoAttr = `font-family="ui-monospace, Menlo, monospace"`;
  return `
    <div class="right flow-wrap">
      <div class="flow-card">
        <svg viewBox="0 -16 760 460" width="484" height="293" preserveAspectRatio="xMidYMid meet" style="display:block;width:100%;height:293px">
          <defs>
            <pattern id="${p}-iso" width="40" height="23.09" patternUnits="userSpaceOnUse">
              <path d="M 20 0 L 40 11.545 L 20 23.09 L 0 11.545 Z" fill="none" stroke="rgba(148,163,184,0.09)" stroke-width="0.9" />
            </pattern>
            <linearGradient id="${p}-top" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="#334155" />
              <stop offset="100%" stop-color="#1e293b" />
            </linearGradient>
            <linearGradient id="${p}-top-sig" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="#14532d" />
              <stop offset="100%" stop-color="#0f2922" />
            </linearGradient>
            <linearGradient id="${p}-top-leak" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="#7f1d1d" />
              <stop offset="100%" stop-color="#3b1116" />
            </linearGradient>
            <linearGradient id="${p}-left" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stop-color="#1e293b" />
              <stop offset="100%" stop-color="#0f172a" />
            </linearGradient>
            <linearGradient id="${p}-right" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stop-color="#0f172a" />
              <stop offset="100%" stop-color="#060c1a" />
            </linearGradient>
            <linearGradient id="${p}-screen" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="#0f2942" />
              <stop offset="100%" stop-color="#091526" />
            </linearGradient>
          </defs>
          <rect x="-20" y="-80" width="800" height="600" fill="#030917" />
          <rect x="-20" y="-80" width="800" height="600" fill="url(#${p}-iso)" />

          <path d="M 100 214 L 208 114 L 372 114 L 536 114 L 642 214" fill="none" stroke="${accent}" stroke-width="2.8" stroke-opacity="0.86" />
          <path d="M 100 214 L 208 314 L 372 314 L 536 314 L 642 214" fill="none" stroke="#4ade80" stroke-width="2.8" stroke-opacity="0.84" />

          <g transform="translate(242, 162)">
            <rect x="${-ulW / 2}" y="-13" width="${ulW}" height="26" rx="13" fill="#050d1d" stroke="${accent}" stroke-opacity="0.45" stroke-width="1.2" />
            <text x="0" y="4.5" text-anchor="middle" fill="#cbd5e1" font-size="13.5" ${monoAttr}>${wireUL}</text>
          </g>
          <g transform="translate(500, 162)">
            <rect x="${-urW / 2}" y="-13" width="${urW}" height="26" rx="13" fill="#050d1d" stroke="rgba(148,163,184,0.32)" stroke-width="1.2" />
            <text x="0" y="4.5" text-anchor="middle" fill="#cbd5e1" font-size="13.5" ${monoAttr}>${wireUR}</text>
          </g>
          <g transform="translate(242, 266)">
            <rect x="${-llW / 2}" y="-13" width="${llW}" height="26" rx="13" fill="#050d1d" stroke="rgba(74,222,128,0.45)" stroke-width="1.2" />
            <text x="0" y="4.5" text-anchor="middle" fill="#86efac" font-size="13.5" ${monoAttr}>${wireLL}</text>
          </g>
          <g transform="translate(500, 266)">
            <rect x="${-lrW / 2}" y="-13" width="${lrW}" height="26" rx="13" fill="#050d1d" stroke="rgba(74,222,128,0.35)" stroke-width="1.2" />
            <text x="0" y="4.5" text-anchor="middle" fill="#86efac" font-size="13.5" ${monoAttr}>${wireLR}</text>
          </g>

          <g transform="translate(100, 214)">
            <ellipse cx="0" cy="20" rx="34" ry="12" fill="rgba(0,0,0,0.48)" />
            <polygon points="-27,7 0,-7 29,7 2,21" fill="url(#${p}-top)" stroke="#475569" stroke-width="1" />
            <polygon points="-27,7 2,21 2,25 -27,11" fill="url(#${p}-left)" stroke="#334155" stroke-width="0.9" />
            <polygon points="2,21 29,7 29,11 2,25" fill="url(#${p}-right)" stroke="#1e293b" stroke-width="0.9" />
            <polygon points="-15,7 0,0 15,7 0,14" fill="rgba(15,23,42,0.72)" />
            <polygon points="-27,7 -27,-23 0,-36 0,-7" fill="#0f172a" stroke="#64748b" stroke-width="1" />
            <polygon points="-24,4 -24,-19 -3,-29 -3,-7" fill="url(#${p}-screen)" />
            <line x1="-20" y1="-13" x2="-8" y2="-19" stroke="#4ade80" stroke-width="1.6" stroke-linecap="round" />
            <line x1="-20" y1="-8" x2="-11" y2="-13" stroke="#94a3b8" stroke-width="1.3" stroke-linecap="round" opacity="0.65" />
            <text x="0" y="48" text-anchor="middle" fill="#e2e8f0" font-size="17" font-weight="600">${browserLabel}</text>
          </g>

          <g transform="translate(372, 114)">
            <ellipse cx="0" cy="22" rx="34" ry="12" fill="${accentSoft}" />
            <polygon points="0,-27 25,-14 0,-2 -25,-14" fill="url(#${p}-${topGrad})" stroke="${accent}" stroke-width="1.1" stroke-opacity="0.88" />
            <polygon points="-25,-14 0,-2 0,20 -25,8" fill="url(#${p}-left)" stroke="${accent}" stroke-opacity="0.35" stroke-width="0.95" />
            <polygon points="0,-2 25,-14 25,8 0,20" fill="url(#${p}-right)" stroke="${accent}" stroke-opacity="0.25" stroke-width="0.95" />
            <line x1="0" y1="-14" x2="0" y2="-32" stroke="${accent}" stroke-width="1.8" stroke-linecap="round" />
            <circle cx="0" cy="-33" r="3.2" fill="${accent}" />
            <path d="M -11 -27 A 13 6 0 0 1 11 -27" fill="none" stroke="${accent}" stroke-width="1.3" opacity="0.68" />
            <circle cx="-12" cy="4" r="2.2" fill="${accent}" />
            <text x="0" y="-66" text-anchor="middle" fill="${accentTitleColor}" font-size="18.5" font-weight="600">${upperTitle}</text>
            <text x="0" y="-44" text-anchor="middle" fill="${accentSubColor}" font-size="15" ${upperSubMono ? monoAttr : ''}>${upperSub}</text>
          </g>

          <g transform="translate(372, 314)">
            <ellipse cx="0" cy="22" rx="32" ry="11" fill="rgba(74,222,128,0.16)" />
            <polygon points="0,-31 24,-20 0,-9 -24,-20" fill="url(#${p}-top-sig)" stroke="#4ade80" stroke-width="1.05" stroke-opacity="0.82" />
            <polygon points="-24,-20 0,-9 0,20 -24,9" fill="url(#${p}-left)" stroke="#334155" stroke-width="0.95" />
            <polygon points="0,-9 24,-20 24,9 0,20" fill="url(#${p}-right)" stroke="#1e293b" stroke-width="0.95" />
            <line x1="-18" y1="-11" x2="-4" y2="-4" stroke="#4ade80" stroke-width="2" stroke-linecap="round" />
            <line x1="-18" y1="-2" x2="-4" y2="5" stroke="#38bdf8" stroke-width="1.6" stroke-linecap="round" opacity="0.6" />
            <line x1="-18" y1="7" x2="-4" y2="14" stroke="#64748b" stroke-width="1.6" stroke-linecap="round" opacity="0.55" />
            <text x="0" y="48" text-anchor="middle" fill="#f8fafc" font-size="18" font-weight="600">${lowerTitle}</text>
            <text x="0" y="70" text-anchor="middle" fill="#94a3b8" font-size="15" ${lowerSubMono ? monoAttr : ''}>${lowerSub}</text>
          </g>

          <g transform="translate(642, 214)">
            <ellipse cx="0" cy="22" rx="34" ry="12" fill="rgba(0,0,0,0.52)" />
            <ellipse cx="0" cy="16" rx="44" ry="18" fill="none" stroke="${accent}" stroke-width="1.6" opacity="0.65" />
            <ellipse cx="0" cy="16" rx="32" ry="13" fill="none" stroke="${accent}" stroke-width="1.3" opacity="0.85" />
            <polygon points="0,-11 27,2 0,16 -27,2" fill="url(#${p}-top)" stroke="${accent}" stroke-width="1.05" stroke-opacity="0.78" />
            <polygon points="-27,2 0,16 0,23 -27,9" fill="url(#${p}-left)" stroke="#334155" stroke-width="0.9" />
            <polygon points="0,16 27,2 27,9 0,23" fill="url(#${p}-right)" stroke="#1e293b" stroke-width="0.9" />
            <circle cx="0" cy="-9" r="12.5" fill="#040d1d" stroke="${accent}" stroke-width="1.6" />
            <circle cx="0" cy="-9" r="5" fill="${accent}" />
            <path d="M 0 -25 V -18 M 0 0 V 7 M -16 -9 H -9 M 9 -9 H 16" stroke="${accent}" stroke-width="1.7" stroke-linecap="round" />
            <text x="0" y="52" text-anchor="middle" fill="#f8fafc" font-size="16.5" font-weight="600" paint-order="stroke" stroke="#030917" stroke-width="5" stroke-linejoin="round">${judgeLabel}</text>
            <text x="0" y="74" text-anchor="middle" fill="${accent}" font-size="16" font-weight="700" paint-order="stroke" stroke="#030917" stroke-width="4" stroke-linejoin="round">${verdictLabel}</text>
          </g>
        </svg>
      </div>
    </div>`;
}

function orthoWire(x0, y0, x1, y1, midX) {
  const dy = y1 - y0;
  if (Math.abs(dy) < 2) {
    return `M ${x0} ${y0} L ${x1} ${y1}`;
  }
  const r = 6;
  const sy = dy > 0 ? 1 : -1;
  return `M ${x0} ${y0} L ${midX - r} ${y0} Q ${midX} ${y0} ${midX} ${y0 + sy * r} L ${midX} ${y1 - sy * r} Q ${midX} ${y1} ${midX + r} ${y1} L ${x1} ${y1}`;
}

function arrowHead(x1, y1) {
  return `M ${x1 - 5} ${y1 - 3.5} L ${x1} ${y1} L ${x1 - 5} ${y1 + 3.5}`;
}

function renderSplitTreeOgGraphic({ browserLabel, terminalLabel, branches, terminal }) {
  const browserRows = branches
    .map(
      (b) => `
        <div class="st-branch">
          <div class="st-head">
            <span class="st-flag">${b.flag}</span>
            <span class="st-place">${b.place}</span>
            <span class="st-ip">${b.ip}</span>
            <span class="st-lat">${b.lat}</span>
          </div>
          <div class="st-sites">${b.sites.map((s) => `<span class="st-pill">${s}</span>`).join('')}</div>
        </div>`,
    )
    .join('');

  const originX = 134;
  const targetX = 169;
  const midX = 152;
  const browserY = 132;
  const branchYs = [44, 132, 220];
  const termY = 322;

  const wiresSvg = branchYs
    .map(
      (y) => `
      <path d="${orthoWire(originX, browserY, targetX, y, midX)}" />
      <path d="${arrowHead(targetX, y)}" />`,
    )
    .join('');

  return `
    <div class="right split-wrap">
      <div class="st-card">
        <svg class="st-wires" viewBox="0 0 496 392" width="496" height="392" fill="none">
          <g stroke="rgba(148,163,184,0.44)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            ${wiresSvg}
            <path d="M ${originX} ${termY} L ${targetX} ${termY}" />
            <path d="${arrowHead(targetX, termY)}" />
          </g>
        </svg>
        <div class="st-grid">
          <div class="st-origin-browser">
            <div class="st-origin-pill">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="8" cy="8" r="5.8"/><path d="M2.4 8h11.2M8 2.2c1.7 1.6 1.7 10 0 11.6M8 2.2c-1.7 1.6-1.7 10 0 11.6"/></svg>
              <span>${browserLabel}</span>
            </div>
          </div>
          <div class="st-branches">${browserRows}</div>
          <div class="st-divider"></div>
          <div class="st-origin-term">
            <div class="st-origin-pill">
              <span class="st-prompt">&gt;_</span>
              <span>${terminalLabel}</span>
            </div>
          </div>
          <div class="st-branch st-branch-term">
            <div class="st-head">
              <span class="st-flag">${terminal.flag}</span>
              <span class="st-place">${terminal.place}</span>
              <span class="st-ip">${terminal.ip}</span>
              <span class="st-tag">${terminal.tag}</span>
            </div>
            <div class="st-sites">${terminal.sites.map((s) => `<span class="st-pill">${s}</span>`).join('')}</div>
          </div>
        </div>
      </div>
    </div>`;
}

function renderMacOSPreviewGraphic({ dataUri, alt }) {
  return `
    <div class="right macos-wrap">
      <div class="macos-frame">
        <img src="${dataUri}" alt="${alt}" />
      </div>
    </div>`;
}

function renderCardStandardSvgOgGraphic({
  badgeText,
  badgeWidth,
  ip,
  labelLoc,
  loc,
  labelOrg,
  org,
  labelRadar,
  radarPct,
  labelMtu,
  mtuVal,
  footerLeft,
  footerRight,
  embedLabel,
  embedLine,
}) {
  const width = 460;
  const height = 184;
  const badgeX = width - 20 - badgeWidth;
  const barW = 96;
  const fillW = +(barW * (radarPct / 100)).toFixed(1);
  const sans = `-apple-system,BlinkMacSystemFont,'PingFang SC','Segoe UI',sans-serif`;
  const mono = `ui-monospace,SFMono-Regular,Menlo,Consolas,monospace`;

  return `
    <div class="right card-wrap">
      <div class="ca-stack">
        <div class="ca-svg-frame">
          <svg xmlns="http://www.w3.org/2000/svg" width="460" height="184" viewBox="0 0 ${width} ${height}" style="display:block;width:100%;height:auto">
            <defs>
              <linearGradient id="og-card-bg" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stop-color="#0b1222" />
                <stop offset="100%" stop-color="#070d1b" />
              </linearGradient>
            </defs>
            <rect x="0.5" y="0.5" width="459" height="183" rx="14" fill="url(#og-card-bg)" stroke="#1e293b" />
            <g transform="translate(20,16)">
              <circle cx="8" cy="8" r="6.5" fill="none" stroke="#4ade80" stroke-width="1.4" />
              <circle cx="8" cy="8" r="2.2" fill="#4ade80" />
              <line x1="8" y1="0" x2="8" y2="3" stroke="#4ade80" stroke-width="1.3" />
              <line x1="8" y1="13" x2="8" y2="16" stroke="#4ade80" stroke-width="1.3" />
              <line x1="0" y1="8" x2="3" y2="8" stroke="#4ade80" stroke-width="1.3" />
              <line x1="13" y1="8" x2="16" y2="8" stroke="#4ade80" stroke-width="1.3" />
            </g>
            <text x="44" y="29" fill="#f8fafc" font-family="${mono}" font-size="13" font-weight="700">Detect<tspan fill="#4ade80">Radar</tspan></text>
            <rect x="${badgeX}" y="13" width="${badgeWidth}" height="22" rx="11" fill="#0f1a2e" stroke="#1e2f4a" />
            <circle cx="${badgeX + 11}" cy="24" r="3.5" fill="#4ade80" />
            <text x="${badgeX + 20}" y="28" fill="#e2e8f0" font-family="${sans}" font-size="11" font-weight="600">${badgeText}</text>
            <text x="20" y="65" fill="#f8fafc" font-family="${mono}" font-size="19" font-weight="700">${ip}</text>
            <text x="20" y="86" fill="#64748b" font-family="${sans}" font-size="11">${labelLoc}: <tspan fill="#e2e8f0" font-weight="500">${loc}</tspan></text>
            <text x="20" y="104" fill="#64748b" font-family="${sans}" font-size="11">${labelOrg}: <tspan fill="#e2e8f0" font-weight="500">${org}</tspan></text>
            <rect x="20" y="114" width="420" height="36" rx="8" fill="#0f1a2e" stroke="#1e2f4a" />
            <text x="32" y="129" fill="#94a3b8" font-family="${sans}" font-size="10.5">${labelRadar}</text>
            <rect x="32" y="136" width="${barW}" height="5" rx="2.5" fill="#1e293b" />
            <rect x="32" y="136" width="${fillW}" height="5" rx="2.5" fill="#4ade80" />
            <text x="136" y="142" fill="#f8fafc" font-family="${mono}" font-size="11.5" font-weight="600">${radarPct.toFixed(1)}%</text>
            <text x="428" y="129" text-anchor="end" fill="#94a3b8" font-family="${sans}" font-size="10.5">${labelMtu}</text>
            <text x="428" y="143" text-anchor="end" fill="#f8fafc" font-family="${mono}" font-size="11.5" font-weight="600">${mtuVal}</text>
            <line x1="20" y1="159" x2="440" y2="159" stroke="#1e2f4a" stroke-width="1" />
            <text x="20" y="174" fill="#64748b" font-family="${sans}" font-size="10.5">${footerLeft}</text>
            <text x="440" y="174" text-anchor="end" fill="#4ade80" font-family="${mono}" font-size="10.5" font-weight="600">${footerRight}</text>
          </svg>
        </div>
        <div class="ca-api">
          <div class="ca-api-ep">${embedLabel}</div>
          <pre>${embedLine}</pre>
        </div>
      </div>
    </div>`;
}

function renderPanelsOgGraphic({ title, badge, lines, clients }) {
  const rowsHtml = lines
    .map(
      (row) => `
      <div class="pn-row">
        <span class="pn-k">${row.k}</span>
        <span class="pn-v${row.alert ? ' is-alert' : ''}">${row.v}</span>
      </div>`,
    )
    .join('');
  const clientsHtml = clients
    .map(
      (c) => `
      <div class="pn-client">
        <strong>${c.name}</strong>
        <span>${c.ext}</span>
      </div>`,
    )
    .join('');

  return `
    <div class="right panels-wrap">
      <div class="pn-stack">
        <div class="pn-card">
          <div class="pn-head">
            <span class="pn-dot"></span>
            <span class="pn-title">${title}</span>
            <span class="pn-badge">${badge}</span>
          </div>
          <div class="pn-body">${rowsHtml}</div>
        </div>
        <div class="pn-clients">${clientsHtml}</div>
      </div>
    </div>`;
}

function renderDevelopersOgGraphic({ cmdLine, jsonLines, pills }) {
  const pillsHtml = pills.map((p) => `<span class="dev-pill">${p}</span>`).join('');
  return `
    <div class="right dev-wrap">
      <div class="dev-card">
        <div class="dev-bar">
          <span class="dev-dots"><i></i><i></i><i></i></span>
          <span class="dev-cmd">${cmdLine}</span>
        </div>
        <pre class="dev-pre">${jsonLines.join('\n')}</pre>
        <div class="dev-foot">${pillsHtml}</div>
      </div>
    </div>`;
}

function renderAboutIndexGraphic({ items }) {
  const rowsHtml = items
    .map(
      (item, idx) => `
      <div class="ab-row">
        <span class="ab-num">0${idx + 1}</span>
        <div class="ab-body">
          <div class="ab-title">${item.title}</div>
          <div class="ab-desc">${item.desc}</div>
        </div>
      </div>`,
    )
    .join('');

  return `
    <div class="right about-wrap">
      <div class="ab-card">${rowsHtml}</div>
    </div>`;
}

const ZH_FOOT = ['搜「检测雷达 测IP」', '免费免注册'];
const EN_FOOT = ['Free', 'No signup', 'Open source'];

function buildPages(macosZhDataUri, macosEnDataUri) {
  return [
    ...buildIpOgPages(ZH_FOOT, EN_FOOT),
    {
      file: 'og-default.png',
      lang: 'zh-CN',
      h1: '<em>IP 纯净度</em>与<br/>网络环境检测',
      sub: '一键测住宅 / 机房 IP、黑名单、<br/>三项网络泄露与浏览器环境',
      rightHtml: renderScannerOgGraphic({
        grade: 'B',
        gradeColor: '#fbbf24',
        title: '微瑕',
        subHtml: '雷达扫到 <b style="color:#fbbf24">2</b> 个异常点 · <b style="color:#38bdf8">1</b> 项提示',
        quadrants: { TL: '泄露检测', TR: 'IP 信誉', BL: '出口与连接', BR: '浏览器环境' },
        blips: [
          {
            ring: 'middle',
            dx: 126,
            dy: 205,
            lx1: 126,
            ly1: 210,
            lx2: 126,
            ly2: 220,
            px: 94,
            py: 220,
            pw: 64,
            label: '数据中心',
            color: '#fbbf24',
            tick: 'rgba(251,191,36,0.55)',
            border: 'rgba(251,191,36,0.38)',
            textColor: '#fde68a',
          },
          {
            ring: 'outer_hint',
            dx: 62,
            dy: 184,
            lx1: 62,
            ly1: 179,
            lx2: 62,
            ly2: 165,
            px: 28,
            py: 144,
            pw: 68,
            label: '疑似 VPN',
            color: '#38bdf8',
            tick: 'rgba(56,189,248,0.48)',
            border: 'rgba(56,189,248,0.34)',
            textColor: '#bae6fd',
          },
          {
            ring: 'middle',
            dx: 210,
            dy: 182,
            lx1: 210,
            ly1: 177,
            lx2: 210,
            ly2: 163,
            px: 172,
            py: 142,
            pw: 76,
            label: '时区 / 语言',
            color: '#fbbf24',
            tick: 'rgba(251,191,36,0.55)',
            border: 'rgba(251,191,36,0.38)',
            textColor: '#fde68a',
          },
        ],
      }),
      domain: 'detectradar.com',
      footItems: ZH_FOOT,
    },
    {
      file: 'og-default-en.png',
      h1: 'IP Purity &amp;<br/><em>Network</em> Check',
      sub: 'Check residential vs. datacenter IP, blocklists,<br/>network leaks, and browser setup in one click.',
      rightHtml: renderScannerOgGraphic({
        grade: 'B',
        gradeColor: '#fbbf24',
        title: 'Minor Issues',
        subHtml: '<b style="color:#fbbf24">2</b> anomalies · <b style="color:#38bdf8">1</b> hint',
        quadrants: { TL: 'Leaks', TR: 'IP Reputation', BL: 'Exit &amp; Link', BR: 'Browser' },
        blips: [
          {
            ring: 'middle',
            dx: 126,
            dy: 205,
            lx1: 126,
            ly1: 210,
            lx2: 126,
            ly2: 220,
            px: 86,
            py: 220,
            pw: 80,
            label: 'Datacenter',
            color: '#fbbf24',
            tick: 'rgba(251,191,36,0.55)',
            border: 'rgba(251,191,36,0.38)',
            textColor: '#fde68a',
          },
          {
            ring: 'outer_hint',
            dx: 62,
            dy: 184,
            lx1: 62,
            ly1: 179,
            lx2: 62,
            ly2: 165,
            px: 18,
            py: 144,
            pw: 88,
            label: 'Proxy / VPN',
            color: '#38bdf8',
            tick: 'rgba(56,189,248,0.48)',
            border: 'rgba(56,189,248,0.34)',
            textColor: '#bae6fd',
          },
          {
            ring: 'middle',
            dx: 210,
            dy: 182,
            lx1: 210,
            ly1: 177,
            lx2: 210,
            ly2: 163,
            px: 172,
            py: 142,
            pw: 76,
            label: 'TZ / Lang',
            color: '#fbbf24',
            tick: 'rgba(251,191,36,0.55)',
            border: 'rgba(251,191,36,0.38)',
            textColor: '#fde68a',
          },
        ],
      }),
      domain: 'detectradar.com/en/',
      footItems: EN_FOOT,
    },
    {
      file: 'og-dns.png',
      lang: 'zh-CN',
      h1: '<em>DNS</em> 泄露检测',
      sub: '看看你的域名解析有没有绕开代理、<br/>走回本地宽带',
      rightHtml: renderDiamondFlowOgGraphic({
        id: 'dns-zh',
        accent: '#f87171',
        accentSoft: 'rgba(248,113,113,0.18)',
        accentTitleColor: '#fca5a5',
        accentSubColor: '#f87171',
        topGrad: 'top-leak',
        browserLabel: '你的浏览器',
        upperTitle: '本地宽带 DNS',
        upperSub: '绕开代理直连解析',
        upperSubMono: false,
        lowerTitle: '代理网页出口',
        lowerSub: '当前访问出口 IP',
        lowerSubMono: false,
        judgeLabel: '比对结果',
        verdictLabel: '泄露',
        wireUL: 'DNS 查询',
        wireUR: '解析来源',
        wireLL: 'HTTPS',
        wireLR: '出口 IP',
      }),
      domain: 'detectradar.com/dns-leak-test/',
      footItems: ZH_FOOT,
    },
    {
      file: 'og-dns-en.png',
      h1: '<em>DNS</em> Leak Test',
      sub: 'See which DNS servers handle your lookups<br/>and catch local ISP bypass leaks.',
      rightHtml: renderDiamondFlowOgGraphic({
        id: 'dns-en',
        accent: '#f87171',
        accentSoft: 'rgba(248,113,113,0.18)',
        accentTitleColor: '#fca5a5',
        accentSubColor: '#f87171',
        topGrad: 'top-leak',
        browserLabel: 'Browser',
        upperTitle: 'Local ISP DNS',
        upperSub: 'Bypassing proxy',
        upperSubMono: false,
        lowerTitle: 'Proxy Web Exit',
        lowerSub: 'Current exit IP',
        lowerSubMono: false,
        judgeLabel: 'Comparison',
        verdictLabel: 'Leak',
        wireUL: 'DNS Query',
        wireUR: 'Resolver',
        wireLL: 'HTTPS',
        wireLR: 'Exit IP',
      }),
      domain: 'detectradar.com/en/dns-leak-test/',
      footItems: EN_FOOT,
    },
    {
      file: 'og-webrtc.png',
      lang: 'zh-CN',
      h1: '<em>WebRTC</em> 泄露检测',
      sub: '检查浏览器有没有绕开代理，<br/>直接暴露真实公网或内网 IP',
      rightHtml: renderDiamondFlowOgGraphic({
        id: 'webrtc-zh',
        accent: '#f87171',
        accentSoft: 'rgba(248,113,113,0.18)',
        accentTitleColor: '#fca5a5',
        accentSubColor: '#f87171',
        topGrad: 'top-leak',
        browserLabel: '你的浏览器',
        upperTitle: 'WebRTC 公网 IP',
        upperSub: '203.0.113.* · 与出口不同',
        upperSubMono: true,
        lowerTitle: '代理网页出口',
        lowerSub: '198.51.100.* · 网页出口',
        lowerSubMono: true,
        judgeLabel: '本地比对',
        verdictLabel: '泄露',
        wireUL: 'WebRTC',
        wireUR: '公网地址',
        wireLL: 'HTTPS',
        wireLR: '出口 IP',
      }),
      domain: 'detectradar.com/webrtc-leak-test/',
      footItems: ZH_FOOT,
    },
    {
      file: 'og-webrtc-en.png',
      h1: '<em>WebRTC</em> Leak Test',
      sub: 'Check if your browser bypasses your proxy<br/>and exposes your real public or local IP.',
      rightHtml: renderDiamondFlowOgGraphic({
        id: 'webrtc-en',
        accent: '#f87171',
        accentSoft: 'rgba(248,113,113,0.18)',
        accentTitleColor: '#fca5a5',
        accentSubColor: '#f87171',
        topGrad: 'top-leak',
        browserLabel: 'Browser',
        upperTitle: 'WebRTC Public IP',
        upperSub: '203.0.113.* · Differs',
        upperSubMono: true,
        lowerTitle: 'Proxy Web Exit',
        lowerSub: '198.51.100.* · Exit IP',
        lowerSubMono: true,
        judgeLabel: 'Local Check',
        verdictLabel: 'Leak',
        wireUL: 'WebRTC',
        wireUR: 'Public IP',
        wireLL: 'HTTPS',
        wireLR: 'Exit IP',
      }),
      domain: 'detectradar.com/en/webrtc-leak-test/',
      footItems: EN_FOOT,
    },
    {
      file: 'og-ipv6.png',
      lang: 'zh-CN',
      h1: '<em>IPv6</em> 泄露检测',
      sub: '同时测 IPv4 和 IPv6 出口，<br/>揪出只代理了 IPv4 的直连泄露',
      rightHtml: renderDiamondFlowOgGraphic({
        id: 'ipv6-zh',
        accent: '#f87171',
        accentSoft: 'rgba(248,113,113,0.18)',
        accentTitleColor: '#fca5a5',
        accentSubColor: '#f87171',
        topGrad: 'top-leak',
        browserLabel: '你的浏览器',
        upperTitle: '本地宽带 · IPv6',
        upperSub: '2001:db8::* · 绕开代理',
        upperSubMono: true,
        lowerTitle: '代理出口 · IPv4',
        lowerSub: '198.51.100.* · 正常代理',
        lowerSubMono: true,
        judgeLabel: '双栈比对',
        verdictLabel: '泄露',
        wireUL: 'IPv6',
        wireUR: '直连出口',
        wireLL: 'IPv4',
        wireLR: '代理出口',
      }),
      domain: 'detectradar.com/ipv6-leak-test/',
      footItems: ZH_FOOT,
    },
    {
      file: 'og-ipv6-en.png',
      h1: '<em>IPv6</em> Leak Test',
      sub: 'Compare your IPv4 and IPv6 exits side by side<br/>to catch direct ISP bypass leaks.',
      rightHtml: renderDiamondFlowOgGraphic({
        id: 'ipv6-en',
        accent: '#f87171',
        accentSoft: 'rgba(248,113,113,0.18)',
        accentTitleColor: '#fca5a5',
        accentSubColor: '#f87171',
        topGrad: 'top-leak',
        browserLabel: 'Browser',
        upperTitle: 'Local ISP · IPv6',
        upperSub: '2001:db8::* · Direct',
        upperSubMono: true,
        lowerTitle: 'Proxy Exit · IPv4',
        lowerSub: '198.51.100.* · Proxied',
        lowerSubMono: true,
        judgeLabel: 'Dual-Stack',
        verdictLabel: 'Leak',
        wireUL: 'IPv6',
        wireUR: 'Direct',
        wireLL: 'IPv4',
        wireLR: 'Proxy',
      }),
      domain: 'detectradar.com/en/ipv6-leak-test/',
      footItems: EN_FOOT,
    },
    {
      file: 'og-split.png',
      lang: 'zh-CN',
      h1: '<em>出口分流</em>检测',
      sub: '一次看清 ChatGPT、GitHub、国内网站<br/>各自走的是哪个地区出口',
      rightHtml: renderSplitTreeOgGraphic({
        browserLabel: '浏览器',
        terminalLabel: '终端',
        branches: [
          {
            flag: '🇺🇸',
            place: '美国',
            ip: '198.51.100.*',
            lat: '142 ms',
            sites: ['ChatGPT', 'Claude', 'X', 'Wise'],
          },
          {
            flag: '🇯🇵',
            place: '日本',
            ip: '203.0.113.*',
            lat: '68 ms',
            sites: ['GitHub', 'npm', 'V2EX', 'AWS'],
          },
          {
            flag: '🇨🇳',
            place: '本地直连',
            ip: '114.242.*',
            lat: '18 ms',
            sites: ['腾讯', '字节', '网易'],
          },
        ],
        terminal: {
          flag: '🇺🇸',
          place: '美国',
          ip: '198.51.100.*',
          tag: '同出口',
          sites: ['Claude Code', 'Codex', 'Gemini'],
        },
      }),
      domain: 'detectradar.com/split-routing-test/',
      footItems: ZH_FOOT,
    },
    {
      file: 'og-split-en.png',
      h1: '<em>Split Routing</em><br/>Test',
      sub: 'See which exit IP and region ChatGPT,<br/>GitHub, and local sites actually see.',
      rightHtml: renderSplitTreeOgGraphic({
        browserLabel: 'Browser',
        terminalLabel: 'Terminal',
        branches: [
          {
            flag: '🇺🇸',
            place: 'United States',
            ip: '198.51.100.*',
            lat: '142 ms',
            sites: ['ChatGPT', 'Claude', 'X', 'Wise'],
          },
          {
            flag: '🇯🇵',
            place: 'Japan',
            ip: '203.0.113.*',
            lat: '68 ms',
            sites: ['GitHub', 'npm', 'AWS', 'GitLab'],
          },
          {
            flag: '🌐',
            place: 'Direct',
            ip: '192.0.2.*',
            lat: '18 ms',
            sites: ['Local Sites'],
          },
        ],
        terminal: {
          flag: '🇺🇸',
          place: 'United States',
          ip: '198.51.100.*',
          tag: 'Same exit',
          sites: ['Claude Code', 'Codex', 'Gemini'],
        },
      }),
      domain: 'detectradar.com/en/split-routing-test/',
      footItems: EN_FOOT,
    },
    {
      file: 'og-macos.png',
      lang: 'zh-CN',
      h1: 'DetectRadar<em>Bar</em>',
      h1Class: 'is-compact',
      sub: '在 Mac 菜单栏随时查看出口 IP、数据中心或住宅类型与代理状态，IPv6 泄露即时提醒',
      rightHtml: renderMacOSPreviewGraphic({
        dataUri: macosZhDataUri,
        alt: 'DetectRadarBar for macOS',
      }),
      domain: 'detectradar.com/macos/',
      footItems: ZH_FOOT,
    },
    {
      file: 'og-macos-en.png',
      h1: 'DetectRadar<em>Bar</em>',
      h1Class: 'is-compact',
      sub: 'See your exit IP, network type, proxy status,<br/>and IPv6 leak alerts in the macOS menu bar.',
      rightHtml: renderMacOSPreviewGraphic({
        dataUri: macosEnDataUri,
        alt: 'DetectRadarBar for macOS',
      }),
      domain: 'detectradar.com/en/macos/',
      footItems: EN_FOOT,
    },
    {
      file: 'og-panels.png',
      lang: 'zh-CN',
      h1: 'Surge / Stash / Loon<br/><em>代理面板</em>',
      h1Class: 'is-compact',
      sub: '切完节点直接在客户端里看出口 IP、<br/>线路类型、网段真人占比与 IPv6 泄露',
      rightHtml: renderPanelsOgGraphic({
        title: 'DetectRadar 出口',
        badge: '一键安装',
        lines: [
          { k: '出口 IP', v: '203.0.113.42' },
          { k: '地区', v: '美国 · Los Angeles' },
          { k: '运营商', v: 'Example Cloud (AS64500)' },
          { k: '类型', v: '数据中心' },
          { k: '网段真人占比', v: '29.0%（近30天）' },
          { k: 'IPv6', v: '泄露（本地运营商直连）', alert: true },
        ],
        clients: [
          { name: 'Surge', ext: '.sgmodule' },
          { name: 'Stash', ext: '.stoverride' },
          { name: 'Loon', ext: '.plugin' },
        ],
      }),
      domain: 'detectradar.com/panels/',
      footItems: ZH_FOOT,
    },
    {
      file: 'og-panels-en.png',
      h1: 'Surge, Stash &amp; Loon<br/><em>Proxy Panels</em>',
      h1Class: 'is-compact',
      sub: 'Inspect exit IP, network type, ASN human share,<br/>and IPv6 leaks right inside your proxy client.',
      rightHtml: renderPanelsOgGraphic({
        title: 'DetectRadar Exit',
        badge: 'One-Click',
        lines: [
          { k: 'Exit IP', v: '203.0.113.42' },
          { k: 'Location', v: 'United States · Los Angeles' },
          { k: 'ISP / Org', v: 'Example Cloud (AS64500)' },
          { k: 'Type', v: 'Datacenter' },
          { k: 'ASN Human Share', v: '29.0% (30d ASN)' },
          { k: 'IPv6', v: 'Leak (ISP bypass)', alert: true },
        ],
        clients: [
          { name: 'Surge', ext: '.sgmodule' },
          { name: 'Stash', ext: '.stoverride' },
          { name: 'Loon', ext: '.plugin' },
        ],
      }),
      domain: 'detectradar.com/en/panels/',
      footItems: EN_FOOT,
    },
    {
      file: 'og-card.png',
      lang: 'zh-CN',
      h1: '动态访客<br/><em>IP 卡片</em>',
      sub: '一行代码把实时访客 IP SVG 卡片嵌入博客、<br/>论坛签名档或独立网站，支持脱敏与深浅主题',
      rightHtml: renderCardStandardSvgOgGraphic({
        badgeText: '住宅固网',
        badgeWidth: 74,
        ip: '203.0.113.*',
        labelLoc: '归属地',
        loc: '美国 · Los Angeles',
        labelOrg: '运营商 / ASN',
        org: 'Example Fiber (AS64500)',
        labelRadar: '网段真人占比 (30天)',
        radarPct: 84.2,
        labelMtu: '估算 MTU',
        mtuVal: '1460',
        footerLeft: '当前连接实时观测',
        footerRight: 'detectradar.com',
        embedLabel: 'Markdown · BBCode · HTML',
        embedLine: `![IP](https://detectradar.com/api/v1/card.svg?mask=1)`,
      }),
      domain: 'detectradar.com/card/',
      footItems: ZH_FOOT,
    },
    {
      file: 'og-card-en.png',
      h1: 'Live Visitor<br/><em>IP Card</em>',
      sub: 'Embed a live visitor IP SVG badge in blogs,<br/>forum signatures, or sites — zero JavaScript.',
      rightHtml: renderCardStandardSvgOgGraphic({
        badgeText: 'Residential',
        badgeWidth: 104,
        ip: '203.0.113.*',
        labelLoc: 'Location',
        loc: 'United States · Los Angeles',
        labelOrg: 'ISP / ASN',
        org: 'Example Fiber (AS64500)',
        labelRadar: 'ASN Human Share (30d)',
        radarPct: 84.2,
        labelMtu: 'Est. MTU',
        mtuVal: '1460',
        footerLeft: 'Live exit observation',
        footerRight: 'detectradar.com/en/',
        embedLabel: 'Markdown · BBCode · HTML',
        embedLine: `![IP](https://detectradar.com/api/v1/card.svg?lang=en)`,
      }),
      domain: 'detectradar.com/en/card/',
      footItems: EN_FOOT,
    },
    {
      file: 'og-developers.png',
      lang: 'zh-CN',
      h1: '<em>开放 API</em><br/>与终端工具',
      sub: '免 Key 只读 JSON 接口、curl / dig 命令行<br/>与 Claude Code / Codex 自检指令',
      rightHtml: renderDevelopersOgGraphic({
        cmdLine: '$ curl -sS https://detectradar.com/api/v1/ip',
        jsonLines: [
          `{`,
          `  <span class="dk">"ip"</span>: <span class="dv">"203.0.113.42"</span>,`,
          `  <span class="dk">"country"</span>: <span class="dv">"US"</span>,`,
          `  <span class="dk">"asn"</span>: <span class="dv">"AS64500"</span>,`,
          `  <span class="dk">"usage_type"</span>: <span class="dv">"residential"</span>,`,
          `  <span class="dk">"human_ratio"</span>: <span class="dn">84.2</span>,`,
          `  <span class="dk">"connection"</span>: { <span class="dk">"est_mtu"</span>: <span class="dn">1460</span> }`,
          `}`,
        ],
        pills: ['IPv4 / IPv6', 'curl · dig', '/c/&lt;code&gt;', 'SKILL.md'],
      }),
      domain: 'detectradar.com/developers/',
      footItems: ZH_FOOT,
    },
    {
      file: 'og-developers-en.png',
      h1: '<em>Open API</em><br/>&amp; CLI',
      sub: 'Free, no-key read-only exit IP JSON API,<br/>curl / dig commands, and AI agent SKILL.md.',
      rightHtml: renderDevelopersOgGraphic({
        cmdLine: '$ curl -sS https://detectradar.com/api/v1/ip?lang=en',
        jsonLines: [
          `{`,
          `  <span class="dk">"ip"</span>: <span class="dv">"203.0.113.42"</span>,`,
          `  <span class="dk">"country"</span>: <span class="dv">"US"</span>,`,
          `  <span class="dk">"asn"</span>: <span class="dv">"AS64500"</span>,`,
          `  <span class="dk">"usage_type"</span>: <span class="dv">"residential"</span>,`,
          `  <span class="dk">"human_ratio"</span>: <span class="dn">84.2</span>,`,
          `  <span class="dk">"connection"</span>: { <span class="dk">"est_mtu"</span>: <span class="dn">1460</span> }`,
          `}`,
        ],
        pills: ['IPv4 / IPv6', 'curl · dig', '/c/&lt;code&gt;', 'SKILL.md'],
      }),
      domain: 'detectradar.com/en/developers/',
      footItems: EN_FOOT,
    },
    {
      file: 'og-about.png',
      lang: 'zh-CN',
      h1: '检测<em>说明</em>',
      sub: '测什么、怎么判泄露、数据从哪来，<br/>全部公开透明',
      rightHtml: renderAboutIndexGraphic({
        items: [
          { title: '测什么', desc: '出口与任意 IP 检测、黑名单、三项泄露与浏览器环境' },
          { title: '怎么判泄露', desc: '绕开代理走回本地宽带才算泄露，公共 DNS 不误报' },
          { title: 'SS–D 分级', desc: '按异常项直接定级，支持严格与日常双模式' },
          { title: '隐私说明', desc: '免费免注册，不保存个人检测记录' },
        ],
      }),
      domain: 'detectradar.com/about/',
      footItems: ZH_FOOT,
    },
    {
      file: 'og-about-en.png',
      h1: 'How It <em>Works</em>',
      sub: 'What we check, how leaks are judged,<br/>and how we protect your privacy.',
      rightHtml: renderAboutIndexGraphic({
        items: [
          { title: 'What We Check', desc: 'Public IP lookup, exit class, leaks & browser' },
          { title: 'Leak Rules', desc: 'Flags ISP bypass; common public DNS exempt' },
          { title: 'SS–D Grading', desc: 'Clear grade from findings in Strict or Daily mode' },
          { title: 'Privacy First', desc: 'Free, no signup, no retained user logs' },
        ],
      }),
      domain: 'detectradar.com/en/about/',
      footItems: EN_FOOT,
    },
  ];
}

function buildHtml(page) {
  const lang = page.lang || 'en';
  const isZh = lang === 'zh-CN';
  const footItems = page.footItems || EN_FOOT;
  const footHtml = footItems
    .map((item, idx) => {
      const cls = isZh && idx === 0 ? ' class="foot-search"' : '';
      return `<i class="sep"></i><span${cls}>${item}</span>`;
    })
    .join('');
  const brandTagHtml = isZh ? '<small class="brand-cn">· 检测雷达</small>' : '';
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8" />
<style>
  :root { --space-950: #020617; --sig: #4ade80; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: 1200px; height: 630px; }
  body {
    position: relative;
    overflow: hidden;
    background: var(--space-950);
    color: #fff;
    font-family: 'Inter', 'PingFang SC', 'Hiragino Sans GB', -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', sans-serif;
  }
  .grid {
    position: absolute; inset: 0;
    background-image:
      linear-gradient(rgba(34, 197, 94, 0.045) 1px, transparent 1px),
      linear-gradient(90deg, rgba(34, 197, 94, 0.045) 1px, transparent 1px);
    background-size: 40px 40px;
  }
  .glow {
    position: absolute; top: -260px; right: -280px; width: 900px; height: 900px;
    background: radial-gradient(circle, rgba(34, 197, 94, 0.11) 0%, transparent 62%);
  }
  .glow2 {
    position: absolute; bottom: -320px; left: -300px; width: 820px; height: 820px;
    background: radial-gradient(circle, rgba(37, 99, 235, 0.09) 0%, transparent 62%);
  }
  .wrap {
    position: relative;
    display: flex; align-items: center; gap: 48px;
    height: 100%; padding: 0 68px 46px;
  }
  .left { flex: 1; min-width: 0; }
  .brand { display: flex; align-items: center; gap: 13px; margin-bottom: 26px; }
  .brand svg { width: 32px; height: 32px; flex: none; }
  .brand span { font-size: 24px; font-weight: 700; letter-spacing: 0.02em; font-family: ui-monospace, Menlo, monospace; }
  .brand em { font-style: normal; color: var(--sig); }
  .brand-cn { font-size: 20px; font-weight: 500; color: #cbd5e1; letter-spacing: 0.02em; margin-left: -2px; }
  h1 { font-size: 56px; font-weight: 700; line-height: 1.14; letter-spacing: -0.025em; }
  h1.is-compact { font-size: 48px; }
  h1 em { font-style: normal; color: var(--sig); }
  .sub { margin-top: 22px; font-size: 22px; line-height: 1.56; color: #94a3b8; }
  .right { flex: none; display: flex; flex-direction: column; align-items: center; }
  .scanner-wrap { width: 432px; }
  .flow-wrap { width: 484px; }
  .split-wrap { width: 496px; }
  .macos-wrap { width: 448px; }
  .panels-wrap { width: 460px; }
  .card-wrap { width: 460px; }
  .dev-wrap { width: 472px; }
  .about-wrap { width: 460px; }
  .scanner-card {
    width: 100%; border-radius: 18px;
    border: 1px solid rgba(148, 163, 184, 0.16);
    background: rgba(16, 25, 42, 0.88);
    padding: 20px 18px 16px;
    box-shadow: 0 24px 60px -16px rgba(2, 6, 23, 0.88);
  }
  .sc-head { display: flex; align-items: center; gap: 16px; padding: 0 8px 6px; }
  .sc-grade { font-size: 54px; font-weight: 700; line-height: 0.94; letter-spacing: -0.04em; font-family: ui-monospace, Menlo, monospace; }
  .sc-meta { min-width: 0; }
  .sc-title { font-size: 21px; font-weight: 700; color: #f8fafc; line-height: 1.2; }
  .sc-sub { margin-top: 4px; font-size: 14px; color: #94a3b8; line-height: 1.3; }
  .sc-sub b { font-weight: 600; }
  .flow-card {
    width: 100%; border-radius: 18px;
    border: 1px solid rgba(148, 163, 184, 0.18);
    background: #030917;
    overflow: hidden;
    box-shadow: 0 24px 60px -16px rgba(2, 6, 23, 0.88);
  }
  .st-card {
    position: relative; width: 496px; height: 392px;
    border-radius: 18px;
    border: 1px solid rgba(148, 163, 184, 0.16);
    background: rgba(15, 23, 42, 0.86);
    box-shadow: 0 24px 60px -16px rgba(2, 6, 23, 0.88);
    overflow: hidden;
  }
  .st-wires { position: absolute; inset: 0; pointer-events: none; }
  .st-grid {
    position: relative; z-index: 2;
    display: grid;
    grid-template-columns: 112px 1fr;
    column-gap: 44px;
    padding: 22px 20px 20px 18px;
    height: 100%;
    align-content: start;
  }
  .st-origin-browser {
    display: flex; align-items: flex-start; justify-content: flex-end;
    height: 250px; padding-top: 95px;
  }
  .st-origin-term {
    display: flex; align-items: flex-start; justify-content: flex-end;
    height: 68px; padding-top: 4px;
  }
  .st-origin-pill {
    display: inline-flex; align-items: center; gap: 6px;
    padding: 6px 11px; border-radius: 8px;
    border: 1px solid rgba(148, 163, 184, 0.24);
    background: rgba(15, 23, 42, 0.94);
    color: #e2e8f0; font-size: 13px; font-weight: 500; line-height: 18px; white-space: nowrap;
  }
  .st-prompt { color: #4ade80; font-family: ui-monospace, Menlo, monospace; font-size: 11.5px; font-weight: 700; }
  .st-branches { display: flex; flex-direction: column; gap: 14px; }
  .st-branch { display: flex; flex-direction: column; gap: 7px; height: 74px; justify-content: center; }
  .st-branch-term { height: 68px; }
  .st-head {
    display: inline-flex; align-items: center; gap: 7px;
    align-self: flex-start;
    padding: 5px 10px; border-radius: 8px;
    border: 1px solid rgba(148, 163, 184, 0.2);
    background: rgba(15, 23, 42, 0.78);
    line-height: 18px; white-space: nowrap;
  }
  .st-flag { font-size: 13px; line-height: 1; }
  .st-place { font-size: 13px; font-weight: 600; color: #f1f5f9; }
  .st-ip { font-size: 12px; color: #94a3b8; font-family: ui-monospace, Menlo, monospace; }
  .st-lat { font-size: 11.5px; color: #64748b; font-family: ui-monospace, Menlo, monospace; }
  .st-tag {
    font-size: 11px; color: #cbd5e1;
    border: 1px solid rgba(148, 163, 184, 0.24);
    border-radius: 999px; padding: 1px 7px;
  }
  .st-sites { display: flex; flex-wrap: nowrap; gap: 6px; }
  .st-pill {
    font-size: 11.5px; color: #cbd5e1;
    background: rgba(30, 41, 59, 0.78);
    border: 1px solid rgba(148, 163, 184, 0.14);
    border-radius: 6px; padding: 3px 8px; white-space: nowrap;
  }
  .st-divider {
    grid-column: 1 / -1; height: 1px;
    margin: 16px 0 14px;
    background: rgba(148, 163, 184, 0.14);
  }
  .macos-frame {
    width: 448px; border-radius: 18px; overflow: hidden;
    border: 1px solid rgba(148, 163, 184, 0.2);
    background: #0b111d;
    box-shadow: 0 28px 64px -16px rgba(2, 6, 23, 0.9);
  }
  .macos-frame img { display: block; width: 100%; height: auto; }
  .ca-stack { width: 460px; display: flex; flex-direction: column; gap: 16px; }
  .ca-svg-frame {
    border-radius: 14px; overflow: hidden;
    box-shadow: 0 24px 56px -14px rgba(2, 6, 23, 0.88);
  }
  .ca-api {
    border-radius: 12px;
    border: 1px solid rgba(148, 163, 184, 0.16);
    background: rgba(11, 18, 34, 0.88);
    padding: 13px 16px;
  }
  .ca-api-ep { font-family: ui-monospace, Menlo, monospace; font-size: 12px; color: #94a3b8; margin-bottom: 6px; }
  .ca-api pre { font-family: ui-monospace, Menlo, monospace; font-size: 12px; line-height: 1.45; color: #e2e8f0; white-space: nowrap; overflow: hidden; }
  .pn-stack { width: 460px; display: flex; flex-direction: column; gap: 14px; }
  .pn-card {
    border-radius: 16px; overflow: hidden;
    border: 1px solid rgba(248, 113, 113, 0.32);
    background: rgba(11, 18, 34, 0.92);
    box-shadow: 0 24px 56px -14px rgba(2, 6, 23, 0.88);
  }
  .pn-head {
    display: flex; align-items: center; gap: 9px;
    padding: 13px 18px;
    border-bottom: 1px solid rgba(148, 163, 184, 0.12);
    background: rgba(15, 23, 42, 0.72);
  }
  .pn-dot { width: 8px; height: 8px; border-radius: 50%; background: #f87171; flex: none; }
  .pn-title { font-size: 14px; font-weight: 600; color: #f8fafc; }
  .pn-badge {
    margin-left: auto;
    font-family: ui-monospace, Menlo, monospace; font-size: 11px; color: #4ade80;
    background: rgba(74, 222, 128, 0.12); border: 1px solid rgba(74, 222, 128, 0.28);
    border-radius: 6px; padding: 2px 8px;
  }
  .pn-body { padding: 14px 18px 16px; display: flex; flex-direction: column; gap: 8px; }
  .pn-row { display: flex; align-items: baseline; justify-content: space-between; gap: 14px; font-family: ui-monospace, Menlo, monospace; font-size: 13px; }
  .pn-k { color: #64748b; flex: none; }
  .pn-v { color: #e2e8f0; text-align: right; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pn-v.is-alert { color: #fca5a5; font-weight: 600; }
  .pn-clients { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
  .pn-client {
    display: flex; align-items: baseline; justify-content: space-between; gap: 6px;
    padding: 10px 13px; border-radius: 10px;
    border: 1px solid rgba(148, 163, 184, 0.16);
    background: rgba(11, 18, 34, 0.85);
  }
  .pn-client strong { font-size: 13.5px; font-weight: 600; color: #f8fafc; }
  .pn-client span { font-family: ui-monospace, Menlo, monospace; font-size: 11px; color: #94a3b8; }
  .dev-card {
    width: 100%; border-radius: 16px; overflow: hidden;
    border: 1px solid rgba(148, 163, 184, 0.18);
    background: rgba(11, 18, 34, 0.92);
    box-shadow: 0 24px 56px -14px rgba(2, 6, 23, 0.88);
  }
  .dev-bar {
    display: flex; align-items: center; gap: 12px;
    padding: 12px 16px;
    border-bottom: 1px solid rgba(148, 163, 184, 0.12);
    background: rgba(15, 23, 42, 0.72);
  }
  .dev-dots { display: inline-flex; gap: 5px; flex: none; }
  .dev-dots i { width: 8px; height: 8px; border-radius: 50%; background: #334155; display: block; }
  .dev-cmd { font-family: ui-monospace, Menlo, monospace; font-size: 12px; color: #cbd5e1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .dev-pre {
    padding: 18px 20px;
    font-family: ui-monospace, Menlo, monospace; font-size: 14px; line-height: 1.62; color: #cbd5e1;
  }
  .dev-pre .dk { color: #94a3b8; }
  .dev-pre .dv { color: #86efac; }
  .dev-pre .dn { color: #38bdf8; }
  .dev-foot {
    display: flex; flex-wrap: nowrap; gap: 8px;
    padding: 12px 18px 14px;
    border-top: 1px solid rgba(148, 163, 184, 0.12);
    background: rgba(15, 23, 42, 0.45);
  }
  .dev-pill {
    font-family: ui-monospace, Menlo, monospace; font-size: 11.5px; color: #cbd5e1;
    border: 1px solid rgba(148, 163, 184, 0.2);
    background: rgba(30, 41, 59, 0.7);
    border-radius: 6px; padding: 3px 9px; white-space: nowrap;
  }
  .ab-card {
    width: 100%; border-radius: 18px;
    border: 1px solid rgba(148, 163, 184, 0.16);
    background: rgba(15, 23, 42, 0.86);
    padding: 24px 26px;
    display: flex; flex-direction: column; gap: 18px;
    box-shadow: 0 24px 60px -16px rgba(2, 6, 23, 0.88);
  }
  .ab-row { display: flex; align-items: flex-start; gap: 16px; }
  .ab-num {
    font-family: ui-monospace, Menlo, monospace;
    font-size: 13px; font-weight: 600; color: #4ade80;
    line-height: 1.65; flex: none;
  }
  .ab-body { min-width: 0; }
  .ab-title { font-size: 16px; font-weight: 600; color: #f8fafc; line-height: 1.4; }
  .ab-desc { margin-top: 3px; font-size: 14px; color: #94a3b8; line-height: 1.45; }
  .foot {
    position: absolute; bottom: 34px; left: 68px; right: 68px;
    display: flex; align-items: center; gap: 14px;
    font-size: 16.5px; color: #64748b;
    white-space: nowrap;
  }
  .foot b { color: #e2e8f0; font-weight: 600; font-family: ui-monospace, Menlo, monospace; }
  .foot-search { color: #cbd5e1; font-weight: 500; }
  .sep { width: 3px; height: 3px; border-radius: 50%; background: #334155; flex: none; }
</style>
</head>
<body>
  <div class="grid"></div>
  <div class="glow"></div>
  <div class="glow2"></div>
  <div class="wrap">
    <div class="left">
      <div class="brand">${BRAND_SVG}<span>Detect<em>Radar</em></span>${brandTagHtml}</div>
      <h1${page.h1Class ? ` class="${page.h1Class}"` : ''}>${page.h1}</h1>
      <p class="sub">${page.sub}</p>
    </div>
    ${page.rightHtml}
  </div>
  <div class="foot">
    <b>${page.domain}</b>
    ${footHtml}
  </div>
</body>
</html>`;
}

async function pngDataUri(relPath) {
  const buf = await readFile(path.join(publicDir, relPath));
  return `data:image/png;base64,${buf.toString('base64')}`;
}

async function main() {
  const [macosZhDataUri, macosEnDataUri] = await Promise.all([
    pngDataUri('images/macos-bar-preview-alert-v3.png'),
    pngDataUri('images/macos-bar-preview-alert-en-v3.png'),
  ]);
  const onlyArg = process.argv.find((arg) => arg.startsWith('--only='));
  const onlySet = onlyArg ? new Set(onlyArg.slice(7).split(',').map((s) => s.trim()).filter(Boolean)) : null;
  const allPages = buildPages(macosZhDataUri, macosEnDataUri);
  const pages = onlySet ? allPages.filter((p) => [...onlySet].some((k) => p.file === `og-${k}.png` || p.file === `og-${k}-en.png`)) : allPages;
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'detectradar-og-'));
  try {
    for (const page of pages) {
      const htmlPath = path.join(tmpDir, `${page.file}.html`);
      const outPath = path.join(publicDir, page.file);
      await writeFile(htmlPath, buildHtml(page), 'utf8');
      await execFileAsync(CHROME, [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        '--force-device-scale-factor=1',
        '--window-size=1200,630',
        `--screenshot=${outPath}`,
        `file://${htmlPath}`,
      ]);
      console.log(`Generated ${path.relative(clientDir, outPath)}`);
    }
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
