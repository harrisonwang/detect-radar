<script lang="ts">
  import { getMessages, type Locale } from '../../i18n';
  import { GRADE_HEX, type RadarSummary } from '../../lib/radarProjection';
  import {
    QUADRANT_META,
    RADAR_COLORS,
    RADAR_GEO,
    solveAllRadarBlips,
    type RadarRing,
  } from '../../lib/radarSolver';
  import type { RadarGrade, ScanScenario } from '../../lib/types';

  interface Props {
    locale?: Locale;
    scenario?: ScanScenario;
    summary: RadarSummary | null;
    scanId?: string;
    isScanning?: boolean;
    scanStageLabel?: string;
  }

  let {
    locale = 'zh-CN',
    scenario = 'strict',
    summary,
    scanId = '',
    isScanning = false,
    scanStageLabel = '',
  }: Props = $props();

  const uid = $props.id();
  const beamGradId = `radar-beam-${uid}`;

  let m = $derived(getMessages(locale));
  let gr = $derived(m.home.grade);

  let settled = $derived(!isScanning && Boolean(summary));
  let gradeInfo = $derived(settled && summary ? summary.grade : null);
  let activeGrade = $derived<RadarGrade>(gradeInfo ? gradeInfo.grade : '?');
  let isDoubleGlyph = $derived(activeGrade.length > 1);
  let gradeColor = $derived(settled ? GRADE_HEX[activeGrade] : 'var(--slate-400)');
  let cardTone = $derived(settled ? activeGrade : 'pending');

  let titleText = $derived(
    isScanning
      ? gr.titles.scanning
      : gradeInfo
        ? gradeInfo.title
        : gr.titles.idle,
  );

  let anomalyCount = $derived(gradeInfo?.anomalyCount ?? 0);
  let outerHintCount = $derived(gradeInfo?.outerHintCount ?? 0);
  let outerUnknownCount = $derived(gradeInfo?.outerUnknownCount ?? 0);
  let countColor = $derived(anomalyCount === 0 ? RADAR_COLORS.emerald : gradeColor);

  let cornerLabels = $derived(gr.quadrants);
  let solvedBlips = $derived(
    gradeInfo ? solveAllRadarBlips(gradeInfo.blips, cornerLabels) : [],
  );

  // Origin crosshair turns soft emerald only on SS / S
  let isPure = $derived(settled && (activeGrade === 'SS' || activeGrade === 'S'));
  let originStroke = $derived(isPure ? 'rgba(74, 222, 128, 0.55)' : '#334155');
  let beamColor = $derived(settled ? gradeColor : RADAR_COLORS.emerald);

  // Beam sector path (52° trailing wedge starting at 180° left horizontal axis)
  const { cx, cy, R_outer, R_middle, R_inner, W, H } = RADAR_GEO;
  const startRad = Math.PI;
  const trailRad = ((180 - 52) * Math.PI) / 180;
  const sx = +(cx + (R_outer - 1) * Math.cos(startRad)).toFixed(2);
  const sy = +(cy + (R_outer - 1) * Math.sin(startRad)).toFixed(2);
  const tx = +(cx + (R_outer - 1) * Math.cos(trailRad)).toFixed(2);
  const ty = +(cy + (R_outer - 1) * Math.sin(trailRad)).toFixed(2);
  const beamPath = `M ${cx} ${cy} L ${tx} ${ty} A ${R_outer - 1} ${R_outer - 1} 0 0 1 ${sx} ${sy} Z`;

  // Single 1.4s clockwise reveal sweep on settle; fades out permanently after 1 turn
  let sweepProgressDeg = $state(360);
  let beamOpacity = $state(0);
  let beamFading = $state(false);
  let sweepActive = $state(false);

  let sweepSignature = $derived.by(() => {
    if (!settled || !gradeInfo) return '';
    const ids = gradeInfo.blips.map((b) => `${b.id}:${b.ring}`).join(',');
    return `${scanId}|${scenario}|${gradeInfo.grade}|${ids}`;
  });

  $effect(() => {
    const sig = sweepSignature;
    if (!sig) {
      sweepActive = false;
      beamOpacity = 0;
      beamFading = false;
      sweepProgressDeg = 360;
      return;
    }
    if (
      typeof window === 'undefined' ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      sweepActive = false;
      beamOpacity = 0;
      beamFading = false;
      sweepProgressDeg = 360;
      return;
    }

    let rafId = 0;
    const duration = 1400;
    const start = performance.now();
    sweepActive = true;
    beamFading = false;
    beamOpacity = 1;
    sweepProgressDeg = 0;

    const tick = (now: number) => {
      const p = Math.min((now - start) / duration, 1);
      sweepProgressDeg = +(p * 360).toFixed(1);
      if (p < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        sweepActive = false;
        beamFading = true;
        beamOpacity = 0;
      }
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  });

  function ringStyle(ring: RadarRing) {
    if (ring === 'inner') {
      return {
        tick: 'rgba(248, 113, 113, 0.55)',
        text: '#fca5a5',
        border: 'rgba(248, 113, 113, 0.36)',
      };
    }
    if (ring === 'middle') {
      return {
        tick: 'rgba(251, 191, 36, 0.55)',
        text: '#fde68a',
        border: 'rgba(251, 191, 36, 0.34)',
      };
    }
    if (ring === 'outer_hint') {
      return {
        tick: 'rgba(56, 189, 248, 0.45)',
        text: '#bae6fd',
        border: 'rgba(56, 189, 248, 0.28)',
      };
    }
    return {
      tick: 'rgba(148, 163, 184, 0.45)',
      text: '#cbd5e1',
      border: 'rgba(100, 116, 139, 0.42)',
    };
  }

  function connectorStart(dx: number, dy: number, x1: number, y1: number, x2: number, y2: number) {
    const nearX = Math.max(x1, Math.min(dx, x2));
    const nearY = Math.max(y1, Math.min(dy, y2));
    const vx = nearX - dx;
    const vy = nearY - dy;
    const dist = Math.hypot(vx, vy) || 1;
    const lx1 = +(dx + (vx / dist) * Math.min(5.2, dist)).toFixed(2);
    const ly1 = +(dy + (vy / dist) * Math.min(5.2, dist)).toFixed(2);
    return { lx1, ly1, lx2: +nearX.toFixed(1), ly2: +nearY.toFixed(1) };
  }
</script>

<div
  class="glass-card grade-card rounded-xl select-none overflow-hidden lg:min-h-[428px] flex flex-col"
  data-grade={cardTone}
  data-nosnippet
  role="region"
  aria-label={settled ? `${m.home.radarAria} ${activeGrade}: ${titleText}` : m.home.radarAria}
>
  <!-- 1. Compact Header: Frameless Grade + Viral Title + Anomaly Count -->
  <div class="px-5 pt-5 pb-2">
    <div class="flex items-center gap-3.5 min-w-0">
      {#key settled ? `${activeGrade}-${scenario}` : isScanning ? 'scanning' : 'idle'}
        <span
          class="radar-grade-glyph shrink-0 {isDoubleGlyph ? 'is-double' : ''} {isScanning ? 'grade-letter-pulse' : settled ? 'grade-letter-settle' : ''}"
          style="color:{gradeColor}"
          aria-hidden="true"
        >{activeGrade}</span>
      {/key}

      <div class="min-w-0 flex-1">
        <p
          class="text-lg font-bold leading-snug tracking-tight truncate {settled ? 'text-slate-50' : 'text-(--slate-300)'}"
          title={titleText}
        >{titleText}</p>
        <p class="text-[12.5px] text-(--slate-400) leading-snug mt-0.5 truncate">
          {#if isScanning}
            {scanStageLabel || gr.radarSub.scanning}
          {:else if !gradeInfo}
            {gr.radarSub.idle}
          {:else if activeGrade === '?'}
            {#if outerUnknownCount > 0}
              {gr.radarSub.parts.incompletePrefix}<span class="font-semibold text-(--slate-300) tnum">{outerUnknownCount}</span>{gr.radarSub.parts.incompleteSuffix}
            {:else}
              {gr.radarSub.limitedExit}
            {/if}
          {:else}
            {gr.radarSub.parts.anomalyPrefix}<span class="font-semibold tnum" style="color:{countColor}">{anomalyCount}</span>{gr.radarSub.parts.anomalyUnit(anomalyCount)}{#if outerHintCount > 0}{' · '}<span class="font-semibold tnum" style="color:{RADAR_COLORS.hint}">{outerHintCount}</span>{gr.radarSub.parts.hintUnit(outerHintCount)}{/if}{#if outerUnknownCount > 0}{gr.radarSub.parts.unmeasuredPart(outerUnknownCount)}{/if}
          {/if}
        </p>
      </div>
    </div>
  </div>

  <!-- 2. 4-Quadrant 3-Ring Anomaly Scanner SVG -->
  <div class="flex-1 flex items-center justify-center pt-1 px-3 pb-4">
    <svg
      viewBox={`0 0 ${W} ${H}`}
      class="w-full max-w-[336px] mx-auto h-auto block overflow-visible"
      role="img"
      aria-label={settled ? `${activeGrade} ${titleText}: ${gradeInfo?.subtitle ?? ''}` : m.home.radarAria}
    >
      <defs>
        <radialGradient id={beamGradId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color={beamColor} stop-opacity="0.02" />
          <stop offset="100%" stop-color={beamColor} stop-opacity="0.22" />
        </radialGradient>
      </defs>

      <!-- 4 Corner Quadrant Labels -->
      {#each QUADRANT_META as q}
        <text
          x={q.labelX}
          y={q.labelY}
          text-anchor={q.anchor}
          fill="#64748b"
          font-size="11.5"
          font-weight="500"
        >{cornerLabels[q.id]}</text>
      {/each}

      <!-- Outer Ring (R=108, 216px diameter) -->
      <circle
        {cx}
        {cy}
        r={R_outer}
        fill="#0b1220"
        fill-opacity="0.58"
        stroke="#1e2d42"
        stroke-width="1.2"
      />

      <!-- Middle Dashed Ring (R=74, B-tier yellow blips) -->
      <circle
        {cx}
        {cy}
        r={R_middle}
        fill="none"
        stroke="#192638"
        stroke-width="1"
        stroke-dasharray="2.2 3"
      />

      <!-- Inner Solid Ring (R=42, C/D-tier red blips) -->
      <circle
        {cx}
        {cy}
        r={R_inner}
        fill="none"
        stroke="#1e2d42"
        stroke-width="1"
      />

      <!-- Orthogonal Crosshair Axes (+) -->
      <line x1={cx - R_outer} y1={cy} x2={cx + R_outer} y2={cy} stroke="#1a273a" stroke-width="1" />
      <line x1={cx} y1={cy - R_outer} x2={cx} y2={cy + R_outer} stroke="#1a273a" stroke-width="1" />

      <!-- Sweep Beam: live gentle spin while scanning, or single 1.4s clockwise sweep on settle -->
      {#if isScanning}
        <g
          class="radar-beam-live"
          style={`transform-origin: ${cx}px ${cy}px;`}
        >
          <path d={beamPath} fill={`url(#${beamGradId})`} />
          <line x1={cx} y1={cy} x2={sx} y2={sy} stroke={beamColor} stroke-width="1.4" stroke-linecap="round" />
        </g>
      {:else}
        <g
          class={beamFading ? 'radar-beam-fade' : ''}
          style={`opacity: ${beamOpacity}; transform-origin: ${cx}px ${cy}px; transform: rotate(${sweepProgressDeg}deg);`}
        >
          <path d={beamPath} fill={`url(#${beamGradId})`} />
          <line x1={cx} y1={cy} x2={sx} y2={sy} stroke={beamColor} stroke-width="1.4" stroke-linecap="round" />
        </g>
      {/if}

      <!-- Quiet Exit Origin Crosshair (R=0, never a red dot) -->
      <line x1={cx - 4.5} y1={cy} x2={cx + 4.5} y2={cy} stroke={originStroke} stroke-width="1.1" />
      <line x1={cx} y1={cy - 4.5} x2={cx} y2={cy + 4.5} stroke={originStroke} stroke-width="1.1" />
      <circle {cx} {cy} r="2.1" fill={originStroke} />

      <!-- Zero-Overlap Solved Blips -->
      {#if settled}
        {#each solvedBlips as node (node.id)}
          {@const st = ringStyle(node.ring)}
          {@const conn = connectorStart(node.dx, node.dy, node.pillBox.x1, node.pillBox.y1, node.pillBox.x2, node.pillBox.y2)}
          {@const hidden = sweepActive && sweepProgressDeg < node.sweepDeg}
          <g class="radar-blip-group" class:is-unrevealed={hidden}>
            <line
              x1={conn.lx1}
              y1={conn.ly1}
              x2={conn.lx2}
              y2={conn.ly2}
              stroke={st.tick}
              stroke-width="1"
              stroke-linecap="round"
            />
            {#if node.ring === 'inner'}
              <circle cx={node.dx} cy={node.dy} r="8.2" fill={RADAR_COLORS.coral} fill-opacity="0.22" />
              <circle cx={node.dx} cy={node.dy} r="4.2" fill={RADAR_COLORS.coral} />
            {:else if node.ring === 'middle'}
              <circle cx={node.dx} cy={node.dy} r="7.4" fill={RADAR_COLORS.amber} fill-opacity="0.20" />
              <circle cx={node.dx} cy={node.dy} r="3.9" fill={RADAR_COLORS.amber} />
            {:else if node.ring === 'outer_hint'}
              <circle
                cx={node.dx}
                cy={node.dy}
                r="3.7"
                fill="rgba(56, 189, 248, 0.14)"
                stroke={RADAR_COLORS.hint}
                stroke-width="1.4"
              />
            {:else}
              <circle
                cx={node.dx}
                cy={node.dy}
                r="4.1"
                fill="#0f172a"
                stroke="#64748b"
                stroke-width="1.35"
                stroke-dasharray="2.1 1.7"
              />
            {/if}
            <rect
              x={node.pillBox.x1.toFixed(1)}
              y={node.pillBox.y1.toFixed(1)}
              width={node.pw}
              height={node.ph}
              rx="4"
              fill="rgba(16, 25, 42, 0.90)"
              stroke={st.border}
              stroke-width="0.85"
            />
            <text
              x={node.pillBox.bx.toFixed(1)}
              y={(node.pillBox.by + 3.8).toFixed(1)}
              text-anchor="middle"
              fill={st.text}
              font-size="11"
              font-weight="600"
            >{node.label}</text>
          </g>
        {/each}
      {/if}
    </svg>
  </div>
</div>
