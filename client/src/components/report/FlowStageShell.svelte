<script lang="ts">
  import type { Snippet } from 'svelte';
  import {
    DESKTOP_LOWER_HALT,
    DESKTOP_LOWER_PATH,
    DESKTOP_UPPER_HALT,
    DESKTOP_UPPER_PATH,
    DIAMOND_NODES_DESKTOP,
    DIAMOND_NODES_MOBILE,
    MOBILE_LOWER_HALT,
    MOBILE_LOWER_PATH,
    MOBILE_UPPER_HALT,
    MOBILE_UPPER_PATH,
    handleSvgNodeKey,
    pillWidth,
    pointAlong,
    polyToD,
    type Pt,
  } from '../../lib/flowStage';

  export interface FlowTrackConfig {
    accent: string;
    strokeWidth: number;
    strokeOpacity: number;
    halted?: boolean;
    active: boolean;
    t: number;
    packetLabel: string;
    packetDesktopW: number;
    packetMobileW: number;
    wireLeftLabel: string;
    wireLeftW?: number;
    wireRightLabel: string;
    wireRightW?: number;
    mobileWireLabel: string;
    mobileWireW: number;
  }

  interface Props {
    idPrefix: string;
    ariaSummary: string;
    busy: boolean;
    statusAccent: string;
    statusText: string;
    upper: FlowTrackConfig;
    lower: FlowTrackConfig;
    browserLabel: string;
    browserAria: string;
    browserSelected: boolean;
    onSelectBrowser: () => void;
    judgeLabel: string;
    judgeAria: string;
    judgeSelected: boolean;
    judgeAccent: string;
    judgeVerdictTitle: string;
    showJudgeRipple: boolean;
    verdictPulsing: boolean;
    verdictPulseT: number;
    onSelectJudge: () => void;
    inspectorInfo: string | null;
    closeAria: string;
    onCloseInspector: () => void;
    upperNode: Snippet<[prefix: string, pos: Pt, compact: boolean]>;
    lowerNode: Snippet<[prefix: string, pos: Pt, compact: boolean]>;
  }

  let {
    idPrefix,
    ariaSummary,
    busy,
    statusAccent,
    statusText,
    upper,
    lower,
    browserLabel,
    browserAria,
    browserSelected,
    onSelectBrowser,
    judgeLabel,
    judgeAria,
    judgeSelected,
    judgeAccent,
    judgeVerdictTitle,
    showJudgeRipple,
    verdictPulsing,
    verdictPulseT,
    onSelectJudge,
    inspectorInfo,
    closeAria,
    onCloseInspector,
    upperNode,
    lowerNode,
  }: Props = $props();

  let desktopPrefix = $derived(`${idPrefix}d`);
  let mobilePrefix = $derived(`${idPrefix}m`);

  let upperDesktopPts = $derived(upper.halted ? DESKTOP_UPPER_HALT : DESKTOP_UPPER_PATH);
  let upperMobilePts = $derived(upper.halted ? MOBILE_UPPER_HALT : MOBILE_UPPER_PATH);
  let lowerDesktopPts = $derived(lower.halted ? DESKTOP_LOWER_HALT : DESKTOP_LOWER_PATH);
  let lowerMobilePts = $derived(lower.halted ? MOBILE_LOWER_HALT : MOBILE_LOWER_PATH);

  let upperWireLeftW = $derived(upper.wireLeftW ?? pillWidth(upper.wireLeftLabel, 44));
  let upperWireRightW = $derived(upper.wireRightW ?? pillWidth(upper.wireRightLabel, 48));
  let lowerWireLeftW = $derived(lower.wireLeftW ?? pillWidth(lower.wireLeftLabel, 44));
  let lowerWireRightW = $derived(lower.wireRightW ?? pillWidth(lower.wireRightLabel, 48));

  let upperPosDesktop = $derived(pointAlong(upperDesktopPts, upper.t));
  let upperTrail1Desktop = $derived(pointAlong(upperDesktopPts, upper.t - 0.028));
  let upperTrail2Desktop = $derived(pointAlong(upperDesktopPts, upper.t - 0.054));

  let lowerPosDesktop = $derived(pointAlong(lowerDesktopPts, lower.t));
  let lowerTrail1Desktop = $derived(pointAlong(lowerDesktopPts, lower.t - 0.028));
  let lowerTrail2Desktop = $derived(pointAlong(lowerDesktopPts, lower.t - 0.054));

  let upperPosMobile = $derived(pointAlong(upperMobilePts, upper.t));
  let upperTrail1Mobile = $derived(pointAlong(upperMobilePts, upper.t - 0.028));
  let upperTrail2Mobile = $derived(pointAlong(upperMobilePts, upper.t - 0.054));

  let lowerPosMobile = $derived(pointAlong(lowerMobilePts, lower.t));
  let lowerTrail1Mobile = $derived(pointAlong(lowerMobilePts, lower.t - 0.028));
  let lowerTrail2Mobile = $derived(pointAlong(lowerMobilePts, lower.t - 0.054));
</script>

{#snippet svgDefs(prefix: string)}
  <defs>
    <pattern id={`${prefix}-iso`} width="40" height="23.09" patternUnits="userSpaceOnUse">
      <path d="M 20 0 L 40 11.545 L 20 23.09 L 0 11.545 Z" fill="none" stroke="rgba(148, 163, 184, 0.08)" stroke-width="0.8" />
    </pattern>
    <linearGradient id={`${prefix}-top`} x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#334155" />
      <stop offset="100%" stop-color="#1e293b" />
    </linearGradient>
    <linearGradient id={`${prefix}-top-sig`} x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#14532d" />
      <stop offset="100%" stop-color="#0f2922" />
    </linearGradient>
    <linearGradient id={`${prefix}-top-warn`} x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#78350f" />
      <stop offset="100%" stop-color="#331c0b" />
    </linearGradient>
    <linearGradient id={`${prefix}-top-leak`} x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#7f1d1d" />
      <stop offset="100%" stop-color="#3b1116" />
    </linearGradient>
    <linearGradient id={`${prefix}-left`} x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#1e293b" />
      <stop offset="100%" stop-color="#0f172a" />
    </linearGradient>
    <linearGradient id={`${prefix}-right`} x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#0f172a" />
      <stop offset="100%" stop-color="#060c1a" />
    </linearGradient>
    <linearGradient id={`${prefix}-screen`} x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0f2942" />
      <stop offset="100%" stop-color="#091526" />
    </linearGradient>
    <filter id={`${prefix}-glow`} x="-60%" y="-60%" width="220%" height="220%">
      <feGaussianBlur stdDeviation="3.2" result="blur" />
      <feMerge>
        <feMergeNode in="blur" />
        <feMergeNode in="SourceGraphic" />
      </feMerge>
    </filter>
  </defs>
{/snippet}

{#snippet endpointNodes(prefix: string, b: Pt, jg: Pt, compact: boolean)}
  <g
    class="dfs-node-hit"
    role="button"
    tabindex="0"
    aria-label={browserAria}
    onclick={onSelectBrowser}
    onkeydown={(e) => handleSvgNodeKey(e, onSelectBrowser)}
    transform={`translate(${b[0]}, ${b[1]})`}
  >
    <ellipse cx="0" cy="18" rx="30" ry="11" fill="rgba(0,0,0,0.48)" />
    {#if browserSelected}
      <ellipse cx="0" cy="14" rx="35" ry="15" fill="none" stroke="var(--radar-400)" stroke-width="1.4" stroke-dasharray="4 3" />
    {/if}
    <polygon points="-24,6 0,-6 26,6 2,18" fill={`url(#${prefix}-top)`} stroke="#475569" stroke-width="0.9" />
    <polygon points="-24,6 2,18 2,22 -24,10" fill={`url(#${prefix}-left)`} stroke="#334155" stroke-width="0.8" />
    <polygon points="2,18 26,6 26,10 2,22" fill={`url(#${prefix}-right)`} stroke="#1e293b" stroke-width="0.8" />
    <polygon points="-13,6 0,0 13,6 0,12" fill="rgba(15,23,42,0.72)" />
    <polygon points="-24,6 -24,-20 0,-32 0,-6" fill="#0f172a" stroke="#64748b" stroke-width="0.9" />
    <polygon points="-21,3 -21,-17 -3,-26 -3,-6" fill={`url(#${prefix}-screen)`} />
    <line x1="-18" y1="-12" x2="-7" y2="-17" stroke="var(--radar-400)" stroke-width="1.3" stroke-linecap="round" opacity="0.9" />
    <line x1="-18" y1="-8" x2="-10" y2="-12" stroke="#94a3b8" stroke-width="1.1" stroke-linecap="round" opacity="0.65" />
    <circle cx="0" cy="14" r="28" fill="transparent" />
    <text x="0" y={compact ? 34 : 38} text-anchor="middle" fill="#e2e8f0" font-size={compact ? 11.5 : 12} font-weight="600">{browserLabel}</text>
  </g>

  <g
    class="dfs-node-hit"
    role="button"
    tabindex="0"
    aria-label={judgeAria}
    onclick={onSelectJudge}
    onkeydown={(e) => handleSvgNodeKey(e, onSelectJudge)}
    transform={`translate(${jg[0]}, ${jg[1]})`}
  >
    <ellipse cx="0" cy="20" rx="30" ry="11" fill="rgba(0,0,0,0.52)" />
    {#if showJudgeRipple}
      {@const pulseRx = verdictPulsing ? (compact ? 22 + 12 * verdictPulseT : 26 + 15 * verdictPulseT) : compact ? 34 : 38}
      {@const pulseRy = verdictPulsing ? (compact ? 8 + 4.5 * verdictPulseT : 10 + 6.5 * verdictPulseT) : compact ? 12 : 16}
      <ellipse
        cx="0"
        cy="14"
        rx={pulseRx}
        ry={pulseRy}
        fill="none"
        stroke={judgeAccent}
        stroke-width="1.5"
        opacity={verdictPulsing ? 0.85 - 0.35 * verdictPulseT : 0.65}
      />
      <ellipse cx="0" cy="14" rx={compact ? 24 : 28} ry={compact ? 9 : 11.5} fill="none" stroke={judgeAccent} stroke-width="1.2" opacity="0.85" />
    {/if}
    {#if judgeSelected}
      <ellipse cx="0" cy="14" rx={compact ? 36 : 40} ry={compact ? 13 : 17} fill="none" stroke="var(--radar-400)" stroke-width="1.4" stroke-dasharray="4 3" />
    {/if}
    <polygon points="0,-10 24,2 0,14 -24,2" fill={`url(#${prefix}-top)`} stroke={judgeAccent} stroke-width="0.9" stroke-opacity="0.7" />
    <polygon points="-24,2 0,14 0,20 -24,8" fill={`url(#${prefix}-left)`} stroke="#334155" stroke-width="0.8" />
    <polygon points="0,14 24,2 24,8 0,20" fill={`url(#${prefix}-right)`} stroke="#1e293b" stroke-width="0.8" />
    <circle cx="0" cy="-8" r="11" fill="#040d1d" stroke={judgeAccent} stroke-width="1.4" />
    <circle cx="0" cy="-8" r="4.5" fill={judgeAccent} opacity="0.95" />
    <path d="M 0 -22 V -16 M 0 0 V 6 M -14 -8 H -8 M 8 -8 H 14" stroke={judgeAccent} stroke-width="1.5" stroke-linecap="round" />
    <circle cx="0" cy="0" r="32" fill="transparent" />
    <text x="0" y={compact ? 40 : 44} text-anchor="middle" fill="#f8fafc" font-size={compact ? 11.5 : 12} font-weight="600" paint-order="stroke" stroke="#030917" stroke-width="4" stroke-linejoin="round">{judgeLabel}</text>
    <text x="0" y={compact ? 54 : 59} text-anchor="middle" fill={judgeAccent} font-size="10.5" font-weight="600" paint-order="stroke" stroke="#030917" stroke-width="3.5" stroke-linejoin="round">
      {judgeVerdictTitle}
    </text>
  </g>
{/snippet}

{#snippet packet(
  prefix: string,
  pos: { x: number; y: number },
  trail1: { x: number; y: number },
  trail2: { x: number; y: number },
  t: number,
  accent: string,
  label: string,
  w: number,
  compact: boolean,
)}
  {@const outerW = w + 4}
  {@const innerH = compact ? 16 : 18}
  {@const outerH = compact ? 20 : 22}
  {#if t > 0.09 && t < 0.98}
    <circle cx={trail2.x} cy={trail2.y} r={compact ? 2 : 2.2} fill={accent} opacity="0.24" />
    <circle cx={trail1.x} cy={trail1.y} r={compact ? 3 : 3.2} fill={accent} opacity="0.46" />
  {/if}
  <g transform={`translate(${pos.x}, ${pos.y})`} filter={`url(#${prefix}-glow)`}>
    <rect x={-outerW / 2} y={-outerH / 2} width={outerW} height={outerH} rx={outerH / 2} fill={accent} opacity={compact ? 0.24 : 0.22} />
    <rect x={-w / 2} y={-innerH / 2} width={w} height={innerH} rx={innerH / 2} fill="#071122" stroke={accent} stroke-width={compact ? 1.4 : 1.45} />
    <text x="0" y={compact ? 3 : 3.3} text-anchor="middle" fill="#f8fafc" font-size={compact ? 8.8 : 9.5} font-weight="700" font-family="'JetBrains Mono', ui-monospace, monospace">{label}</text>
  </g>
{/snippet}

<figure class="dfs-stage" aria-label={ariaSummary}>
  <figcaption class="sr-only">{ariaSummary}</figcaption>

  {#if busy}
    <div class="dfs-status">
      <span
        aria-hidden="true"
        class="dot"
        style:background={statusAccent}
        style:--_soft="transparent"
      ></span>
      <span>{statusText}</span>
    </div>
  {/if}

  <div class="dfs-canvas-wrap">
    <svg class="dfs-svg-desktop" viewBox="0 0 760 288">
      {@render svgDefs(desktopPrefix)}
      <rect width="760" height="288" fill={`url(#${desktopPrefix}-iso)`} />

      <path
        d={polyToD(DESKTOP_UPPER_PATH)}
        fill="none"
        stroke="rgba(148,163,184,0.16)"
        stroke-width="2"
        stroke-dasharray={upper.halted ? '5 4' : undefined}
      />
      <path
        d={polyToD(DESKTOP_LOWER_PATH)}
        fill="none"
        stroke="rgba(148,163,184,0.16)"
        stroke-width="2"
        stroke-dasharray={lower.halted ? '5 4' : undefined}
      />

      <path
        d={polyToD(upperDesktopPts)}
        fill="none"
        stroke={upper.accent}
        stroke-width={upper.strokeWidth}
        stroke-opacity={upper.strokeOpacity}
        stroke-dasharray={upper.halted ? '5 4' : undefined}
      />
      <path
        d={polyToD(lowerDesktopPts)}
        fill="none"
        stroke={lower.accent}
        stroke-width={lower.strokeWidth}
        stroke-opacity={lower.strokeOpacity}
        stroke-dasharray={lower.halted ? '5 4' : undefined}
      />

      <g transform="translate(252, 106)" opacity="0.88">
        <rect x={-upperWireLeftW / 2} y="-9.5" width={upperWireLeftW} height="19" rx="9.5" fill="#050d1d" stroke={upper.accent} stroke-opacity="0.4" />
        <text x="0" y="3.2" text-anchor="middle" fill="#cbd5e1" font-size="9.5" font-family="'JetBrains Mono', ui-monospace, monospace">{upper.wireLeftLabel}</text>
      </g>
      <g transform="translate(508, 106)" opacity="0.88">
        <rect x={-upperWireRightW / 2} y="-9.5" width={upperWireRightW} height="19" rx="9.5" fill="#050d1d" stroke="rgba(148,163,184,0.28)" />
        <text x="0" y="3.2" text-anchor="middle" fill="#cbd5e1" font-size="9.5" font-family="'JetBrains Mono', ui-monospace, monospace">{upper.wireRightLabel}</text>
      </g>
      <g transform="translate(252, 190)" opacity="0.88">
        <rect x={-lowerWireLeftW / 2} y="-9.5" width={lowerWireLeftW} height="19" rx="9.5" fill="#050d1d" stroke="rgba(74,222,128,0.38)" />
        <text x="0" y="3.2" text-anchor="middle" fill="#86efac" font-size="9.5" font-family="'JetBrains Mono', ui-monospace, monospace">{lower.wireLeftLabel}</text>
      </g>
      <g transform="translate(508, 190)" opacity="0.88">
        <rect x={-lowerWireRightW / 2} y="-9.5" width={lowerWireRightW} height="19" rx="9.5" fill="#050d1d" stroke="rgba(74,222,128,0.28)" />
        <text x="0" y="3.2" text-anchor="middle" fill="#86efac" font-size="9.5" font-family="'JetBrains Mono', ui-monospace, monospace">{lower.wireRightLabel}</text>
      </g>

      {#if upper.halted}
        <text x="324" y="88" text-anchor="middle" fill="var(--unknown)" font-size="14" font-weight="700">×</text>
      {/if}
      {#if lower.halted}
        <text x="324" y="216" text-anchor="middle" fill="var(--unknown)" font-size="14" font-weight="700">×</text>
      {/if}

      {@render endpointNodes(desktopPrefix, DIAMOND_NODES_DESKTOP.left, DIAMOND_NODES_DESKTOP.right, false)}
      {@render upperNode(desktopPrefix, DIAMOND_NODES_DESKTOP.top, false)}
      {@render lowerNode(desktopPrefix, DIAMOND_NODES_DESKTOP.bottom, false)}

      {#if lower.active && lower.t > 0.05}
        {@render packet(desktopPrefix, lowerPosDesktop, lowerTrail1Desktop, lowerTrail2Desktop, lower.t, lower.accent, lower.packetLabel, lower.packetDesktopW, false)}
      {/if}
      {#if upper.active && upper.t > 0.05}
        {@render packet(desktopPrefix, upperPosDesktop, upperTrail1Desktop, upperTrail2Desktop, upper.t, upper.accent, upper.packetLabel, upper.packetDesktopW, false)}
      {/if}
    </svg>

    <svg class="dfs-svg-mobile" viewBox="0 0 340 314">
      {@render svgDefs(mobilePrefix)}
      <rect width="340" height="314" fill={`url(#${mobilePrefix}-iso)`} />

      <path
        d={polyToD(MOBILE_UPPER_PATH)}
        fill="none"
        stroke="rgba(148,163,184,0.16)"
        stroke-width="2"
        stroke-dasharray={upper.halted ? '5 4' : undefined}
      />
      <path
        d={polyToD(MOBILE_LOWER_PATH)}
        fill="none"
        stroke="rgba(148,163,184,0.16)"
        stroke-width="2"
        stroke-dasharray={lower.halted ? '5 4' : undefined}
      />

      <path
        d={polyToD(upperMobilePts)}
        fill="none"
        stroke={upper.accent}
        stroke-width={upper.strokeWidth}
        stroke-opacity={upper.strokeOpacity}
        stroke-dasharray={upper.halted ? '5 4' : undefined}
      />
      <path
        d={polyToD(lowerMobilePts)}
        fill="none"
        stroke={lower.accent}
        stroke-width={lower.strokeWidth}
        stroke-opacity={lower.strokeOpacity}
        stroke-dasharray={lower.halted ? '5 4' : undefined}
      />

      <g transform="translate(114, 102)" opacity="0.88">
        <rect x={-upper.mobileWireW / 2} y="-8.5" width={upper.mobileWireW} height="17" rx="8.5" fill="#050d1d" stroke={upper.accent} stroke-opacity="0.4" />
        <text x="0" y="3" text-anchor="middle" fill="#cbd5e1" font-size="9" font-family="'JetBrains Mono', ui-monospace, monospace">{upper.mobileWireLabel}</text>
      </g>
      <g transform="translate(226, 102)" opacity="0.88">
        <rect x={-lower.mobileWireW / 2} y="-8.5" width={lower.mobileWireW} height="17" rx="8.5" fill="#050d1d" stroke="rgba(74,222,128,0.38)" />
        <text x="0" y="3" text-anchor="middle" fill="#86efac" font-size="9" font-family="'JetBrains Mono', ui-monospace, monospace">{lower.mobileWireLabel}</text>
      </g>

      {#if upper.halted}
        <text x="78" y="106" text-anchor="middle" fill="var(--unknown)" font-size="13" font-weight="700">×</text>
      {/if}
      {#if lower.halted}
        <text x="262" y="106" text-anchor="middle" fill="var(--unknown)" font-size="13" font-weight="700">×</text>
      {/if}

      {@render endpointNodes(mobilePrefix, DIAMOND_NODES_MOBILE.left, DIAMOND_NODES_MOBILE.right, true)}
      {@render upperNode(mobilePrefix, DIAMOND_NODES_MOBILE.top, true)}
      {@render lowerNode(mobilePrefix, DIAMOND_NODES_MOBILE.bottom, true)}

      {#if lower.active && lower.t > 0.05}
        {@render packet(mobilePrefix, lowerPosMobile, lowerTrail1Mobile, lowerTrail2Mobile, lower.t, lower.accent, lower.packetLabel, lower.packetMobileW, true)}
      {/if}
      {#if upper.active && upper.t > 0.05}
        {@render packet(mobilePrefix, upperPosMobile, upperTrail1Mobile, upperTrail2Mobile, upper.t, upper.accent, upper.packetLabel, upper.packetMobileW, true)}
      {/if}
    </svg>

    {#if inspectorInfo}
      <div class="dfs-inspector" role="status">
        <span>{inspectorInfo}</span>
        <button
          type="button"
          class="text-(--slate-400) hover:text-white px-1 cursor-pointer"
          aria-label={closeAria}
          onclick={onCloseInspector}
        >
          ×
        </button>
      </div>
    {/if}
  </div>
</figure>
