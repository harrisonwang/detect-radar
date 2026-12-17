<script lang="ts">
  import { untrack } from 'svelte';
  import { getMessages, type Locale } from '../../i18n';
  import { GRADE_HEX, type RadarSummary } from '../../lib/radarProjection';
  import {
    QUADRANT_META,
    RADAR_COLORS,
    RADAR_GEO,
    solveAllRadarBlips,
    type RadarQuadrantId,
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
  const beamTrailGradId = `radar-trail-${uid}`;
  const beamCoreGradId = `radar-core-${uid}`;
  const beamLineGradId = `radar-line-${uid}`;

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

  // Origin crosshair turns soft emerald only on SS / S; all-clear wave strictly requires zero unknown items
  let isPure = $derived(settled && (activeGrade === 'SS' || activeGrade === 'S'));
  let isAllClear = $derived(isPure && anomalyCount === 0 && outerUnknownCount === 0);
  let originStroke = $derived(isPure ? 'rgba(74, 222, 128, 0.58)' : '#334155');
  let beamColor = $derived(settled ? gradeColor : RADAR_COLORS.emerald);

  // Geometry: leading edge at 180° (9 o'clock), angular phosphor trail behind it (counter-clockwise)
  const { cx, cy, R_outer, R_middle, R_inner, W, H } = RADAR_GEO;
  const R_beam = R_outer - 1;
  const startRad = Math.PI;
  const trailRad = ((180 - 70) * Math.PI) / 180;
  const coreRad = ((180 - 18) * Math.PI) / 180;

  const sx = +(cx + R_beam * Math.cos(startRad)).toFixed(2);
  const sy = +(cy + R_beam * Math.sin(startRad)).toFixed(2);
  const tx = +(cx + R_beam * Math.cos(trailRad)).toFixed(2);
  const ty = +(cy + R_beam * Math.sin(trailRad)).toFixed(2);
  const kx = +(cx + R_beam * Math.cos(coreRad)).toFixed(2);
  const ky = +(cy + R_beam * Math.sin(coreRad)).toFixed(2);

  const beamTrailPath = `M ${cx} ${cy} L ${tx} ${ty} A ${R_beam} ${R_beam} 0 0 1 ${sx} ${sy} Z`;
  const beamCorePath = `M ${cx} ${cy} L ${kx} ${ky} A ${R_beam} ${R_beam} 0 0 1 ${sx} ${sy} Z`;

  // 12 precision outer-rim dial ticks (cardinal ticks slightly deeper)
  const DIAL_TICKS = Array.from({ length: 12 }, (_, idx) => {
    const deg = idx * 30;
    const rad = (deg * Math.PI) / 180;
    const cardinal = deg % 90 === 0;
    const innerR = cardinal ? R_outer - 5 : R_outer - 3.2;
    return {
      x1: +(cx + innerR * Math.cos(rad)).toFixed(2),
      y1: +(cy + innerR * Math.sin(rad)).toFixed(2),
      x2: +(cx + R_outer * Math.cos(rad)).toFixed(2),
      y2: +(cy + R_outer * Math.sin(rad)).toFixed(2),
      cardinal,
    };
  });

  // Normalize dev-demo scan IDs (dev-demo-<preset>-<scenario>) so Strict<->Daily skips full re-sweep
  let baseScanKey = $derived(
    settled && gradeInfo ? (scanId ? scanId.replace(/-(strict|daily)$/, '') : gradeInfo.grade) : '',
  );

  // Continuous seam-free sweep state machine ('idle' | 'scanning' | 'revealing')
  let sweepMode = $state<'idle' | 'scanning' | 'revealing'>('idle');
  let beamDeg = $state(0);
  let beamOpacity = $state(0);
  let beamFading = $state(false);
  let revealStartDeg = $state(0);
  let revealTraveledDeg = $state(360);
  let pingArmedPassId = $state(0);
  let allClearEpoch = $state(0);

  let currentBeamDeg = 0;
  let lastSweptBaseKey = '';
  let revealPassCounter = 0;
  let prevScenario = untrack(() => scenario);

  function prefersReducedMotion(): boolean {
    return (
      typeof window === 'undefined' ||
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
    );
  }

  function blipTriggerOffset(nodeSweepDeg: number, startDeg: number): number {
    const startMod = ((startDeg % 360) + 360) % 360;
    const diff = (nodeSweepDeg - startMod + 360) % 360;
    return diff < 6 ? 12 : diff;
  }

  // Disarm sweep ping rings when toggling Strict <-> Daily at rest so mode diffs enter cleanly
  $effect(() => {
    const nextScenario = scenario;
    if (nextScenario !== prevScenario) {
      prevScenario = nextScenario;
      if (untrack(() => sweepMode) === 'idle') {
        pingArmedPassId = 0;
      }
    }
  });

  // Main sweep controller: tracks ONLY (isScanning, settled, baseScanKey)
  $effect(() => {
    const scanning = isScanning;
    const isSettled = settled;
    const scanKey = baseScanKey;

    if (prefersReducedMotion()) {
      sweepMode = 'idle';
      beamOpacity = 0;
      beamFading = false;
      revealTraveledDeg = 360;
      pingArmedPassId = 0;
      if (isSettled && scanKey) lastSweptBaseKey = scanKey;
      else if (scanning) lastSweptBaseKey = '';
      return;
    }

    if (scanning) {
      lastSweptBaseKey = '';
      pingArmedPassId = 0;
      allClearEpoch = 0;
      sweepMode = 'scanning';
      beamFading = false;
      beamOpacity = 0.88;

      let rafId = 0;
      let lastTime = performance.now();
      const degPerMs = 360 / 1560;

      const tickScan = (now: number) => {
        const dt = Math.min(now - lastTime, 64);
        lastTime = now;
        currentBeamDeg += dt * degPerMs;
        beamDeg = +currentBeamDeg.toFixed(1);
        rafId = window.requestAnimationFrame(tickScan);
      };
      rafId = window.requestAnimationFrame(tickScan);

      return () => {
        if (rafId) window.cancelAnimationFrame(rafId);
      };
    }

    if (!isSettled || !scanKey) {
      sweepMode = 'idle';
      beamOpacity = 0;
      beamFading = false;
      revealTraveledDeg = 360;
      pingArmedPassId = 0;
      allClearEpoch = 0;
      return;
    }

    // Same scan (e.g. Strict <-> Daily toggle): skip full sweep, let blips cross-settle immediately
    if (scanKey === lastSweptBaseKey) {
      sweepMode = 'idle';
      beamOpacity = 0;
      beamFading = false;
      revealTraveledDeg = 360;
      return;
    }

    lastSweptBaseKey = scanKey;
    const startDeg = currentBeamDeg;
    const passId = ++revealPassCounter;
    revealStartDeg = startDeg;
    revealTraveledDeg = 0;
    pingArmedPassId = passId;
    allClearEpoch = 0;
    sweepMode = 'revealing';
    beamFading = false;
    beamOpacity = 1;

    let rafId = 0;
    let allClearFired = false;
    const duration = 1050;
    const startTime = performance.now();

    const tickReveal = (now: number) => {
      const p = Math.min((now - startTime) / duration, 1);
      // Crisp lock-on with gentle ease-out deceleration; avoids stalling on the final quadrant
      const eased = 1 - Math.pow(1 - p, 1.45);
      const traveled = eased * 360;
      revealTraveledDeg = +traveled.toFixed(1);
      currentBeamDeg = startDeg + traveled;
      beamDeg = +currentBeamDeg.toFixed(1);

      if (!allClearFired && p >= 0.88 && untrack(() => isAllClear)) {
        allClearFired = true;
        allClearEpoch += 1;
      }

      if (p < 1) {
        rafId = window.requestAnimationFrame(tickReveal);
      } else {
        currentBeamDeg = ((currentBeamDeg % 360) + 360) % 360;
        beamDeg = +currentBeamDeg.toFixed(1);
        revealTraveledDeg = 360;
        sweepMode = 'idle';
        beamFading = true;
        beamOpacity = 0;
      }
    };
    rafId = window.requestAnimationFrame(tickReveal);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  });

  // Subtle optical highlight on corner quadrant label as leading beam passes through it
  let activeBeamQuadrant = $derived.by<RadarQuadrantId | null>(() => {
    if (sweepMode === 'idle') return null;
    const norm = ((beamDeg % 360) + 360) % 360;
    if (norm < 90) return 'TL';
    if (norm < 180) return 'TR';
    if (norm < 270) return 'BR';
    return 'BL';
  });

  function ringStyle(ring: RadarRing) {
    if (ring === 'inner') {
      return {
        tick: 'rgba(248, 113, 113, 0.55)',
        text: '#fca5a5',
        border: 'rgba(248, 113, 113, 0.36)',
        ping: RADAR_COLORS.coral,
      };
    }
    if (ring === 'middle') {
      return {
        tick: 'rgba(251, 191, 36, 0.55)',
        text: '#fde68a',
        border: 'rgba(251, 191, 36, 0.34)',
        ping: RADAR_COLORS.amber,
      };
    }
    if (ring === 'outer_hint') {
      return {
        tick: 'rgba(56, 189, 248, 0.45)',
        text: '#bae6fd',
        border: 'rgba(56, 189, 248, 0.28)',
        ping: '',
      };
    }
    return {
      tick: 'rgba(148, 163, 184, 0.45)',
      text: '#cbd5e1',
      border: 'rgba(100, 116, 139, 0.42)',
      ping: '',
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
        <linearGradient
          id={beamTrailGradId}
          gradientUnits="userSpaceOnUse"
          x1={cx - 72}
          y1={cy}
          x2={cx - 26}
          y2={cy + 88}
        >
          <stop offset="0%" stop-color={beamColor} stop-opacity="0.22" />
          <stop offset="38%" stop-color={beamColor} stop-opacity="0.085" />
          <stop offset="76%" stop-color={beamColor} stop-opacity="0.02" />
          <stop offset="100%" stop-color={beamColor} stop-opacity="0" />
        </linearGradient>
        <linearGradient
          id={beamCoreGradId}
          gradientUnits="userSpaceOnUse"
          x1={cx - 74}
          y1={cy}
          x2={cx - 64}
          y2={cy + 30}
        >
          <stop offset="0%" stop-color={beamColor} stop-opacity="0.24" />
          <stop offset="100%" stop-color={beamColor} stop-opacity="0" />
        </linearGradient>
        <linearGradient
          id={beamLineGradId}
          gradientUnits="userSpaceOnUse"
          x1={cx}
          y1={cy}
          x2={sx}
          y2={sy}
        >
          <stop offset="0%" stop-color={beamColor} stop-opacity="0.16" />
          <stop offset="45%" stop-color={beamColor} stop-opacity="0.72" />
          <stop offset="100%" stop-color={beamColor} stop-opacity="0.96" />
        </linearGradient>
      </defs>

      <!-- 4 Corner Quadrant Labels -->
      {#each QUADRANT_META as q}
        <text
          x={q.labelX}
          y={q.labelY}
          text-anchor={q.anchor}
          class="radar-quadrant-label"
          class:is-lit={activeBeamQuadrant === q.id}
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

      <!-- Subtle Precision Rim Ticks (12 × 30°) -->
      {#each DIAL_TICKS as t}
        <line
          x1={t.x1}
          y1={t.y1}
          x2={t.x2}
          y2={t.y2}
          stroke={t.cardinal ? '#2b3f5a' : '#1d2c40'}
          stroke-width={t.cardinal ? '1.15' : '0.9'}
        />
      {/each}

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

      <!-- Gentle Sonar Pulse While Actively Scanning -->
      {#if isScanning}
        <circle
          {cx}
          {cy}
          r={R_outer - 1}
          fill="none"
          stroke={RADAR_COLORS.emerald}
          stroke-width="1.15"
          class="radar-sonar-pulse"
          style={`transform-origin: ${cx}px ${cy}px;`}
        />
      {/if}

      <!-- One-Shot Emerald All-Clear Calibration Wave (SS / S with 0 anomalies & 0 unmeasured) -->
      {#if isAllClear && allClearEpoch > 0}
        {#key allClearEpoch}
          <circle
            {cx}
            {cy}
            r={R_outer - 1}
            fill="none"
            stroke={RADAR_COLORS.emerald}
            stroke-width="1.4"
            class="radar-all-clear-ring"
            style={`transform-origin: ${cx}px ${cy}px;`}
          />
        {/key}
      {/if}

      <!-- Continuous Angular-Trail Sweep Beam (seamless from scanning -> reveal -> fade out) -->
      <g
        class="radar-beam-wrap"
        class:radar-beam-fade={beamFading}
        style={`opacity: ${beamOpacity}; transform-origin: ${cx}px ${cy}px; transform: rotate(${beamDeg}deg);`}
      >
        <path d={beamTrailPath} fill={`url(#${beamTrailGradId})`} />
        <path d={beamCorePath} fill={`url(#${beamCoreGradId})`} />
        <line
          x1={cx}
          y1={cy}
          x2={sx}
          y2={sy}
          stroke={beamColor}
          stroke-width="4"
          stroke-opacity="0.14"
          stroke-linecap="round"
        />
        <line
          x1={cx}
          y1={cy}
          x2={sx}
          y2={sy}
          stroke={`url(#${beamLineGradId})`}
          stroke-width="1.5"
          stroke-linecap="round"
        />
        <circle cx={sx} cy={sy} r="1.6" fill={beamColor} fill-opacity="0.88" />
      </g>

      <!-- Quiet Exit Origin Crosshair (R=0, never a red dot) -->
      <g class="radar-origin" class:is-pure={isPure}>
        <line x1={cx - 4.5} y1={cy} x2={cx + 4.5} y2={cy} stroke={originStroke} stroke-width="1.1" />
        <line x1={cx} y1={cy - 4.5} x2={cx} y2={cy + 4.5} stroke={originStroke} stroke-width="1.1" />
        <circle {cx} {cy} r="2.1" fill={originStroke} />
      </g>

      <!-- Zero-Overlap Solved Blips -->
      {#if settled}
        {#key baseScanKey}
          {#each solvedBlips as node (node.id)}
            {@const st = ringStyle(node.ring)}
            {@const conn = connectorStart(node.dx, node.dy, node.pillBox.x1, node.pillBox.y1, node.pillBox.x2, node.pillBox.y2)}
            {@const hidden = sweepMode === 'revealing' && revealTraveledDeg < blipTriggerOffset(node.sweepDeg, revealStartDeg)}
            {@const shouldPing = pingArmedPassId > 0 && Boolean(st.ping)}
            {#if !hidden}
              <g class="radar-blip-node">
                {#if shouldPing}
                  {#key `${pingArmedPassId}-${node.id}`}
                    <circle
                      cx={node.dx}
                      cy={node.dy}
                      r={node.ring === 'inner' ? 5.2 : 4.6}
                      fill="none"
                      stroke={st.ping}
                      stroke-width={node.ring === 'inner' ? '1.35' : '1.15'}
                      class="radar-hit-ping"
                      class:is-inner={node.ring === 'inner'}
                      style={`transform-origin: ${node.dx}px ${node.dy}px;`}
                    />
                  {/key}
                {/if}

                <g
                  class="radar-blip-dot"
                  style={`transform-origin: ${node.dx}px ${node.dy}px;`}
                >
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
                </g>

                <g
                  class="radar-blip-label"
                  style={`transform-origin: ${node.dx}px ${node.dy}px;`}
                >
                  <line
                    x1={conn.lx1}
                    y1={conn.ly1}
                    x2={conn.lx2}
                    y2={conn.ly2}
                    stroke={st.tick}
                    stroke-width="1"
                    stroke-linecap="round"
                  />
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
              </g>
            {/if}
          {/each}
        {/key}
      {/if}
    </svg>
  </div>
</div>
