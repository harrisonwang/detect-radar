<svelte:options namespace="svg" />
<script lang="ts">
  import { handleSvgNodeKey, truncateSvgText, type Pt } from '../../lib/flowStage';

  type DefsProps = { kind: 'defs'; prefix: string };
  type EndpointsProps = {
    kind: 'endpoints';
    prefix: string;
    browserPos: Pt;
    judgePos: Pt;
    compact: boolean;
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
  };
  type PacketProps = {
    kind: 'packet';
    prefix: string;
    pos: { x: number; y: number };
    trail1: { x: number; y: number };
    trail2: { x: number; y: number };
    t: number;
    accent: string;
    label: string;
    w: number;
    compact: boolean;
  };
  type TowerProps = {
    kind: 'tower';
    prefix: string;
    pos: Pt;
    compact: boolean;
    tone: 'leak' | 'sig' | 'sky' | 'neutral';
    accent: string;
    dashed?: boolean;
    showRipple: boolean;
    showSignalArc?: boolean;
    selected: boolean;
    ariaLabel: string;
    title: string;
    sub: string;
    compactTitle: string;
    compactSub: string;
    monoSub?: boolean;
    onSelect: () => void;
  };
  type GatewayProps = {
    kind: 'gateway';
    prefix: string;
    pos: Pt;
    compact: boolean;
    hasIp: boolean;
    accent: string;
    dashed?: boolean;
    showRipple: boolean;
    selected: boolean;
    ariaLabel: string;
    title: string;
    compactTitle: string;
    sub: string;
    compactSub: string;
    monoSub?: boolean;
    onSelect: () => void;
  };

  type Props = DefsProps | EndpointsProps | PacketProps | TowerProps | GatewayProps;
  let props: Props = $props();
</script>

{#if props.kind === 'defs'}
  <defs>
    <pattern id={`${props.prefix}-iso`} width="40" height="23.09" patternUnits="userSpaceOnUse">
      <path d="M 20 0 L 40 11.545 L 20 23.09 L 0 11.545 Z" fill="none" stroke="var(--stage-grid)" stroke-width="0.8" />
    </pattern>
    <linearGradient id={`${props.prefix}-top`} x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="var(--stage-top-a)" /><stop offset="100%" stop-color="var(--stage-top-b)" />
    </linearGradient>
    <linearGradient id={`${props.prefix}-top-sig`} x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="var(--stage-top-sig-a)" /><stop offset="100%" stop-color="var(--stage-top-sig-b)" />
    </linearGradient>
    <linearGradient id={`${props.prefix}-top-warn`} x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="var(--stage-top-warn-a)" /><stop offset="100%" stop-color="var(--stage-top-warn-b)" />
    </linearGradient>
    <linearGradient id={`${props.prefix}-top-leak`} x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="var(--stage-top-leak-a)" /><stop offset="100%" stop-color="var(--stage-top-leak-b)" />
    </linearGradient>
    <linearGradient id={`${props.prefix}-left`} x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="var(--stage-left-a)" /><stop offset="100%" stop-color="var(--stage-left-b)" />
    </linearGradient>
    <linearGradient id={`${props.prefix}-right`} x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="var(--stage-right-a)" /><stop offset="100%" stop-color="var(--stage-right-b)" />
    </linearGradient>
    <linearGradient id={`${props.prefix}-screen`} x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="var(--stage-screen-a)" /><stop offset="100%" stop-color="var(--stage-screen-b)" />
    </linearGradient>
    <filter id={`${props.prefix}-glow`} x="-60%" y="-60%" width="220%" height="220%">
      <feGaussianBlur stdDeviation="3.2" result="blur" />
      <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
    </filter>
  </defs>
{:else if props.kind === 'endpoints'}
  {@const p = props}
  <g class="dfs-node-hit" role="button" tabindex="0" aria-label={p.browserAria} onclick={p.onSelectBrowser} onkeydown={(e) => handleSvgNodeKey(e, p.onSelectBrowser)} transform={`translate(${p.browserPos[0]}, ${p.browserPos[1]})`}>
    <ellipse cx="0" cy="18" rx="30" ry="11" fill="var(--stage-shadow)" />
    {#if p.browserSelected}
      <ellipse cx="0" cy="14" rx="35" ry="15" fill="none" stroke="var(--accent)" stroke-width="1.4" stroke-dasharray="4 3" />
    {/if}
    <polygon points="-24,6 0,-6 26,6 2,18" fill={`url(#${p.prefix}-top)`} stroke="var(--stage-stroke-hi)" stroke-width="0.9" />
    <polygon points="-24,6 2,18 2,22 -24,10" fill={`url(#${p.prefix}-left)`} stroke="var(--stage-stroke)" stroke-width="0.8" />
    <polygon points="2,18 26,6 26,10 2,22" fill={`url(#${p.prefix}-right)`} stroke="var(--stage-stroke-soft)" stroke-width="0.8" />
    <polygon points="-13,6 0,0 13,6 0,12" fill="var(--stage-keyboard)" />
    <polygon points="-24,6 -24,-20 0,-32 0,-6" fill="var(--stage-bezel)" stroke="var(--stage-bezel-stroke)" stroke-width="0.9" />
    <polygon points="-21,3 -21,-17 -3,-26 -3,-6" fill={`url(#${p.prefix}-screen)`} />
    <line x1="-18" y1="-12" x2="-7" y2="-17" stroke="var(--accent)" stroke-width="1.3" stroke-linecap="round" opacity="0.9" />
    <line x1="-18" y1="-8" x2="-10" y2="-12" stroke="var(--text-muted)" stroke-width="1.1" stroke-linecap="round" opacity="0.65" />
    <circle cx="0" cy="14" r="28" fill="transparent" />
    <text x="0" y={p.compact ? 34 : 38} text-anchor="middle" fill="var(--stage-label)" font-size={p.compact ? 11.5 : 12} font-weight="600">{p.browserLabel}</text>
  </g>
  <g class="dfs-node-hit" role="button" tabindex="0" aria-label={p.judgeAria} onclick={p.onSelectJudge} onkeydown={(e) => handleSvgNodeKey(e, p.onSelectJudge)} transform={`translate(${p.judgePos[0]}, ${p.judgePos[1]})`}>
    <ellipse cx="0" cy="20" rx="30" ry="11" fill="var(--stage-shadow)" />
    {#if p.showJudgeRipple}
      {@const pulseRx = p.verdictPulsing ? (p.compact ? 22 + 12 * p.verdictPulseT : 26 + 15 * p.verdictPulseT) : p.compact ? 34 : 38}
      {@const pulseRy = p.verdictPulsing ? (p.compact ? 8 + 4.5 * p.verdictPulseT : 10 + 6.5 * p.verdictPulseT) : p.compact ? 12 : 16}
      <ellipse cx="0" cy="14" rx={pulseRx} ry={pulseRy} fill="none" stroke={p.judgeAccent} stroke-width="1.5" opacity={p.verdictPulsing ? 0.85 - 0.35 * p.verdictPulseT : 0.65} />
      <ellipse cx="0" cy="14" rx={p.compact ? 24 : 28} ry={p.compact ? 9 : 11.5} fill="none" stroke={p.judgeAccent} stroke-width="1.2" opacity="0.85" />
    {/if}
    {#if p.judgeSelected}
      <ellipse cx="0" cy="14" rx={p.compact ? 36 : 40} ry={p.compact ? 13 : 17} fill="none" stroke="var(--accent)" stroke-width="1.4" stroke-dasharray="4 3" />
    {/if}
    <polygon points="0,-10 24,2 0,14 -24,2" fill={`url(#${p.prefix}-top)`} stroke={p.judgeAccent} stroke-width="0.9" stroke-opacity="0.7" />
    <polygon points="-24,2 0,14 0,20 -24,8" fill={`url(#${p.prefix}-left)`} stroke="var(--stage-stroke)" stroke-width="0.8" />
    <polygon points="0,14 24,2 24,8 0,20" fill={`url(#${p.prefix}-right)`} stroke="var(--stage-stroke-soft)" stroke-width="0.8" />
    <circle cx="0" cy="-8" r="11" fill="var(--stage-badge-bg)" stroke={p.judgeAccent} stroke-width="1.4" />
    <circle cx="0" cy="-8" r="4.5" fill={p.judgeAccent} opacity="0.95" />
    <path d="M 0 -22 V -16 M 0 0 V 6 M -14 -8 H -8 M 8 -8 H 14" stroke={p.judgeAccent} stroke-width="1.5" stroke-linecap="round" />
    <circle cx="0" cy="0" r="32" fill="transparent" />
    <text x="0" y={p.compact ? 40 : 44} text-anchor="middle" fill="var(--stage-label)" font-size={p.compact ? 11.5 : 12} font-weight="600" paint-order="stroke" stroke="var(--stage-halo)" stroke-width="4" stroke-linejoin="round">{p.judgeLabel}</text>
    <text x="0" y={p.compact ? 54 : 59} text-anchor="middle" fill={p.judgeAccent} font-size="10.5" font-weight="600" paint-order="stroke" stroke="var(--stage-halo)" stroke-width="3.5" stroke-linejoin="round">{p.judgeVerdictTitle}</text>
  </g>
{:else if props.kind === 'packet'}
  {@const p = props}
  {@const outerW = p.w + 4}
  {@const innerH = p.compact ? 16 : 18}
  {@const outerH = p.compact ? 20 : 22}
  {#if p.t > 0.09 && p.t < 0.98}
    <circle cx={p.trail2.x} cy={p.trail2.y} r={p.compact ? 2 : 2.2} fill={p.accent} opacity="0.24" />
    <circle cx={p.trail1.x} cy={p.trail1.y} r={p.compact ? 3 : 3.2} fill={p.accent} opacity="0.46" />
  {/if}
  <g transform={`translate(${p.pos.x}, ${p.pos.y})`} filter={`url(#${p.prefix}-glow)`}>
    <rect x={-outerW / 2} y={-outerH / 2} width={outerW} height={outerH} rx={outerH / 2} fill={p.accent} opacity={p.compact ? 0.24 : 0.22} />
    <rect x={-p.w / 2} y={-innerH / 2} width={p.w} height={innerH} rx={innerH / 2} fill="var(--stage-packet-bg)" stroke={p.accent} stroke-width={p.compact ? 1.4 : 1.45} />
    <text x="0" y={p.compact ? 3 : 3.3} text-anchor="middle" fill="var(--stage-label)" font-size={p.compact ? 8.8 : 9.5} font-weight="700" font-family="'JetBrains Mono', ui-monospace, monospace">{p.label}</text>
  </g>
{:else if props.kind === 'tower'}
  {@const p = props}
  {@const isLeak = p.tone === 'leak'}
  {@const shadowFill = isLeak ? 'var(--leak-soft)' : p.tone === 'sig' ? 'var(--sig-soft)' : p.tone === 'sky' ? 'var(--info-soft)' : 'var(--stage-shadow)'}
  {@const topFill = isLeak ? `url(#${p.prefix}-top-leak)` : p.tone === 'sig' ? `url(#${p.prefix}-top-sig)` : `url(#${p.prefix}-top)`}
  {@const titleFill = isLeak ? 'var(--leak-text)' : 'var(--stage-label)'}
  {@const subFill = isLeak ? 'var(--leak)' : 'var(--text-muted)'}
  {@const subFont = p.monoSub ? "'JetBrains Mono', ui-monospace, monospace" : undefined}
  <g class="dfs-node-hit" role="button" tabindex="0" aria-label={p.ariaLabel} onclick={p.onSelect} onkeydown={(e) => handleSvgNodeKey(e, p.onSelect)} transform={`translate(${p.pos[0]}, ${p.pos[1]})`}>
    <ellipse cx="0" cy="20" rx="30" ry="11" fill={shadowFill} />
    {#if p.showRipple}
      <ellipse cx="0" cy="18" rx="35" ry="13" fill="none" stroke={p.accent} stroke-width="1.6" opacity="0.72" />
    {/if}
    {#if p.selected}
      <ellipse cx="0" cy="16" rx="36" ry="15" fill="none" stroke="var(--accent)" stroke-width="1.4" stroke-dasharray="4 3" />
    {/if}
    <polygon points="0,-24 22,-13 0,-2 -22,-13" fill={topFill} stroke={p.accent} stroke-width="0.95" stroke-dasharray={p.dashed ? '3 2' : undefined} stroke-opacity="0.82" />
    <polygon points="-22,-13 0,-2 0,18 -22,7" fill={`url(#${p.prefix}-left)`} stroke={isLeak ? 'var(--leak-border)' : 'var(--stage-stroke)'} stroke-width="0.85" />
    <polygon points="0,-2 22,-13 22,7 0,18" fill={`url(#${p.prefix}-right)`} stroke={isLeak ? 'var(--leak-border)' : 'var(--stage-stroke-soft)'} stroke-width="0.85" />
    <line x1="0" y1="-13" x2="0" y2="-28" stroke={p.accent} stroke-width="1.6" stroke-linecap="round" />
    <circle cx="0" cy="-29" r="2.8" fill={p.accent} />
    {#if p.showSignalArc !== false}
      <path d="M -9 -24 A 11 5 0 0 1 9 -24" fill="none" stroke={p.accent} stroke-width="1.1" opacity="0.65" />
    {/if}
    <circle cx="-11" cy="3" r="2" fill={p.accent} />
    <circle cx="-5" cy="6" r="1.5" fill="var(--text-muted)" opacity="0.65" />
    <circle cx="0" cy="0" r="30" fill="transparent" />
    {#if p.compact}
      <text x="0" y="36" text-anchor="middle" class="dfs-tower-title" fill={titleFill} font-size="11.5" font-weight="600">{truncateSvgText(p.compactTitle, 13.5)}</text>
      <text x="0" y="51" text-anchor="middle" class="dfs-tower-sub" fill={subFill} font-size="10.5" font-family={subFont}>{truncateSvgText(p.compactSub, 14)}</text>
    {:else}
      <text x="0" y="-52" text-anchor="middle" class="dfs-tower-title" fill={titleFill} font-size="12" font-weight="600">{truncateSvgText(p.title, 28)}</text>
      <text x="0" y="-37" text-anchor="middle" class="dfs-tower-sub" fill={subFill} font-size="10.5" font-family={subFont}>{truncateSvgText(p.sub, 30)}</text>
    {/if}
  </g>
{:else}
  {@const p = props}
  {@const subFont = p.monoSub ? "'JetBrains Mono', ui-monospace, monospace" : undefined}
  <g class="dfs-node-hit" role="button" tabindex="0" aria-label={p.ariaLabel} onclick={p.onSelect} onkeydown={(e) => handleSvgNodeKey(e, p.onSelect)} transform={`translate(${p.pos[0]}, ${p.pos[1]})`}>
    <ellipse cx="0" cy="20" rx="28" ry="10" fill={p.hasIp ? 'var(--sig-soft)' : 'var(--stage-shadow)'} />
    {#if p.showRipple}
      <ellipse cx="0" cy="18" rx="34" ry="13" fill="none" stroke="var(--sig)" stroke-width="1.5" opacity="0.65" />
    {/if}
    {#if p.selected}
      <ellipse cx="0" cy="16" rx="35" ry="14" fill="none" stroke="var(--accent)" stroke-width="1.4" stroke-dasharray="4 3" />
    {/if}
    <polygon points="0,-28 21,-18 0,-8 -21,-18" fill={p.hasIp ? `url(#${p.prefix}-top-sig)` : `url(#${p.prefix}-top)`} stroke={p.accent} stroke-width="0.9" stroke-dasharray={p.dashed ? '3 2' : undefined} stroke-opacity={p.hasIp ? 0.78 : 0.45} />
    <polygon points="-21,-18 0,-8 0,18 -21,8" fill={`url(#${p.prefix}-left)`} stroke="var(--stage-stroke)" stroke-width="0.85" />
    <polygon points="0,-8 21,-18 21,8 0,18" fill={`url(#${p.prefix}-right)`} stroke="var(--stage-stroke-soft)" stroke-width="0.85" />
    <line x1="-16" y1="-10" x2="-4" y2="-4" stroke={p.accent} stroke-width="1.8" stroke-linecap="round" opacity={p.hasIp ? 0.92 : 0.4} />
    <line x1="-16" y1="-2" x2="-4" y2="4" stroke="var(--info)" stroke-width="1.4" stroke-linecap="round" opacity="0.55" />
    <line x1="-16" y1="6" x2="-4" y2="12" stroke="var(--text-dim)" stroke-width="1.4" stroke-linecap="round" opacity="0.55" />
    <circle cx="0" cy="0" r="30" fill="transparent" />
    {#if p.compact}
      <text x="0" y="36" text-anchor="middle" fill="var(--stage-label)" font-size="11.5" font-weight="600">{truncateSvgText(p.compactTitle, 13.5)}</text>
      <text x="0" y="51" text-anchor="middle" fill="var(--text-muted)" font-size="10.5" font-family={subFont}>{truncateSvgText(p.compactSub, 14)}</text>
    {:else}
      <text x="0" y="38" text-anchor="middle" fill="var(--stage-label)" font-size="12" font-weight="600">{truncateSvgText(p.title, 26)}</text>
      <text x="0" y="53" text-anchor="middle" fill="var(--text-muted)" font-size="10.5" font-family={subFont}>{p.sub}</text>
    {/if}
  </g>
{/if}
