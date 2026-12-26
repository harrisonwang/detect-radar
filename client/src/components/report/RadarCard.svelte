<script lang="ts">
  import { untrack } from 'svelte';
  import { fade } from 'svelte/transition';
  import { getMessages, type Locale } from '../../i18n';
  import { GRADE_HEX, type RadarSummary } from '../../lib/radarProjection';
  import { displayIPsInText } from '../../lib/ipDisplay';
  import { BLIP_FINDINGS, blipLabel, hasRelatedBlip } from '../../lib/radarLinks';
  import { trackEvent } from '../../lib/analytics';
  import type { Finding } from '../../lib/reportTypes';
  import type { SnapshotBlip } from '../../lib/scanHistory';
  import {
    QUADRANT_META,
    RADAR_COLORS,
    RADAR_GEO,
    solveAllRadarBlips,
    type RadarBlip,
    type RadarQuadrantId,
    type RadarRing,
    type SolvedRadarBlip,
  } from '../../lib/radarSolver';
  import type { RadarGrade, ScanScenario } from '../../lib/types';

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

  let m = $derived(getMessages(locale));
  let gr = $derived(m.home.grade);

  let settled = $derived(!isScanning && Boolean(summary));
  // Partial results already returned by the server while DNS is still being measured
  let liveActive = $derived(isScanning && liveReady && Boolean(summary));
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

  // While DNS is still running, its blip is a "measuring" marker instead of an interim unmeasured/clear verdict
  const DNS_PENDING_ID = 'dns_pending';
  let liveDnsPending = $derived(liveActive && dnsPending);
  let blipSource = $derived.by<RadarBlip[]>(() => {
    if (!summary || (!settled && !liveActive)) return [];
    const blips = summary.grade.blips;
    if (!liveDnsPending) return blips;
    const rest = blips.filter((b) => b.id !== 'dns');
    const pending: RadarBlip = { id: DNS_PENDING_ID, quadrant: 'TL', label: gr.blips.dns, ring: 'outer_unknown' };
    const ipv6Idx = rest.findIndex((b) => b.id === 'ipv6');
    if (ipv6Idx >= 0) rest.splice(ipv6Idx, 0, pending);
    else rest.push(pending);
    return rest;
  });
  let solvedBlips = $derived(blipSource.length ? solveAllRadarBlips(blipSource, cornerLabels) : []);

  let cleanSet = $derived.by(() => {
    if (!summary || (!settled && !liveActive)) return new Set<RadarQuadrantId>();
    const list = summary.grade.cleanQuadrants;
    return new Set<RadarQuadrantId>(liveDnsPending ? list.filter((q) => q !== 'TL') : list);
  });

  const isAnomalyRing = (ring: RadarRing) => ring === 'inner' || ring === 'middle';

  // Retest comparison baseline: previous scan blips (ghosts)
  let currentFinalIds = $derived(new Set((summary?.grade.blips ?? []).map((b) => b.id)));
  let prevIdSet = $derived(new Set(prevBlips.map((b) => b.id)));
  let hasPrevBaseline = $derived(hasPrevScan || prevBlips.length > 0);
  let hydratedPrevBlips = $derived<RadarBlip[]>(
    prevBlips.map((b) => ({
      ...b,
      label: blipLabel(b.id, gr.blips as Record<string, string>),
    })),
  );
  let solvedGhosts = $derived(
    hydratedPrevBlips.length ? solveAllRadarBlips(hydratedPrevBlips, cornerLabels) : [],
  );

  function isNewAnomalyBlip(node: { id: string; ring: RadarRing }): boolean {
    return hasPrevBaseline && isAnomalyRing(node.ring) && !hasRelatedBlip(node.id, prevIdSet);
  }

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

  // 12 precision outer-rim dial ticks (cardinal ticks slightly deeper; interior ticks bound to quadrant)
  const DIAL_TICKS = Array.from({ length: 12 }, (_, idx) => {
    const deg = idx * 30;
    const rad = (deg * Math.PI) / 180;
    const cardinal = deg % 90 === 0;
    const innerR = cardinal ? R_outer - 5 : R_outer - 3.2;
    const quadrant: RadarQuadrantId | null = cardinal
      ? null
      : deg < 90
        ? 'BR'
        : deg < 180
          ? 'BL'
          : deg < 270
            ? 'TL'
            : 'TR';
    return {
      x1: +(cx + innerR * Math.cos(rad)).toFixed(2),
      y1: +(cy + innerR * Math.sin(rad)).toFixed(2),
      x2: +(cx + R_outer * Math.cos(rad)).toFixed(2),
      y2: +(cy + R_outer * Math.sin(rad)).toFixed(2),
      cardinal,
      quadrant,
    };
  });

  // Normalize dev-demo scan IDs (dev-demo-<preset>-<scenario>) so Strict<->Daily skips full re-sweep
  let scanKeyBase = $derived(scanId ? scanId.replace(/-(strict|daily)$/, '') : '');
  let baseScanKey = $derived(settled && gradeInfo ? scanKeyBase || gradeInfo.grade : '');
  // Stable across live -> settled so already locked blips never remount / re-ping
  let blipGroupKey = $derived(scanKeyBase || (summary?.grade.grade ?? ''));

  // Sweep state machine: 'scanning' (rotating, locks live blips as the beam crosses them, may focus on TL
  // while DNS runs) -> 'revealing' (locks whatever is still undetected, then fades) -> 'idle'
  const SCAN_DEG_PER_MS = 360 / 1560;
  const FOCUS_CENTER = 45;
  const FOCUS_AMP = 50;
  // Matches the rotation speed at the hand-off point so the swing starts without a velocity jump
  const FOCUS_OMEGA = SCAN_DEG_PER_MS / FOCUS_AMP;
  const REVEAL_FULL_MS = 1050;

  let sweepMode = $state<'idle' | 'scanning' | 'revealing'>('idle');
  let focusing = $state(false);
  let beamDeg = $state(0);
  let beamOpacity = $state(0);
  let beamFading = $state(false);
  let trailScale = $state(1);
  let detectedIds = $state<string[]>([]);
  let detectedSet = $derived(new Set(detectedIds));
  let pingArmedPassId = $state(0);
  let allClearEpoch = $state(0);

  let currentBeamDeg = 0;
  let currentTrail = 1;
  let lastSweptBaseKey = '';
  let revealPassCounter = 0;
  let liveSeen = false;
  let focusActive = false;
  let focusBase = 0;
  let focusClock = 0;
  const detectedLookup = new Set<string>();

  // Quadrant lock-on: a quadrant locks once the beam sweeps it end-to-end with data and nothing in it is pending
  const QUAD_SWEEP = QUADRANT_META.map((q) => ({ id: q.id, start: (q.qBase - 180 + 360) % 360 }));
  let lockedQuadrants = $state<RadarQuadrantId[]>([]);
  let flashEpochs = $state<Record<RadarQuadrantId, number>>({ TL: 0, TR: 0, BL: 0, BR: 0 });
  const lockedLookup = new Set<RadarQuadrantId>();
  const enteredQuadrants = new Set<RadarQuadrantId>();

  // Ghost sweep tracking for retest before/after comparison
  let ghostPassActive = $state(false);
  let sweptGhostIds = $state<string[]>([]);
  let resolvedGhostIds = $state<string[]>([]);
  let sweptGhostSet = $derived(new Set(sweptGhostIds));
  let resolvedGhostSet = $derived(new Set(resolvedGhostIds));
  const sweptGhostLookup = new Set<string>();
  const resolvedGhostLookup = new Set<string>();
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

  function crossedAngle(from: number, to: number, target: number): boolean {
    const lo = Math.min(from, to);
    const hi = Math.max(from, to);
    const k = Math.ceil((lo - target) / 360);
    return target + k * 360 <= hi;
  }

  function inFocusArc(sweepDeg: number): boolean {
    const rel = ((((sweepDeg - FOCUS_CENTER) % 360) + 540) % 360) - 180;
    return Math.abs(rel) <= FOCUS_AMP - 3;
  }

  function resetDetected() {
    detectedLookup.clear();
    detectedIds = [];
  }

  function resetLocks() {
    lockedLookup.clear();
    enteredQuadrants.clear();
    lockedQuadrants = [];
    flashEpochs = { TL: 0, TR: 0, BL: 0, BR: 0 };
  }

  function resetGhosts(arm: boolean) {
    sweptGhostLookup.clear();
    resolvedGhostLookup.clear();
    sweptGhostIds = [];
    resolvedGhostIds = [];
    ghostPassActive = arm;
  }

  function judgeGhost(g: SolvedRadarBlip): 'wait' | 'hide' | 'resolve' {
    if (g.id === 'dns' && untrack(() => liveDnsPending)) return 'wait';
    const curSet = untrack(() => currentFinalIds);
    if (hasRelatedBlip(g.id, curSet)) return 'hide';
    const sum = untrack(() => summary);
    if (
      sum &&
      sum.grade.grade === '?' &&
      sum.grade.outerUnknownCount === 0 &&
      (g.quadrant === 'TR' || g.quadrant === 'BL')
    ) {
      return 'hide';
    }
    return isAnomalyRing(g.ring) ? 'resolve' : 'hide';
  }

  function sweepGhosts(from: number, to: number) {
    if (!ghostPassActive) return;
    const ghosts = untrack(() => solvedGhosts);
    const sweptHits: string[] = [];
    const resolvedHits: string[] = [];
    for (const g of ghosts) {
      if (sweptGhostLookup.has(g.id)) continue;
      if (!crossedAngle(from, to, g.sweepDeg)) continue;
      const verdict = judgeGhost(g);
      if (verdict === 'wait') continue;
      sweptGhostLookup.add(g.id);
      sweptHits.push(g.id);
      if (verdict === 'resolve' && !resolvedGhostLookup.has(g.id)) {
        resolvedGhostLookup.add(g.id);
        resolvedHits.push(g.id);
      }
    }
    if (sweptHits.length) sweptGhostIds = [...sweptGhostIds, ...sweptHits];
    if (resolvedHits.length) resolvedGhostIds = [...resolvedGhostIds, ...resolvedHits];
  }

  function flushRemainingGhosts() {
    if (!ghostPassActive) return;
    const ghosts = untrack(() => solvedGhosts);
    const sweptHits: string[] = [];
    const resolvedHits: string[] = [];
    for (const g of ghosts) {
      if (sweptGhostLookup.has(g.id)) continue;
      const verdict = judgeGhost(g);
      if (verdict === 'wait') continue;
      sweptGhostLookup.add(g.id);
      sweptHits.push(g.id);
      if (verdict === 'resolve' && !resolvedGhostLookup.has(g.id)) {
        resolvedGhostLookup.add(g.id);
        resolvedHits.push(g.id);
      }
    }
    if (sweptHits.length) sweptGhostIds = [...sweptGhostIds, ...sweptHits];
    if (resolvedHits.length) resolvedGhostIds = [...resolvedGhostIds, ...resolvedHits];
  }

  function lockQuadrant(q: RadarQuadrantId) {
    if (lockedLookup.has(q)) return;
    lockedLookup.add(q);
    lockedQuadrants = [...lockedQuadrants, q];
    if (untrack(() => cleanSet).has(q)) {
      flashEpochs = { ...flashEpochs, [q]: flashEpochs[q] + 1 };
    }
  }

  function sweepQuadrants(from: number, to: number) {
    if (to <= from) return;
    const nodes = untrack(() => solvedBlips);
    for (const { id, start } of QUAD_SWEEP) {
      if (lockedLookup.has(id)) continue;
      if (crossedAngle(from, to, start)) {
        enteredQuadrants.add(id);
      } else if (
        enteredQuadrants.has(id) &&
        crossedAngle(from, to, start + 90) &&
        nodes.every((n) => n.quadrant !== id || (n.id !== DNS_PENDING_ID && detectedLookup.has(n.id)))
      ) {
        lockQuadrant(id);
      }
    }
  }

  function sweepDetect(from: number, to: number) {
    const nodes = untrack(() => solvedBlips);
    const hits: string[] = [];
    for (const n of nodes) {
      if (!detectedLookup.has(n.id) && crossedAngle(from, to, n.sweepDeg)) {
        detectedLookup.add(n.id);
        hits.push(n.id);
      }
    }
    if (hits.length) detectedIds = [...detectedIds, ...hits];
    return nodes;
  }

  // Phosphor trail length follows angular velocity; flips side when the focus swing reverses
  function easeTrail(target: number, dt: number) {
    currentTrail += (target - currentTrail) * (1 - Math.exp(-dt / 80));
    trailScale = +currentTrail.toFixed(3);
  }

  function stepFocus(dt: number) {
    focusClock += dt;
    const phase = focusClock * FOCUS_OMEGA;
    currentBeamDeg = focusBase + FOCUS_CENTER + FOCUS_AMP * Math.sin(phase);
    return Math.cos(phase);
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
      focusing = false;
      focusActive = false;
      beamOpacity = 0;
      beamFading = false;
      pingArmedPassId = 0;
      resetGhosts(false);
      if (isSettled && scanKey) lastSweptBaseKey = scanKey;
      else if (scanning) lastSweptBaseKey = '';
      return;
    }

    if (scanning) {
      lastSweptBaseKey = '';
      resetDetected();
      resetLocks();
      resetGhosts(untrack(() => prevBlips.length) > 0);
      liveSeen = false;
      focusActive = false;
      focusing = false;
      pingArmedPassId = ++revealPassCounter;
      allClearEpoch = 0;
      sweepMode = 'scanning';
      beamFading = false;
      beamOpacity = 0.88;

      let rafId = 0;
      let lastTime = performance.now();

      const tickScan = (now: number) => {
        const dt = Math.min(now - lastTime, 64);
        lastTime = now;
        const prev = currentBeamDeg;
        let speedRatio = 1;
        if (focusActive) {
          speedRatio = stepFocus(dt);
        } else {
          currentBeamDeg += dt * SCAN_DEG_PER_MS;
        }
        beamDeg = +currentBeamDeg.toFixed(1);
        easeTrail(speedRatio, dt);

        if (untrack(() => liveActive)) {
          liveSeen = true;
          const nodes = sweepDetect(prev, currentBeamDeg);
          sweepGhosts(prev, currentBeamDeg);
          sweepQuadrants(prev, currentBeamDeg);
          if (
            !focusActive &&
            untrack(() => liveDnsPending) &&
            lockedLookup.has('TR') &&
            lockedLookup.has('BR') &&
            lockedLookup.has('BL') &&
            nodes.every((n) => detectedLookup.has(n.id)) &&
            crossedAngle(prev, currentBeamDeg, FOCUS_CENTER)
          ) {
            focusBase = Math.floor((currentBeamDeg - FOCUS_CENTER) / 360) * 360;
            const offset = Math.max(-1, Math.min(1, (currentBeamDeg - focusBase - FOCUS_CENTER) / FOCUS_AMP));
            focusClock = Math.asin(offset) / FOCUS_OMEGA;
            focusActive = true;
            focusing = true;
          }
        }
        rafId = window.requestAnimationFrame(tickScan);
      };
      rafId = window.requestAnimationFrame(tickScan);

      return () => {
        if (rafId) window.cancelAnimationFrame(rafId);
      };
    }

    if (!isSettled || !scanKey) {
      sweepMode = 'idle';
      focusing = false;
      focusActive = false;
      beamOpacity = 0;
      beamFading = false;
      pingArmedPassId = 0;
      allClearEpoch = 0;
      resetGhosts(false);
      return;
    }

    // Same scan (e.g. Strict <-> Daily toggle): skip full sweep, let blips cross-settle immediately
    if (scanKey === lastSweptBaseKey) {
      sweepMode = 'idle';
      focusing = false;
      focusActive = false;
      beamOpacity = 0;
      beamFading = false;
      resetGhosts(false);
      return;
    }

    lastSweptBaseKey = scanKey;
    const hadLive = liveSeen;
    liveSeen = false;
    if (!hadLive) {
      resetDetected();
      resetLocks();
      resetGhosts(untrack(() => prevBlips.length) > 0);
      pingArmedPassId = ++revealPassCounter;
    }
    allClearEpoch = 0;
    sweepMode = 'revealing';
    beamFading = false;

    let rafId = 0;
    let allClearFired = false;
    let lastTime = performance.now();
    const startTime = lastTime;

    const undetected = (): Array<{ sweepDeg: number }> => {
      const targets: Array<{ sweepDeg: number }> = untrack(() => solvedBlips).filter(
        (n) => !detectedLookup.has(n.id),
      );
      if (ghostPassActive) {
        const curSet = untrack(() => currentFinalIds);
        for (const g of untrack(() => solvedGhosts)) {
          if (!sweptGhostLookup.has(g.id) && !hasRelatedBlip(g.id, curSet)) {
            targets.push(g);
          }
        }
      }
      return targets;
    };
    const fireAllClear = () => {
      if (!allClearFired && untrack(() => isAllClear)) {
        allClearFired = true;
        allClearEpoch += 1;
      }
    };
    const finish = () => {
      currentBeamDeg = ((currentBeamDeg % 360) + 360) % 360;
      beamDeg = +currentBeamDeg.toFixed(1);
      flushRemainingGhosts();
      sweepMode = 'idle';
      focusActive = false;
      focusing = false;
      beamFading = true;
      beamOpacity = 0;
      for (const { id } of QUAD_SWEEP) lockQuadrant(id);
      fireAllClear();
    };

    const remaining = undetected();

    // DNS (or other TL items) resolved while focusing: keep swinging over TL until they lock, then fade out
    if (hadLive && focusActive && remaining.every((n) => inFocusArc(n.sweepDeg))) {
      if (remaining.length === 0) {
        finish();
        return;
      }
      // Aim straight at the remaining TL blip(s) with a short ease-out lock-on instead of waiting for the swing
      const fromDeg = currentBeamDeg;
      const targets = remaining.map((n) => {
        const rel = ((((n.sweepDeg - fromDeg) % 360) + 540) % 360) - 180;
        return fromDeg + rel;
      });
      const ahead = targets.every((t) => t >= fromDeg);
      const behind = targets.every((t) => t <= fromDeg);
      if (ahead || behind) {
        const dir = ahead ? 1 : -1;
        const farthest = ahead ? Math.max(...targets) : Math.min(...targets);
        const travel = farthest + dir * 10 - fromDeg;
        const duration = Math.min(420, Math.max(220, Math.abs(travel) / 0.5));
        const tickLock = (now: number) => {
          const dt = Math.min(now - lastTime, 64);
          lastTime = now;
          const p = Math.min((now - startTime) / duration, 1);
          const eased = 1 - Math.pow(1 - p, 1.45);
          const prev = currentBeamDeg;
          currentBeamDeg = fromDeg + eased * travel;
          beamDeg = +currentBeamDeg.toFixed(1);
          easeTrail(dir, dt);
          sweepDetect(prev, currentBeamDeg);
          sweepGhosts(prev, currentBeamDeg);
          if (p < 1) {
            rafId = window.requestAnimationFrame(tickLock);
          } else {
            finish();
          }
        };
        rafId = window.requestAnimationFrame(tickLock);
        return () => {
          if (rafId) window.cancelAnimationFrame(rafId);
        };
      }

      const tickFocus = (now: number) => {
        const dt = Math.min(now - lastTime, 64);
        lastTime = now;
        const prev = currentBeamDeg;
        const speedRatio = stepFocus(dt);
        beamDeg = +currentBeamDeg.toFixed(1);
        easeTrail(speedRatio, dt);
        sweepDetect(prev, currentBeamDeg);
        sweepGhosts(prev, currentBeamDeg);
        if (undetected().length === 0 || now - startTime > 1800) {
          finish();
          return;
        }
        rafId = window.requestAnimationFrame(tickFocus);
      };
      rafId = window.requestAnimationFrame(tickFocus);
      return () => {
        if (rafId) window.cancelAnimationFrame(rafId);
      };
    }

    focusActive = false;
    focusing = false;
    if (hadLive && remaining.length === 0) {
      finish();
      return;
    }

    const startDeg = currentBeamDeg;
    const travel = hadLive
      ? Math.min(360, Math.max(...remaining.map((n) => blipTriggerOffset(n.sweepDeg, startDeg))) + 24)
      : 360;
    const duration = Math.max(320, (travel / 360) * REVEAL_FULL_MS);
    beamOpacity = 1;

    const tickReveal = (now: number) => {
      const dt = Math.min(now - lastTime, 64);
      lastTime = now;
      const p = Math.min((now - startTime) / duration, 1);
      // Crisp lock-on with gentle ease-out deceleration; avoids stalling on the final quadrant
      const eased = 1 - Math.pow(1 - p, 1.45);
      const prev = currentBeamDeg;
      currentBeamDeg = startDeg + eased * travel;
      beamDeg = +currentBeamDeg.toFixed(1);
      easeTrail(1, dt);
      sweepDetect(prev, currentBeamDeg);
      sweepGhosts(prev, currentBeamDeg);
      sweepQuadrants(prev, currentBeamDeg);

      if (p >= 0.88) fireAllClear();

      if (p < 1) {
        rafId = window.requestAnimationFrame(tickReveal);
      } else {
        finish();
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
    if (focusing) return 'TL';
    const norm = ((beamDeg % 360) + 360) % 360;
    if (norm < 90) return 'TL';
    if (norm < 180) return 'TR';
    if (norm < 270) return 'BR';
    return 'BL';
  });

  // Live anomaly counter: ticks up as the beam locks red / amber blips
  let liveAnomalies = $derived(
    solvedBlips.filter((n) => isAnomalyRing(n.ring) && (sweepMode === 'idle' || detectedSet.has(n.id))),
  );
  let liveCount = $derived(liveAnomalies.length);
  let liveCountColor = $derived(
    liveAnomalies.some((n) => n.ring === 'inner')
      ? RADAR_COLORS.coral
      : liveCount > 0
        ? RADAR_COLORS.amber
        : RADAR_COLORS.emerald,
  );

  function showCleanLock(q: RadarQuadrantId): boolean {
    return cleanSet.has(q) && (lockedQuadrants.includes(q) || (sweepMode === 'idle' && settled));
  }

  function rimArcPath(qBase: number): string {
    const pad = 2.4;
    const a0 = ((qBase + pad) * Math.PI) / 180;
    const a1 = ((qBase + 90 - pad) * Math.PI) / 180;
    const x0 = +(cx + R_outer * Math.cos(a0)).toFixed(2);
    const y0 = +(cy + R_outer * Math.sin(a0)).toFixed(2);
    const x1 = +(cx + R_outer * Math.cos(a1)).toFixed(2);
    const y1 = +(cy + R_outer * Math.sin(a1)).toFixed(2);
    return `M ${x0} ${y0} A ${R_outer} ${R_outer} 0 0 1 ${x1} ${y1}`;
  }

  function sectorPath(qBase: number): string {
    const a0 = (qBase * Math.PI) / 180;
    const a1 = ((qBase + 90) * Math.PI) / 180;
    const r = R_outer - 1;
    const x0 = +(cx + r * Math.cos(a0)).toFixed(2);
    const y0 = +(cy + r * Math.sin(a0)).toFixed(2);
    const x1 = +(cx + r * Math.cos(a1)).toFixed(2);
    const y1 = +(cy + r * Math.sin(a1)).toFixed(2);
    return `M ${cx} ${cy} L ${x0} ${y0} A ${r} ${r} 0 0 1 ${x1} ${y1} Z`;
  }

  // ---------------------------------------------------------------------------
  // Interaction: hover / tap a blip -> tooltip + linked findings; quadrant label -> report section
  // ---------------------------------------------------------------------------
  let interactive = $derived(settled && sweepMode === 'idle');
  let hoverId = $state<string | null>(null);
  let pinnedId = $state<string | null>(null);
  let wrapEl = $state<HTMLDivElement | null>(null);
  let focusPingEpoch = $state(0);
  const tipDomId = `radar-tip-${uid}`;

  let tipId = $derived(interactive ? (pinnedId ?? hoverId) : null);
  let activeId = $derived(interactive ? (tipId ?? externalFocusId ?? null) : null);
  let tipNode = $derived(tipId ? (solvedBlips.find((n) => n.id === tipId) ?? null) : null);
  let tipFindings = $derived(
    tipNode ? findings.filter((f) => (BLIP_FINDINGS[tipNode.id] ?? []).includes(f.id)) : [],
  );
  let tipTitle = $derived(tipFindings[0]?.title ?? tipNode?.label ?? '');
  let tipLines = $derived.by<string[]>(() => {
    if (!tipNode) return [];
    const facts = tipFindings.map((f) => f.fact).filter(Boolean).slice(0, 2);
    if (facts.length) return facts.map((fact) => displayIPsInText(fact, revealed));
    if (tipNode.ring === 'outer_hint') return [gr.tip.hint];
    if (tipNode.ring === 'outer_unknown') return [gr.tip.unknown];
    return [gr.tip.anomaly];
  });
  let tipPinned = $derived(tipId !== null && tipId === pinnedId);
  let tipStyle = $derived.by(() => {
    if (!tipNode) return '';
    const left = Math.min(70, Math.max(30, (tipNode.dx / W) * 100));
    const top = (tipNode.dy / H) * 100;
    return `left:${left.toFixed(2)}%; top:${top.toFixed(2)}%;`;
  });
  let tipAbove = $derived(Boolean(tipNode && tipNode.dy > cy));

  function blipAria(node: { id: string; label: string; ring: RadarRing }): string {
    const f = findings.find((x) => (BLIP_FINDINGS[node.id] ?? []).includes(x.id));
    return f ? `${node.label}: ${f.title}` : node.label;
  }

  function togglePin(id: string) {
    if (!interactive) return;
    if (pinnedId === id) {
      pinnedId = null;
      return;
    }
    pinnedId = id;
    const ring = solvedBlips.find((n) => n.id === id)?.ring ?? 'unknown';
    trackEvent('radar-blip-open', { page: 'home', blip: id, ring });
  }

  function handleBlipKey(e: KeyboardEvent, id: string) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      togglePin(id);
    } else if (e.key === 'Escape') {
      pinnedId = null;
      hoverId = null;
    }
  }

  function locateQuadrant(q: RadarQuadrantId) {
    if (!interactive) return;
    onLocate?.({ quadrant: q });
  }

  // Clear interaction state whenever a new scan starts or the blip set is rebuilt
  $effect(() => {
    void blipGroupKey;
    if (isScanning) {
      hoverId = null;
      pinnedId = null;
    }
  });

  $effect(() => {
    onBlipFocus?.(tipId);
  });

  // Reverse link: hovering a finding pings its blip
  $effect(() => {
    if (externalFocusId && untrack(() => interactive)) {
      focusPingEpoch = untrack(() => focusPingEpoch) + 1;
    }
  });

  $effect(() => {
    if (!pinnedId) return;
    const onDown = (e: PointerEvent) => {
      if (wrapEl && e.target instanceof Node && wrapEl.contains(e.target)) return;
      pinnedId = null;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') pinnedId = null;
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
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
  <div class="px-4 pt-3.5 pb-1.5 sm:px-5 sm:pt-5 sm:pb-2">
    <div class="flex items-center gap-3.5 min-w-0">
      {#key settled ? activeGrade : isScanning ? 'scanning' : 'idle'}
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
          {#if isScanning && liveActive}
            {gr.radarSub.parts.anomalyPrefix}{#key liveCount}<span class="font-semibold tnum radar-count-tick" style="color:{liveCountColor}">{liveCount}</span>{/key}{gr.radarSub.parts.anomalyUnit(liveCount)}{#if dnsPending}{' · '}{gr.radarSub.dnsPending}{/if}
          {:else if isScanning}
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
  <div class="flex-1 flex items-center justify-center pt-0.5 px-3 pb-2.5 sm:pt-1 sm:pb-4">
    <div class="relative w-full max-w-[264px] sm:max-w-[336px] mx-auto" bind:this={wrapEl}>
    <svg
      viewBox={`0 0 ${W} ${H}`}
      class="w-full h-auto block overflow-visible"
      class:is-interactive={interactive}
      role={interactive ? 'group' : 'img'}
      aria-label={settled ? `${activeGrade} ${titleText}: ${gradeInfo?.subtitle ?? ''}` : m.home.radarAria}
      onclick={(e) => {
        if (!(e.target instanceof Element) || !e.target.closest('.radar-blip-node')) pinnedId = null;
      }}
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
        {@const cleanLocked = showCleanLock(q.id)}
        {#if interactive && onLocate}
          <text
            x={q.labelX}
            y={q.labelY}
            text-anchor={q.anchor}
            class="radar-quadrant-label is-link"
            class:is-clean={cleanLocked}
            font-size="11.5"
            font-weight="500"
            role="button"
            tabindex="0"
            aria-label={gr.tip.locateSection(cornerLabels[q.id])}
            onclick={() => locateQuadrant(q.id)}
            onkeydown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                locateQuadrant(q.id);
              }
            }}
          >{cornerLabels[q.id]}</text>
        {:else}
          <text
            x={q.labelX}
            y={q.labelY}
            text-anchor={q.anchor}
            class="radar-quadrant-label"
            class:is-clean={cleanLocked}
            class:is-lit={activeBeamQuadrant === q.id}
            font-size="11.5"
            font-weight="500"
          >{cornerLabels[q.id]}</text>
        {/if}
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
        {@const tickClean = Boolean(t.quadrant && showCleanLock(t.quadrant))}
        <line
          x1={t.x1}
          y1={t.y1}
          x2={t.x2}
          y2={t.y2}
          class="radar-rim-tick"
          stroke={tickClean ? 'rgba(74, 222, 128, 0.44)' : t.cardinal ? '#2b3f5a' : '#1d2c40'}
          stroke-width={t.cardinal ? '1.15' : '0.95'}
        />
      {/each}

      <!-- Quadrant 90° Rim-Arc Locks (instrument bezel brackets for verified-clean quadrants) -->
      {#each QUADRANT_META as q}
        {#if showCleanLock(q.id)}
          <path
            d={rimArcPath(q.qBase)}
            fill="none"
            stroke="rgba(74, 222, 128, 0.56)"
            stroke-width="1.55"
            stroke-linecap="round"
            class="radar-clean-arc"
          />
        {/if}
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

      <!-- One-Shot Emerald Clean-Quadrant Flash (sector locks with zero blips) -->
      {#each QUADRANT_META as q}
        {#if flashEpochs[q.id] > 0}
          {#key flashEpochs[q.id]}
            <path d={sectorPath(q.qBase)} fill={RADAR_COLORS.emerald} class="radar-clean-flash" />
          {/key}
        {/if}
      {/each}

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
        <g transform={`translate(0 ${cy}) scale(1 ${trailScale}) translate(0 ${-cy})`}>
          <path d={beamTrailPath} fill={`url(#${beamTrailGradId})`} />
          <path d={beamCorePath} fill={`url(#${beamCoreGradId})`} />
        </g>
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

      <!-- Previous-Scan Ghosts & Emerald Fix Dissolves (Retest Comparison) -->
      {#if ghostPassActive && solvedGhosts.length > 0}
        {#each solvedGhosts as ghost (`${pingArmedPassId}-ghost-${ghost.id}`)}
          {@const gst = ringStyle(ghost.ring)}
          {@const gconn = connectorStart(ghost.dx, ghost.dy, ghost.pillBox.x1, ghost.pillBox.y1, ghost.pillBox.x2, ghost.pillBox.y2)}
          {@const isResolving = resolvedGhostSet.has(ghost.id)}
          {@const showGhost =
            !isResolving &&
            sweepMode !== 'idle' &&
            !sweptGhostSet.has(ghost.id) &&
            !hasRelatedBlip(ghost.id, detectedSet) &&
            !(ghost.id === 'dns' && liveDnsPending && detectedSet.has(DNS_PENDING_ID))}
          {#if isResolving}
            <g class="radar-ghost-resolve" aria-hidden="true">
              <circle
                cx={ghost.dx}
                cy={ghost.dy}
                r="4.5"
                fill="none"
                stroke={RADAR_COLORS.emerald}
                stroke-width="1.25"
                class="radar-resolve-ring"
                style={`transform-origin: ${ghost.dx}px ${ghost.dy}px;`}
              />
              <circle
                cx={ghost.dx}
                cy={ghost.dy}
                r="3.8"
                fill={RADAR_COLORS.emerald}
                class="radar-echo-core"
                style={`transform-origin: ${ghost.dx}px ${ghost.dy}px;`}
              />
              <g class="radar-echo-fade">
                <line
                  x1={gconn.lx1}
                  y1={gconn.ly1}
                  x2={gconn.lx2}
                  y2={gconn.ly2}
                  stroke="rgba(74, 222, 128, 0.35)"
                  stroke-width="0.9"
                  stroke-dasharray="1.8 1.8"
                  stroke-linecap="round"
                />
                <rect
                  x={ghost.pillBox.x1.toFixed(1)}
                  y={ghost.pillBox.y1.toFixed(1)}
                  width={ghost.pw}
                  height={ghost.ph}
                  rx="4"
                  fill="rgba(15, 23, 42, 0.55)"
                  stroke="rgba(74, 222, 128, 0.32)"
                  stroke-width="0.8"
                  stroke-dasharray="2.2 1.8"
                />
                <text
                  x={ghost.pillBox.bx.toFixed(1)}
                  y={(ghost.pillBox.by + 3.7).toFixed(1)}
                  text-anchor="middle"
                  fill="#86efac"
                  fill-opacity="0.65"
                  font-size="10.5"
                  font-weight="500"
                >{ghost.label}</text>
              </g>
            </g>
          {:else if showGhost}
            <g class="radar-ghost-node" aria-hidden="true">
              <circle
                cx={ghost.dx}
                cy={ghost.dy}
                r="3.9"
                fill="rgba(11, 18, 32, 0.75)"
                stroke={gst.ping || gst.tick}
                stroke-opacity="0.52"
                stroke-width="1.2"
                stroke-dasharray="2.1 1.8"
              />
              <line
                x1={gconn.lx1}
                y1={gconn.ly1}
                x2={gconn.lx2}
                y2={gconn.ly2}
                stroke={gst.tick}
                stroke-opacity="0.42"
                stroke-width="0.9"
                stroke-dasharray="1.8 1.8"
                stroke-linecap="round"
              />
              <rect
                x={ghost.pillBox.x1.toFixed(1)}
                y={ghost.pillBox.y1.toFixed(1)}
                width={ghost.pw}
                height={ghost.ph}
                rx="4"
                fill="rgba(15, 23, 42, 0.64)"
                stroke={gst.border}
                stroke-opacity="0.55"
                stroke-width="0.8"
                stroke-dasharray="2.2 1.8"
              />
              <text
                x={ghost.pillBox.bx.toFixed(1)}
                y={(ghost.pillBox.by + 3.7).toFixed(1)}
                text-anchor="middle"
                fill={gst.text}
                fill-opacity="0.56"
                font-size="10.5"
                font-weight="500"
              >{ghost.label}</text>
            </g>
          {/if}
        {/each}
      {/if}

      <!-- Zero-Overlap Solved Blips -->
      {#if settled || liveActive}
        {#key blipGroupKey}
          {#each solvedBlips as node (node.id)}
            {@const st = ringStyle(node.ring)}
            {@const conn = connectorStart(node.dx, node.dy, node.pillBox.x1, node.pillBox.y1, node.pillBox.x2, node.pillBox.y2)}
            {@const hidden = sweepMode !== 'idle' && !detectedSet.has(node.id)}
            {@const shouldPing = pingArmedPassId > 0 && Boolean(st.ping)}
            {#if !hidden && node.id === DNS_PENDING_ID}
              <g class="radar-blip-node" out:fade|global={{ duration: prefersReducedMotion() ? 0 : 200 }}>
                <g class="radar-blip-dot" style={`transform-origin: ${node.dx}px ${node.dy}px;`}>
                  <circle
                    cx={node.dx}
                    cy={node.dy}
                    r="4.1"
                    fill="none"
                    stroke={RADAR_COLORS.emerald}
                    stroke-width="1.1"
                    class="radar-pending-ring"
                    style={`transform-origin: ${node.dx}px ${node.dy}px;`}
                  />
                  <circle
                    cx={node.dx}
                    cy={node.dy}
                    r="4.1"
                    fill="#0f172a"
                    stroke={RADAR_COLORS.emerald}
                    stroke-opacity="0.7"
                    stroke-width="1.35"
                    class="radar-pending-core"
                  />
                </g>
                <g class="radar-blip-label" style={`transform-origin: ${node.dx}px ${node.dy}px;`}>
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
            {:else if !hidden}
              <g
                class="radar-blip-node"
                class:is-dimmed={activeId !== null && activeId !== node.id}
                class:is-active={activeId === node.id}
                role={interactive ? 'button' : undefined}
                tabindex={interactive ? 0 : undefined}
                aria-label={interactive ? blipAria(node) : undefined}
                aria-describedby={interactive && tipId === node.id ? tipDomId : undefined}
                aria-pressed={interactive ? pinnedId === node.id : undefined}
                onpointerenter={(e) => {
                  if (interactive && e.pointerType === 'mouse') hoverId = node.id;
                }}
                onpointerleave={(e) => {
                  if (e.pointerType === 'mouse' && hoverId === node.id) hoverId = null;
                }}
                onfocus={(e) => {
                  if (interactive && e.currentTarget.matches(':focus-visible')) hoverId = node.id;
                }}
                onblur={() => {
                  if (hoverId === node.id) hoverId = null;
                }}
                onclick={() => togglePin(node.id)}
                onkeydown={(e) => handleBlipKey(e, node.id)}
              >
                {#if interactive}
                  <circle cx={node.dx} cy={node.dy} r="11" class="radar-blip-hit" />
                  {#if activeId === node.id && externalFocusId === node.id && focusPingEpoch > 0}
                    {#key focusPingEpoch}
                      <circle
                        cx={node.dx}
                        cy={node.dy}
                        r="4.8"
                        fill="none"
                        stroke={st.ping || st.tick}
                        stroke-width="1.2"
                        class="radar-hit-ping"
                        style={`transform-origin: ${node.dx}px ${node.dy}px;`}
                      />
                    {/key}
                  {/if}
                {/if}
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
                    {#if isNewAnomalyBlip(node)}
                      <circle
                        cx={node.dx}
                        cy={node.dy}
                        r={node.ring === 'inner' ? 5.4 : 4.8}
                        fill="none"
                        stroke={st.ping}
                        stroke-width={node.ring === 'inner' ? '1.3' : '1.1'}
                        class="radar-hit-ping is-echo"
                        style={`transform-origin: ${node.dx}px ${node.dy}px;`}
                      />
                    {/if}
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

    {#if tipNode}
      {#key tipNode.id}
        <div
          id={tipDomId}
          role="tooltip"
          class="radar-tip"
          class:is-above={tipAbove}
          class:is-pinned={tipPinned}
          style={tipStyle}
        >
          <p class="radar-tip-title" style="color:{ringStyle(tipNode.ring).text}">{tipTitle}</p>
          {#each tipLines as line}
            <p class="radar-tip-fact">{line}</p>
          {/each}
          {#if tipPinned && onLocate}
            <button
              type="button"
              class="radar-tip-action"
              onclick={() => {
                const node = tipNode;
                if (!node) return;
                pinnedId = null;
                onLocate?.({ blipId: node.id, quadrant: node.quadrant });
              }}
            >{gr.tip.locate}</button>
          {/if}
        </div>
      {/key}
    {/if}
    </div>
  </div>
</div>
