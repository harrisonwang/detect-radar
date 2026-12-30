import { untrack } from 'svelte';
import { hasRelatedBlip } from '../../lib/radarLinks';
import type { RadarSummary } from '../../lib/radarProjection';
import type { RadarQuadrantId, RadarRing, SolvedRadarBlip } from '../../lib/radarSolver';
import { prefersReducedMotion } from '../../lib/safeBrowser';
import type { ScanScenario } from '../../lib/types';
import {
  blipTriggerOffset,
  crossedAngle,
  FOCUS_AMP,
  FOCUS_CENTER,
  FOCUS_OMEGA,
  inFocusArc,
  QUAD_SWEEP,
  REVEAL_FULL_MS,
  SCAN_DEG_PER_MS,
} from './radarGeometry';

export const DNS_PENDING_ID = 'dns_pending';
const isAnomalyRing = (ring: RadarRing) => ring === 'inner' || ring === 'middle';

interface RadarSweepInput {
  scenario: () => ScanScenario;
  summary: () => RadarSummary | null;
  isScanning: () => boolean;
  settled: () => boolean;
  liveActive: () => boolean;
  liveDnsPending: () => boolean;
  baseScanKey: () => string;
  isAllClear: () => boolean;
  solvedBlips: () => SolvedRadarBlip[];
  solvedGhosts: () => SolvedRadarBlip[];
  prevBlipsLen: () => number;
  currentFinalIds: () => Set<string>;
  cleanSet: () => Set<RadarQuadrantId>;
}

export function createRadarSweep(input: RadarSweepInput) {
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

  let lockedQuadrants = $state<RadarQuadrantId[]>([]);
  let flashEpochs = $state<Record<RadarQuadrantId, number>>({ TL: 0, TR: 0, BL: 0, BR: 0 });
  const lockedLookup = new Set<RadarQuadrantId>();
  const enteredQuadrants = new Set<RadarQuadrantId>();

  let ghostPassActive = $state(false);
  let sweptGhostIds = $state<string[]>([]);
  let resolvedGhostIds = $state<string[]>([]);
  let sweptGhostSet = $derived(new Set(sweptGhostIds));
  let resolvedGhostSet = $derived(new Set(resolvedGhostIds));
  const sweptGhostLookup = new Set<string>();
  const resolvedGhostLookup = new Set<string>();
  let prevScenario = untrack(() => input.scenario());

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
    if (g.id === 'dns' && untrack(() => input.liveDnsPending())) return 'wait';
    if (hasRelatedBlip(g.id, untrack(() => input.currentFinalIds()))) return 'hide';
    const sum = untrack(() => input.summary());
    if (sum && sum.grade.grade === '?' && sum.grade.outerUnknownCount === 0 && (g.quadrant === 'TR' || g.quadrant === 'BL')) {
      return 'hide';
    }
    return isAnomalyRing(g.ring) ? 'resolve' : 'hide';
  }

  function sweepGhosts(from: number, to: number, flush = false) {
    if (!ghostPassActive) return;
    const sweptHits: string[] = [];
    const resolvedHits: string[] = [];
    for (const g of untrack(() => input.solvedGhosts())) {
      if (sweptGhostLookup.has(g.id)) continue;
      if (!flush && !crossedAngle(from, to, g.sweepDeg)) continue;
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
    if (untrack(() => input.cleanSet()).has(q)) flashEpochs = { ...flashEpochs, [q]: flashEpochs[q] + 1 };
  }

  function sweepQuadrants(from: number, to: number) {
    if (to <= from) return;
    const nodes = untrack(() => input.solvedBlips());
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
    const nodes = untrack(() => input.solvedBlips());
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

  $effect(() => {
    const nextScenario = input.scenario();
    if (nextScenario !== prevScenario) {
      prevScenario = nextScenario;
      if (untrack(() => sweepMode) === 'idle') pingArmedPassId = 0;
    }
  });

  $effect(() => {
    const scanning = input.isScanning();
    const isSettled = input.settled();
    const scanKey = input.baseScanKey();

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
      resetGhosts(untrack(() => input.prevBlipsLen()) > 0);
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
        const speedRatio = focusActive ? stepFocus(dt) : ((currentBeamDeg += dt * SCAN_DEG_PER_MS), 1);
        beamDeg = +currentBeamDeg.toFixed(1);
        easeTrail(speedRatio, dt);
        if (untrack(() => input.liveActive())) {
          liveSeen = true;
          const nodes = sweepDetect(prev, currentBeamDeg);
          sweepGhosts(prev, currentBeamDeg);
          sweepQuadrants(prev, currentBeamDeg);
          if (
            !focusActive &&
            untrack(() => input.liveDnsPending()) &&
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
      return () => { if (rafId) window.cancelAnimationFrame(rafId); };
    }

    if (!isSettled || !scanKey || scanKey === lastSweptBaseKey) {
      sweepMode = 'idle';
      focusing = false;
      focusActive = false;
      beamOpacity = 0;
      beamFading = false;
      if (!isSettled || !scanKey) {
        pingArmedPassId = 0;
        allClearEpoch = 0;
      }
      resetGhosts(false);
      return;
    }

    lastSweptBaseKey = scanKey;
    const hadLive = liveSeen;
    liveSeen = false;
    if (!hadLive) {
      resetDetected();
      resetLocks();
      resetGhosts(untrack(() => input.prevBlipsLen()) > 0);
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
      const targets: Array<{ sweepDeg: number }> = untrack(() => input.solvedBlips()).filter((n) => !detectedLookup.has(n.id));
      if (ghostPassActive) {
        const curSet = untrack(() => input.currentFinalIds());
        for (const g of untrack(() => input.solvedGhosts())) {
          if (!sweptGhostLookup.has(g.id) && !hasRelatedBlip(g.id, curSet)) targets.push(g);
        }
      }
      return targets;
    };
    const fireAllClear = () => {
      if (!allClearFired && untrack(() => input.isAllClear())) {
        allClearFired = true;
        allClearEpoch += 1;
      }
    };
    const finish = () => {
      currentBeamDeg = ((currentBeamDeg % 360) + 360) % 360;
      beamDeg = +currentBeamDeg.toFixed(1);
      sweepGhosts(0, 0, true);
      sweepMode = 'idle';
      focusActive = false;
      focusing = false;
      beamFading = true;
      beamOpacity = 0;
      for (const { id } of QUAD_SWEEP) lockQuadrant(id);
      fireAllClear();
    };

    const remaining = undetected();
    if (hadLive && focusActive && remaining.every((n) => inFocusArc(n.sweepDeg))) {
      if (remaining.length === 0) { finish(); return; }
      const fromDeg = currentBeamDeg;
      const targets = remaining.map((n) => fromDeg + (((((n.sweepDeg - fromDeg) % 360) + 540) % 360) - 180));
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
          const prev = currentBeamDeg;
          currentBeamDeg = fromDeg + (1 - Math.pow(1 - p, 1.45)) * travel;
          beamDeg = +currentBeamDeg.toFixed(1);
          easeTrail(dir, dt);
          sweepDetect(prev, currentBeamDeg);
          sweepGhosts(prev, currentBeamDeg);
          if (p < 1) rafId = window.requestAnimationFrame(tickLock);
          else finish();
        };
        rafId = window.requestAnimationFrame(tickLock);
        return () => { if (rafId) window.cancelAnimationFrame(rafId); };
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
        if (undetected().length === 0 || now - startTime > 1800) { finish(); return; }
        rafId = window.requestAnimationFrame(tickFocus);
      };
      rafId = window.requestAnimationFrame(tickFocus);
      return () => { if (rafId) window.cancelAnimationFrame(rafId); };
    }

    focusActive = false;
    focusing = false;
    if (hadLive && remaining.length === 0) { finish(); return; }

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
      const prev = currentBeamDeg;
      currentBeamDeg = startDeg + (1 - Math.pow(1 - p, 1.45)) * travel;
      beamDeg = +currentBeamDeg.toFixed(1);
      easeTrail(1, dt);
      sweepDetect(prev, currentBeamDeg);
      sweepGhosts(prev, currentBeamDeg);
      sweepQuadrants(prev, currentBeamDeg);
      if (p >= 0.88) fireAllClear();
      if (p < 1) rafId = window.requestAnimationFrame(tickReveal);
      else finish();
    };
    rafId = window.requestAnimationFrame(tickReveal);
    return () => { if (rafId) window.cancelAnimationFrame(rafId); };
  });

  let activeBeamQuadrant = $derived.by<RadarQuadrantId | null>(() => {
    if (sweepMode === 'idle') return null;
    if (focusing) return 'TL';
    const norm = ((beamDeg % 360) + 360) % 360;
    if (norm < 90) return 'TL';
    if (norm < 180) return 'TR';
    if (norm < 270) return 'BR';
    return 'BL';
  });

  return {
    get sweepMode() { return sweepMode; },
    get beamDeg() { return beamDeg; },
    get beamOpacity() { return beamOpacity; },
    get beamFading() { return beamFading; },
    get trailScale() { return trailScale; },
    get detectedSet() { return detectedSet; },
    get pingArmedPassId() { return pingArmedPassId; },
    get allClearEpoch() { return allClearEpoch; },
    get lockedQuadrants() { return lockedQuadrants; },
    get flashEpochs() { return flashEpochs; },
    get ghostPassActive() { return ghostPassActive; },
    get sweptGhostSet() { return sweptGhostSet; },
    get resolvedGhostSet() { return resolvedGhostSet; },
    get activeBeamQuadrant() { return activeBeamQuadrant; },
  };
}
