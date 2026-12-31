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
    pillWidth,
    pointAlong,
    polyToD,
    type Pt,
  } from '../../lib/flowStage';
  import FlowStagePrimitives from './FlowStagePrimitives.svelte';

  interface FlowTrackConfig {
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
    idPrefix, ariaSummary, busy, statusAccent, statusText, upper, lower,
    browserLabel, browserAria, browserSelected, onSelectBrowser,
    judgeLabel, judgeAria, judgeSelected, judgeAccent, judgeVerdictTitle,
    showJudgeRipple, verdictPulsing, verdictPulseT, onSelectJudge,
    inspectorInfo, closeAria, onCloseInspector, upperNode, lowerNode,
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

  const trail = (pts: readonly Pt[], t: number) => ({
    pos: pointAlong(pts, t),
    trail1: pointAlong(pts, t - 0.028),
    trail2: pointAlong(pts, t - 0.054),
  });
  let uDesk = $derived(trail(upperDesktopPts, upper.t));
  let lDesk = $derived(trail(lowerDesktopPts, lower.t));
  let uMob = $derived(trail(upperMobilePts, upper.t));
  let lMob = $derived(trail(lowerMobilePts, lower.t));
</script>

<figure class="dfs-stage" aria-label={ariaSummary}>
  <figcaption class="sr-only">{ariaSummary}</figcaption>

  {#if busy}
    <div class="dfs-status">
      <span aria-hidden="true" class="dot" style:background={statusAccent} style:--_soft="transparent"></span>
      <span>{statusText}</span>
    </div>
  {/if}

  <div class="dfs-canvas-wrap">
    <svg class="dfs-svg-desktop" viewBox="0 0 760 288">
      <FlowStagePrimitives kind="defs" prefix={desktopPrefix} />
      <rect width="760" height="288" fill={`url(#${desktopPrefix}-iso)`} />
      <path d={polyToD(DESKTOP_UPPER_PATH)} fill="none" stroke="var(--border-muted)" stroke-width="2" stroke-dasharray={upper.halted ? '5 4' : undefined} />
      <path d={polyToD(DESKTOP_LOWER_PATH)} fill="none" stroke="var(--border-muted)" stroke-width="2" stroke-dasharray={lower.halted ? '5 4' : undefined} />
      <path d={polyToD(upperDesktopPts)} fill="none" stroke={upper.accent} stroke-width={upper.strokeWidth} stroke-opacity={upper.strokeOpacity} stroke-dasharray={upper.halted ? '5 4' : undefined} />
      <path d={polyToD(lowerDesktopPts)} fill="none" stroke={lower.accent} stroke-width={lower.strokeWidth} stroke-opacity={lower.strokeOpacity} stroke-dasharray={lower.halted ? '5 4' : undefined} />
      <g class="dfs-wire-pill" transform="translate(252, 106)" opacity="0.92">
        <rect x={-upperWireLeftW / 2} y="-9.5" width={upperWireLeftW} height="19" rx="9.5" fill="var(--stage-badge-bg)" stroke={upper.accent} stroke-opacity="0.4" />
        <text x="0" y="3.2" text-anchor="middle" fill="var(--text-secondary)" font-size="9.5" font-family="'JetBrains Mono', ui-monospace, monospace">{upper.wireLeftLabel}</text>
      </g>
      <g class="dfs-wire-pill" transform="translate(508, 106)" opacity="0.92">
        <rect x={-upperWireRightW / 2} y="-9.5" width={upperWireRightW} height="19" rx="9.5" fill="var(--stage-badge-bg)" stroke="var(--border-default)" />
        <text x="0" y="3.2" text-anchor="middle" fill="var(--text-secondary)" font-size="9.5" font-family="'JetBrains Mono', ui-monospace, monospace">{upper.wireRightLabel}</text>
      </g>
      <g class="dfs-wire-pill" transform="translate(252, 190)" opacity="0.92">
        <rect x={-lowerWireLeftW / 2} y="-9.5" width={lowerWireLeftW} height="19" rx="9.5" fill="var(--stage-badge-bg)" stroke="var(--sig-border)" />
        <text x="0" y="3.2" text-anchor="middle" fill="var(--sig)" font-size="9.5" font-family="'JetBrains Mono', ui-monospace, monospace">{lower.wireLeftLabel}</text>
      </g>
      <g class="dfs-wire-pill" transform="translate(508, 190)" opacity="0.92">
        <rect x={-lowerWireRightW / 2} y="-9.5" width={lowerWireRightW} height="19" rx="9.5" fill="var(--stage-badge-bg)" stroke="var(--sig-border)" />
        <text x="0" y="3.2" text-anchor="middle" fill="var(--sig)" font-size="9.5" font-family="'JetBrains Mono', ui-monospace, monospace">{lower.wireRightLabel}</text>
      </g>
      {#if upper.halted}<text x="324" y="88" text-anchor="middle" fill="var(--unknown)" font-size="14" font-weight="700">×</text>{/if}
      {#if lower.halted}<text x="324" y="216" text-anchor="middle" fill="var(--unknown)" font-size="14" font-weight="700">×</text>{/if}
      <FlowStagePrimitives
        kind="endpoints" prefix={desktopPrefix} browserPos={DIAMOND_NODES_DESKTOP.left} judgePos={DIAMOND_NODES_DESKTOP.right} compact={false}
        {browserLabel} {browserAria} {browserSelected} {onSelectBrowser}
        {judgeLabel} {judgeAria} {judgeSelected} {judgeAccent} {judgeVerdictTitle}
        {showJudgeRipple} {verdictPulsing} {verdictPulseT} {onSelectJudge}
      />
      {@render upperNode(desktopPrefix, DIAMOND_NODES_DESKTOP.top, false)}
      {@render lowerNode(desktopPrefix, DIAMOND_NODES_DESKTOP.bottom, false)}
      {#if lower.active && lower.t > 0.05}
        <FlowStagePrimitives kind="packet" prefix={desktopPrefix} {...lDesk} t={lower.t} accent={lower.accent} label={lower.packetLabel} w={lower.packetDesktopW} compact={false} />
      {/if}
      {#if upper.active && upper.t > 0.05}
        <FlowStagePrimitives kind="packet" prefix={desktopPrefix} {...uDesk} t={upper.t} accent={upper.accent} label={upper.packetLabel} w={upper.packetDesktopW} compact={false} />
      {/if}
    </svg>

    <svg class="dfs-svg-mobile" viewBox="0 0 340 314">
      <FlowStagePrimitives kind="defs" prefix={mobilePrefix} />
      <rect width="340" height="314" fill={`url(#${mobilePrefix}-iso)`} />
      <path d={polyToD(MOBILE_UPPER_PATH)} fill="none" stroke="var(--border-muted)" stroke-width="2" stroke-dasharray={upper.halted ? '5 4' : undefined} />
      <path d={polyToD(MOBILE_LOWER_PATH)} fill="none" stroke="var(--border-muted)" stroke-width="2" stroke-dasharray={lower.halted ? '5 4' : undefined} />
      <path d={polyToD(upperMobilePts)} fill="none" stroke={upper.accent} stroke-width={upper.strokeWidth} stroke-opacity={upper.strokeOpacity} stroke-dasharray={upper.halted ? '5 4' : undefined} />
      <path d={polyToD(lowerMobilePts)} fill="none" stroke={lower.accent} stroke-width={lower.strokeWidth} stroke-opacity={lower.strokeOpacity} stroke-dasharray={lower.halted ? '5 4' : undefined} />
      <g class="dfs-wire-pill" transform="translate(114, 102)" opacity="0.92">
        <rect x={-upper.mobileWireW / 2} y="-8.5" width={upper.mobileWireW} height="17" rx="8.5" fill="var(--stage-badge-bg)" stroke={upper.accent} stroke-opacity="0.4" />
        <text x="0" y="3" text-anchor="middle" fill="var(--text-secondary)" font-size="9" font-family="'JetBrains Mono', ui-monospace, monospace">{upper.mobileWireLabel}</text>
      </g>
      <g class="dfs-wire-pill" transform="translate(226, 102)" opacity="0.92">
        <rect x={-lower.mobileWireW / 2} y="-8.5" width={lower.mobileWireW} height="17" rx="8.5" fill="var(--stage-badge-bg)" stroke="var(--sig-border)" />
        <text x="0" y="3" text-anchor="middle" fill="var(--sig)" font-size="9" font-family="'JetBrains Mono', ui-monospace, monospace">{lower.mobileWireLabel}</text>
      </g>
      {#if upper.halted}<text x="85" y="106" text-anchor="middle" fill="var(--unknown)" font-size="13" font-weight="700">×</text>{/if}
      {#if lower.halted}<text x="255" y="106" text-anchor="middle" fill="var(--unknown)" font-size="13" font-weight="700">×</text>{/if}
      <FlowStagePrimitives
        kind="endpoints" prefix={mobilePrefix} browserPos={DIAMOND_NODES_MOBILE.left} judgePos={DIAMOND_NODES_MOBILE.right} compact={true}
        {browserLabel} {browserAria} {browserSelected} {onSelectBrowser}
        {judgeLabel} {judgeAria} {judgeSelected} {judgeAccent} {judgeVerdictTitle}
        {showJudgeRipple} {verdictPulsing} {verdictPulseT} {onSelectJudge}
      />
      {@render upperNode(mobilePrefix, DIAMOND_NODES_MOBILE.top, true)}
      {@render lowerNode(mobilePrefix, DIAMOND_NODES_MOBILE.bottom, true)}
      {#if lower.active && lower.t > 0.05}
        <FlowStagePrimitives kind="packet" prefix={mobilePrefix} {...lMob} t={lower.t} accent={lower.accent} label={lower.packetLabel} w={lower.packetMobileW} compact={true} />
      {/if}
      {#if upper.active && upper.t > 0.05}
        <FlowStagePrimitives kind="packet" prefix={mobilePrefix} {...uMob} t={upper.t} accent={upper.accent} label={upper.packetLabel} w={upper.packetMobileW} compact={true} />
      {/if}
    </svg>

    {#if inspectorInfo}
      <div class="dfs-inspector" role="status">
        <span>{inspectorInfo}</span>
        <button type="button" class="text-(--text-muted) hover:text-(--text-strong) px-1 cursor-pointer" aria-label={closeAria} onclick={onCloseInspector}>×</button>
      </div>
    {/if}
  </div>
</figure>
