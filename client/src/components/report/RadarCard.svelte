<script lang="ts">
  import type { Locale } from '../../i18n';
  import type { RadarSummary } from '../../lib/radarProjection';
  import { QUADRANT_META, type RadarQuadrantId } from '../../lib/radarSolver';
  import type { Finding } from '../../lib/reportTypes';
  import type { SnapshotBlip } from '../../lib/scanHistory';
  import type { ScanScenario } from '../../lib/types';
  import {
    beamCorePath,
    beamTrailPath,
    createRadarController,
    cx,
    cy,
    DIAL_TICKS,
    H,
    R_inner,
    R_middle,
    R_outer,
    RADAR_THEME_COLORS,
    radarRingTheme,
    rimArcPath,
    sectorPath,
    sx,
    sy,
    W,
  } from '../../features/radar';
  import RadarBlipLayer from './RadarBlipLayer.svelte';

  interface Props {
    locale?: Locale;
    scenario?: ScanScenario;
    summary: RadarSummary | null;
    scanId?: string;
    isScanning?: boolean;
    liveReady?: boolean;
    dnsPending?: boolean;
    scanStageLabel?: string;
    findings?: Finding[];
    revealed?: boolean;
    prevBlips?: SnapshotBlip[];
    hasPrevScan?: boolean;
    externalFocusId?: string | null;
    onBlipFocus?: (blipId: string | null) => void;
    onLocate?: (target: { blipId?: string; quadrant: RadarQuadrantId }) => void;
  }

  let {
    locale = 'zh-CN',
    scenario = 'strict',
    summary,
    scanId = '',
    isScanning = false,
    liveReady = false,
    dnsPending = false,
    scanStageLabel = '',
    findings = [],
    revealed = true,
    prevBlips = [],
    hasPrevScan = false,
    externalFocusId = null,
    onBlipFocus,
    onLocate,
  }: Props = $props();

  const uid = $props.id();
  const beamTrailGradId = `radar-trail-${uid}`;
  const beamCoreGradId = `radar-core-${uid}`;
  const beamLineGradId = `radar-line-${uid}`;

  const r = createRadarController({
    uid,
    locale: () => locale,
    scenario: () => scenario,
    summary: () => summary,
    scanId: () => scanId,
    isScanning: () => isScanning,
    liveReady: () => liveReady,
    dnsPending: () => dnsPending,
    scanStageLabel: () => scanStageLabel,
    findings: () => findings,
    revealed: () => revealed,
    prevBlips: () => prevBlips,
    hasPrevScan: () => hasPrevScan,
    externalFocusId: () => externalFocusId,
    onBlipFocus: () => onBlipFocus,
    onLocate: () => onLocate,
  });

  let tipStyle = $derived.by(() => {
    const node = r.tipNode;
    if (!node) return '';
    const left = Math.min(70, Math.max(30, (node.dx / W) * 100));
    return `left:${left.toFixed(2)}%; top:${((node.dy / H) * 100).toFixed(2)}%;`;
  });
  let tipAbove = $derived(Boolean(r.tipNode && r.tipNode.dy > cy));
</script>

<div
  class="glass-card grade-card rounded-xl select-none overflow-hidden lg:min-h-[428px] flex flex-col"
  data-grade={r.cardTone}
  data-nosnippet
  role="region"
  aria-label={r.settled ? `${r.m.home.radarAria} ${r.activeGrade}: ${r.titleText}` : r.m.home.radarAria}
>
  <div class="px-4 pt-3.5 pb-1.5 sm:px-5 sm:pt-5 sm:pb-2">
    <div class="flex items-center gap-3.5 min-w-0">
      {#key r.settled ? r.activeGrade : isScanning ? 'scanning' : 'idle'}
        <span
          class="radar-grade-glyph shrink-0 {r.isDoubleGlyph ? 'is-double' : ''} {isScanning ? 'grade-letter-pulse' : r.settled ? 'grade-letter-settle' : ''}"
          style="color:{r.gradeColor}"
          aria-hidden="true"
        >{r.activeGrade}</span>
      {/key}

      <div class="min-w-0 flex-1">
        <p class="text-lg font-bold leading-snug tracking-tight truncate {r.settled ? 'text-(--text-strong)' : 'text-(--text-secondary)'}" title={r.titleText}>{r.titleText}</p>
        <p class="text-[12.5px] text-(--text-muted) leading-snug mt-0.5 truncate">
          {#if isScanning && r.liveActive}
            {r.gr.radarSub.parts.anomalyPrefix}{#key r.liveCount}<span class="font-semibold tnum radar-count-tick" style="color:{r.liveCountColor}">{r.liveCount}</span>{/key}{r.gr.radarSub.parts.anomalyUnit(r.liveCount)}{#if dnsPending}{' · '}{r.gr.radarSub.dnsPending}{/if}
          {:else if isScanning}
            {scanStageLabel || r.gr.radarSub.scanning}
          {:else if !r.gradeInfo}
            {r.gr.radarSub.idle}
          {:else if r.activeGrade === '?'}
            {#if r.outerUnknownCount > 0}
              {r.gr.radarSub.parts.incompletePrefix}<span class="font-semibold text-(--text-secondary) tnum">{r.outerUnknownCount}</span>{r.gr.radarSub.parts.incompleteSuffix}
            {:else}
              {r.gr.radarSub.limitedExit}
            {/if}
          {:else}
            {r.gr.radarSub.parts.anomalyPrefix}<span class="font-semibold tnum" style="color:{r.countColor}">{r.anomalyCount}</span>{r.gr.radarSub.parts.anomalyUnit(r.anomalyCount)}{#if r.outerHintCount > 0}{' · '}<span class="font-semibold tnum" style="color:var(--info-text)">{r.outerHintCount}</span>{r.gr.radarSub.parts.hintUnit(r.outerHintCount)}{/if}{#if r.outerUnknownCount > 0}{r.gr.radarSub.parts.unmeasuredPart(r.outerUnknownCount)}{/if}
          {/if}
        </p>
      </div>
    </div>
  </div>

  <div class="flex-1 flex items-center justify-center pt-0.5 px-3 pb-2.5 sm:pt-1 sm:pb-4">
    <div class="relative w-full max-w-[264px] sm:max-w-[336px] mx-auto" bind:this={r.wrapEl}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        class="w-full h-auto block overflow-visible"
        class:is-interactive={r.interactive}
        role={r.interactive ? 'group' : 'img'}
        aria-label={r.settled ? `${r.activeGrade} ${r.titleText}: ${r.gradeInfo ? r.gradeInfo.subtitle : ''}` : r.m.home.radarAria}
        onclick={(e) => { if (!(e.target instanceof Element) || !e.target.closest('.radar-blip-node')) r.pinnedId = null; }}
      >
        <defs>
          <linearGradient id={beamTrailGradId} gradientUnits="userSpaceOnUse" x1={cx - 72} y1={cy} x2={cx - 26} y2={cy + 88}>
            <stop offset="0%" stop-color={r.beamColor} stop-opacity="0.22" />
            <stop offset="38%" stop-color={r.beamColor} stop-opacity="0.085" />
            <stop offset="76%" stop-color={r.beamColor} stop-opacity="0.02" />
            <stop offset="100%" stop-color={r.beamColor} stop-opacity="0" />
          </linearGradient>
          <linearGradient id={beamCoreGradId} gradientUnits="userSpaceOnUse" x1={cx - 74} y1={cy} x2={cx - 64} y2={cy + 30}>
            <stop offset="0%" stop-color={r.beamColor} stop-opacity="0.24" />
            <stop offset="100%" stop-color={r.beamColor} stop-opacity="0" />
          </linearGradient>
          <linearGradient id={beamLineGradId} gradientUnits="userSpaceOnUse" x1={cx} y1={cy} x2={sx} y2={sy}>
            <stop offset="0%" stop-color={r.beamColor} stop-opacity="0.16" />
            <stop offset="45%" stop-color={r.beamColor} stop-opacity="0.72" />
            <stop offset="100%" stop-color={r.beamColor} stop-opacity="0.96" />
          </linearGradient>
        </defs>

        {#each QUADRANT_META as q}
          {@const cleanLocked = r.showCleanLock(q.id)}
          {#if r.interactive && onLocate}
            <text
              x={q.labelX} y={q.labelY} text-anchor={q.anchor}
              class="radar-quadrant-label is-link" class:is-clean={cleanLocked}
              font-size="11.5" font-weight="500" role="button" tabindex="0"
              aria-label={r.gr.tip.locateSection(r.cornerLabels[q.id])}
              onclick={() => r.locateQuadrant(q.id)}
              onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); r.locateQuadrant(q.id); } }}
            >{r.cornerLabels[q.id]}</text>
          {:else}
            <text
              x={q.labelX} y={q.labelY} text-anchor={q.anchor}
              class="radar-quadrant-label" class:is-clean={cleanLocked} class:is-lit={r.activeBeamQuadrant === q.id}
              font-size="11.5" font-weight="500"
            >{r.cornerLabels[q.id]}</text>
          {/if}
        {/each}

        <circle {cx} {cy} r={R_outer} fill="var(--radar-dial-bg)" stroke="var(--radar-ring)" stroke-width="1.2" />
        {#each DIAL_TICKS as t}
          {@const tickClean = Boolean(t.quadrant && r.showCleanLock(t.quadrant))}
          <line x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} class="radar-rim-tick" class:is-clean={tickClean} stroke={tickClean ? 'var(--sig)' : t.cardinal ? 'var(--radar-tick-cardinal)' : 'var(--radar-tick)'} stroke-opacity={tickClean ? 0.5 : 1} stroke-width={t.cardinal ? '1.15' : '0.95'} />
        {/each}
        {#each QUADRANT_META as q}
          {#if r.showCleanLock(q.id)}
            <path d={rimArcPath(q.qBase)} fill="none" stroke="var(--sig)" stroke-opacity="0.58" stroke-width="1.55" stroke-linecap="round" class="radar-clean-arc" />
          {/if}
        {/each}
        <circle {cx} {cy} r={R_middle} fill="none" stroke="var(--radar-ring-soft)" stroke-width="1" stroke-dasharray="2.2 3" />
        <circle {cx} {cy} r={R_inner} fill="none" stroke="var(--radar-ring)" stroke-width="1" />
        <line x1={cx - R_outer} y1={cy} x2={cx + R_outer} y2={cy} stroke="var(--radar-axis)" stroke-width="1" />
        <line x1={cx} y1={cy - R_outer} x2={cx} y2={cy + R_outer} stroke="var(--radar-axis)" stroke-width="1" />

        {#if isScanning}
          <circle {cx} {cy} r={R_outer - 1} fill="none" stroke={RADAR_THEME_COLORS.emerald} stroke-width="1.15" class="radar-sonar-pulse" style={`transform-origin: ${cx}px ${cy}px;`} />
        {/if}
        {#each QUADRANT_META as q}
          {#if r.flashEpochs[q.id] > 0}
            {#key r.flashEpochs[q.id]}
              <path d={sectorPath(q.qBase)} fill={RADAR_THEME_COLORS.emerald} class="radar-clean-flash" />
            {/key}
          {/if}
        {/each}
        {#if r.isAllClear && r.allClearEpoch > 0}
          {#key r.allClearEpoch}
            <circle {cx} {cy} r={R_outer - 1} fill="none" stroke={RADAR_THEME_COLORS.emerald} stroke-width="1.4" class="radar-all-clear-ring" style={`transform-origin: ${cx}px ${cy}px;`} />
          {/key}
        {/if}

        <g class="radar-beam-wrap" class:radar-beam-fade={r.beamFading} style={`opacity: ${r.beamOpacity}; transform-origin: ${cx}px ${cy}px; transform: rotate(${r.beamDeg}deg);`}>
          <g transform={`translate(0 ${cy}) scale(1 ${r.trailScale}) translate(0 ${-cy})`}>
            <path d={beamTrailPath} fill={`url(#${beamTrailGradId})`} />
            <path d={beamCorePath} fill={`url(#${beamCoreGradId})`} />
          </g>
          <line x1={cx} y1={cy} x2={sx} y2={sy} stroke={r.beamColor} stroke-width="4" stroke-opacity="0.14" stroke-linecap="round" />
          <line x1={cx} y1={cy} x2={sx} y2={sy} stroke={`url(#${beamLineGradId})`} stroke-width="1.5" stroke-linecap="round" />
          <circle cx={sx} cy={sy} r="1.6" fill={r.beamColor} fill-opacity="0.88" />
        </g>

        <g class="radar-origin" class:is-pure={r.isPure}>
          <line x1={cx - 4.5} y1={cy} x2={cx + 4.5} y2={cy} stroke={r.originStroke} stroke-width="1.1" />
          <line x1={cx} y1={cy - 4.5} x2={cx} y2={cy + 4.5} stroke={r.originStroke} stroke-width="1.1" />
          <circle {cx} {cy} r="2.1" fill={r.originStroke} />
        </g>

        <RadarBlipLayer
          solvedBlips={r.solvedBlips}
          solvedGhosts={r.solvedGhosts}
          blipGroupKey={r.blipGroupKey}
          settled={r.settled}
          liveActive={r.liveActive}
          liveDnsPending={r.liveDnsPending}
          ghostPassActive={r.ghostPassActive}
          sweepMode={r.sweepMode}
          detectedSet={r.detectedSet}
          sweptGhostSet={r.sweptGhostSet}
          resolvedGhostSet={r.resolvedGhostSet}
          pingArmedPassId={r.pingArmedPassId}
          interactive={r.interactive}
          activeId={r.activeId}
          tipId={r.tipId}
          pinnedId={r.pinnedId}
          {externalFocusId}
          focusPingEpoch={r.focusPingEpoch}
          tipDomId={r.tipDomId}
          isNewAnomalyBlip={r.isNewAnomalyBlip}
          blipAria={r.blipAria}
          onHover={(id) => { r.hoverId = id; }}
          onTogglePin={r.togglePin}
          onBlipKey={r.handleBlipKey}
        />
      </svg>

      {#if r.tipNode}
        {#key r.tipNode.id}
          <div id={r.tipDomId} role="tooltip" class="radar-tip" class:is-above={tipAbove} class:is-pinned={r.tipPinned} style={tipStyle}>
            <p class="radar-tip-title" style="color:{radarRingTheme(r.tipNode.ring).text}">{r.tipTitle}</p>
            {#each r.tipLines as line}
              <p class="radar-tip-fact">{line}</p>
            {/each}
            {#if r.tipPinned && onLocate}
              <button
                type="button"
                class="radar-tip-action"
                onclick={() => {
                  const node = r.tipNode;
                  if (!node) return;
                  r.pinnedId = null;
                  onLocate({ blipId: node.id, quadrant: node.quadrant });
                }}
              >{r.gr.tip.locate}</button>
            {/if}
          </div>
        {/key}
      {/if}
    </div>
  </div>
</div>
