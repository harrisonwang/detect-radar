import { onDestroy } from 'svelte';
import { easeInOut, easeOut } from './flowStage';
import { prefersReducedMotion } from './safeBrowser';

interface CyclicFlowOpts {
  busy: () => boolean;
  hasResult: () => boolean;
  hasLowerReady: () => boolean;
  upperPhase: () => 'probe' | 'collect' | 'done';
  upperHalted: () => boolean;
  lowerArriveMs: number;
  upperCycleMs: number;
  upperCollectMs: number;
}

export function createCyclicFlowAnim(opts: CyclicFlowOpts) {
  let lowerT = $state(1);
  let lowerActive = $state(false);
  let upperT = $state(1);
  let upperActive = $state(false);
  let verdictPulseT = $state(1);
  let verdictPulsing = $state(false);

  let rafId = 0;
  let hadLiveScan = false;
  let lastBusy = false;
  let scanStartAt = 0;
  let lowerPhase: 'idle' | 'probing' | 'arriving' | 'finishing' | 'docked' = 'idle';
  let lowerArrivedAt = 0;
  let lowerFromT = 0;
  let upperState: 'idle' | 'probe' | 'collect' | 'done' | 'finishing' | 'docked' = 'idle';
  let upperStartAt = 0;
  let upperFromT = 0;
  let pendingRipple = false;
  let rippleStartAt = 0;

  const stop = () => {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  };

  const step = (now: number) => {
    let keep = false;
    if (lowerPhase === 'probing') {
      lowerT = easeOut(Math.min(1, (now - scanStartAt) / 850)) * 0.42;
      lowerActive = true; keep = true;
    } else if (lowerPhase === 'arriving') {
      const u = Math.min(1, (now - lowerArrivedAt) / opts.lowerArriveMs);
      const mid = Math.max(lowerFromT, 0.5);
      lowerT = u < 0.42
        ? lowerFromT + easeInOut(u / 0.42) * (mid - lowerFromT)
        : u < 0.58 ? mid : mid + easeInOut((u - 0.58) / 0.42) * (1 - mid);
      if (u >= 1) { lowerT = 1; lowerActive = false; lowerPhase = 'docked'; }
      else { lowerActive = true; keep = true; }
    } else if (lowerPhase === 'finishing') {
      const u = Math.min(1, (now - lowerArrivedAt) / 700);
      lowerT = lowerFromT + easeInOut(u) * (1 - lowerFromT);
      if (u >= 1) { lowerT = 1; lowerActive = false; lowerPhase = 'docked'; }
      else { lowerActive = true; keep = true; }
    }

    if (upperState === 'probe') {
      upperActive = true;
      const cycle = ((now - scanStartAt) % opts.upperCycleMs) / opts.upperCycleMs;
      upperT = cycle < 0.72
        ? easeInOut(cycle / 0.72) * 0.51
        : 0.51 - Math.sin(((cycle - 0.72) / 0.28) * Math.PI) * 0.025;
      keep = true;
    } else if (upperState === 'collect' || upperState === 'finishing') {
      const dur = upperState === 'collect' ? opts.upperCollectMs : 750;
      const u = Math.min(1, (now - upperStartAt) / dur);
      upperT = upperFromT + easeInOut(u) * (1 - upperFromT);
      if (u >= 1) { upperT = 1; upperActive = false; upperState = 'docked'; }
      else { upperActive = true; keep = true; }
    }

    if (pendingRipple && lowerPhase === 'docked' && upperState === 'docked') {
      pendingRipple = false; verdictPulsing = true; rippleStartAt = now; verdictPulseT = 0; keep = true;
    }
    if (verdictPulsing) {
      const u = Math.min(1, (now - rippleStartAt) / 1000);
      verdictPulseT = easeOut(u);
      if (u >= 1) { verdictPulsing = false; verdictPulseT = 1; } else keep = true;
    }
    rafId = keep ? requestAnimationFrame(step) : 0;
  };

  const ensureRaf = () => { if (!rafId) rafId = requestAnimationFrame(step); };
  const dockAll = () => {
    lowerPhase = 'docked'; lowerT = 1; lowerActive = false;
    upperState = 'docked'; upperT = 1; upperActive = false;
    verdictPulsing = false; verdictPulseT = 1; stop();
  };

  onDestroy(stop);

  $effect(() => {
    const busy = opts.busy();
    const hasResult = opts.hasResult();
    const lowerReady = opts.hasLowerReady();
    const up = opts.upperPhase();
    const halted = opts.upperHalted();
    const reduced = prefersReducedMotion();

    if (busy) {
      if (!lastBusy) {
        lastBusy = true; hadLiveScan = true; scanStartAt = performance.now();
        pendingRipple = false; verdictPulsing = false; verdictPulseT = 1;
        if (reduced) {
          lowerPhase = lowerReady ? 'docked' : 'probing'; lowerT = lowerReady ? 1 : 0.42; lowerActive = false;
          upperState = up; upperT = up === 'probe' ? 0.5 : 1; upperActive = false; stop(); return;
        }
        lowerPhase = lowerReady ? 'arriving' : 'probing'; lowerArrivedAt = scanStartAt; lowerFromT = 0; lowerT = 0; lowerActive = true;
        upperState = up === 'done' ? 'docked' : up; upperStartAt = scanStartAt; upperFromT = 0; upperT = 0; upperActive = upperState !== 'docked';
        ensureRaf();
      } else if (reduced) {
        if (lowerReady) { lowerPhase = 'docked'; lowerT = 1; }
        upperT = up === 'probe' ? 0.5 : 1;
      } else {
        if (lowerReady && lowerPhase === 'probing') { lowerPhase = 'arriving'; lowerArrivedAt = performance.now(); lowerFromT = lowerT; ensureRaf(); }
        if (up === 'collect' && upperState === 'probe') {
          upperState = 'collect'; upperStartAt = performance.now(); upperFromT = Math.max(upperT, 0.48); upperActive = true; ensureRaf();
        } else if (up === 'done') {
          if (upperState === 'probe') { upperState = 'collect'; upperStartAt = performance.now(); upperFromT = Math.max(upperT, 0.48); upperActive = true; }
          if (lowerPhase === 'probing') { lowerPhase = 'arriving'; lowerArrivedAt = performance.now(); lowerFromT = lowerT; }
          ensureRaf();
        }
      }
      return;
    }

    lastBusy = false;
    if (hasResult && hadLiveScan) {
      hadLiveScan = false; pendingRipple = false;
      if (reduced) { dockAll(); return; }
      const now = performance.now();
      if (lowerActive && lowerT < 0.98) { lowerPhase = 'finishing'; lowerArrivedAt = now; lowerFromT = lowerT; }
      else { lowerPhase = 'docked'; lowerT = 1; lowerActive = false; }
      if (upperActive && !halted && upperT < 0.98) { upperState = 'finishing'; upperStartAt = now; upperFromT = upperT; }
      else { upperState = 'docked'; upperT = 1; upperActive = false; }
      pendingRipple = true; ensureRaf();
    } else if (!hasResult || (!pendingRipple && !verdictPulsing && lowerPhase !== 'finishing' && upperState !== 'finishing')) {
      hadLiveScan = false; pendingRipple = false; dockAll();
    }
  });

  return {
    get lowerT() { return lowerT; },
    get lowerActive() { return lowerActive; },
    get upperT() { return upperT; },
    get upperActive() { return upperActive; },
    get verdictPulseT() { return verdictPulseT; },
    get verdictPulsing() { return verdictPulsing; },
    get pendingRipple() { return pendingRipple; },
  };
}

interface DualProbeOpts {
  busy: () => boolean;
  hasResult: () => boolean;
  v4Done: () => boolean;
  v6Done: () => boolean;
  v4Halted: () => boolean;
  v6Halted: () => boolean;
}

export function createDualProbeFlowAnim(opts: DualProbeOpts) {
  let v4T = $state(1);
  let v4Active = $state(false);
  let v6T = $state(1);
  let v6Active = $state(false);
  let verdictPulseT = $state(1);
  let verdictPulsing = $state(false);

  let rafId = 0;
  let hadLiveScan = false;
  let lastBusy = false;
  let scanStartAt = 0;
  let v4Phase: 'idle' | 'probing' | 'arriving' | 'finishing' | 'docked' = 'idle';
  let v4ArrivedAt = 0;
  let v4FromT = 0;
  let v6Phase: 'idle' | 'probing' | 'arriving' | 'finishing' | 'docked' = 'idle';
  let v6ArrivedAt = 0;
  let v6FromT = 0;
  let pendingRipple = false;
  let rippleStartAt = 0;

  const stop = () => { if (rafId) { cancelAnimationFrame(rafId); rafId = 0; } };

  const step = (now: number) => {
    let keep = false;
    if (v4Phase === 'probing') { v4T = easeOut(Math.min(1, (now - scanStartAt) / 850)) * 0.45; v4Active = true; keep = true; }
    else if (v4Phase === 'arriving' || v4Phase === 'finishing') {
      const u = Math.min(1, (now - v4ArrivedAt) / 850);
      v4T = v4FromT + easeInOut(u) * (1 - v4FromT);
      if (u >= 1) { v4T = 1; v4Active = false; v4Phase = 'docked'; } else { v4Active = true; keep = true; }
    }
    if (v6Phase === 'probing') { v6T = easeOut(Math.min(1, (now - scanStartAt) / 900)) * 0.45; v6Active = true; keep = true; }
    else if (v6Phase === 'arriving' || v6Phase === 'finishing') {
      const u = Math.min(1, (now - v6ArrivedAt) / 850);
      v6T = v6FromT + easeInOut(u) * (1 - v6FromT);
      if (u >= 1) { v6T = 1; v6Active = false; v6Phase = 'docked'; } else { v6Active = true; keep = true; }
    }
    if (pendingRipple && v4Phase === 'docked' && v6Phase === 'docked') {
      pendingRipple = false; verdictPulsing = true; rippleStartAt = now; verdictPulseT = 0; keep = true;
    }
    if (verdictPulsing) {
      const u = Math.min(1, (now - rippleStartAt) / 1000);
      verdictPulseT = easeOut(u);
      if (u >= 1) { verdictPulsing = false; verdictPulseT = 1; } else keep = true;
    }
    rafId = keep ? requestAnimationFrame(step) : 0;
  };

  const ensureRaf = () => { if (!rafId) rafId = requestAnimationFrame(step); };
  const dockAll = () => {
    v4Phase = 'docked'; v4T = 1; v4Active = false;
    v6Phase = 'docked'; v6T = 1; v6Active = false;
    verdictPulsing = false; verdictPulseT = 1; stop();
  };

  onDestroy(stop);

  $effect(() => {
    const busy = opts.busy();
    const hasResult = opts.hasResult();
    const v4Ready = opts.v4Done();
    const v6Ready = opts.v6Done();
    const v4Halted = opts.v4Halted();
    const v6Halted = opts.v6Halted();
    const reduced = prefersReducedMotion();

    if (busy) {
      if (!lastBusy) {
        lastBusy = true; hadLiveScan = true; scanStartAt = performance.now();
        pendingRipple = false; verdictPulsing = false; verdictPulseT = 1;
        if (reduced) {
          v4Phase = v4Ready ? 'docked' : 'probing'; v4T = v4Ready ? 1 : 0.45; v4Active = false;
          v6Phase = v6Ready ? 'docked' : 'probing'; v6T = v6Ready ? 1 : 0.45; v6Active = false; stop(); return;
        }
        v4Phase = v4Ready ? 'arriving' : 'probing'; v4ArrivedAt = scanStartAt; v4FromT = 0; v4T = 0; v4Active = true;
        v6Phase = v6Ready ? 'arriving' : 'probing'; v6ArrivedAt = scanStartAt; v6FromT = 0; v6T = 0; v6Active = true;
        ensureRaf();
      } else if (reduced) {
        if (v4Ready) { v4Phase = 'docked'; v4T = 1; }
        if (v6Ready) { v6Phase = 'docked'; v6T = 1; }
      } else {
        if (v4Ready && v4Phase === 'probing') { v4Phase = 'arriving'; v4ArrivedAt = performance.now(); v4FromT = v4T; ensureRaf(); }
        if (v6Ready && v6Phase === 'probing') { v6Phase = 'arriving'; v6ArrivedAt = performance.now(); v6FromT = v6T; ensureRaf(); }
      }
      return;
    }

    lastBusy = false;
    if (hasResult && hadLiveScan) {
      hadLiveScan = false; pendingRipple = false;
      if (reduced) { dockAll(); return; }
      const now = performance.now();
      if (v4Active && !v4Halted && v4T < 0.98) { v4Phase = 'finishing'; v4ArrivedAt = now; v4FromT = v4T; }
      else { v4Phase = 'docked'; v4T = 1; v4Active = false; }
      if (v6Active && !v6Halted && v6T < 0.98) { v6Phase = 'finishing'; v6ArrivedAt = now; v6FromT = v6T; }
      else { v6Phase = 'docked'; v6T = 1; v6Active = false; }
      pendingRipple = true; ensureRaf();
    } else if (!hasResult || (!pendingRipple && !verdictPulsing && v4Phase !== 'finishing' && v6Phase !== 'finishing')) {
      hadLiveScan = false; pendingRipple = false; dockAll();
    }
  });

  return {
    get v4T() { return v4T; },
    get v4Active() { return v4Active; },
    get v6T() { return v6T; },
    get v6Active() { return v6Active; },
    get verdictPulseT() { return verdictPulseT; },
    get verdictPulsing() { return verdictPulsing; },
    get pendingRipple() { return pendingRipple; },
  };
}
