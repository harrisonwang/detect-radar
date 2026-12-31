import { QUADRANT_META, RADAR_GEO, type RadarRing } from '../../lib/radarSolver';
import type { RadarGrade } from '../../lib/types';

export { connectorStart, DIAL_TICKS, ringStyle } from '../../lib/radarSolver';

export const RADAR_THEME_COLORS = {
  emerald: 'var(--sig)',
  amber: 'var(--warn)',
  coral: 'var(--leak)',
  hint: 'var(--info)',
  unknown: 'var(--unknown)',
} as const;

export const GRADE_THEME_COLOR: Record<RadarGrade, string> = {
  SS: 'var(--sig)',
  S: 'var(--sig)',
  A: 'var(--sig)',
  B: 'var(--warn)',
  C: 'var(--leak)',
  D: 'var(--leak)',
  '?': 'var(--unknown)',
};

export function radarRingTheme(ring: RadarRing) {
  if (ring === 'inner') {
    return {
      tick: 'var(--radar-tick-leak)',
      fill: 'var(--radar-pill-leak)',
      text: 'var(--radar-pill-text-leak)',
      border: 'var(--radar-pill-border-leak)',
      ping: 'var(--leak)',
    };
  }
  if (ring === 'middle') {
    return {
      tick: 'var(--radar-tick-warn)',
      fill: 'var(--radar-pill-warn)',
      text: 'var(--radar-pill-text-warn)',
      border: 'var(--radar-pill-border-warn)',
      ping: 'var(--warn)',
    };
  }
  if (ring === 'outer_hint') {
    return {
      tick: 'var(--radar-tick-info)',
      fill: 'var(--radar-pill-info)',
      text: 'var(--radar-pill-text-info)',
      border: 'var(--radar-pill-border-info)',
      ping: 'var(--info)',
    };
  }
  return {
    tick: 'var(--border-default)',
    fill: 'var(--radar-pill-unknown)',
    text: 'var(--text-muted)',
    border: 'var(--border-default)',
    ping: '',
  };
}

export const { cx, cy, R_outer, R_middle, R_inner, W, H } = RADAR_GEO;
const R_beam = R_outer - 1;
const startRad = Math.PI;
const trailRad = ((180 - 70) * Math.PI) / 180;
const coreRad = ((180 - 18) * Math.PI) / 180;

export const sx = +(cx + R_beam * Math.cos(startRad)).toFixed(2);
export const sy = +(cy + R_beam * Math.sin(startRad)).toFixed(2);
const tx = +(cx + R_beam * Math.cos(trailRad)).toFixed(2);
const ty = +(cy + R_beam * Math.sin(trailRad)).toFixed(2);
const kx = +(cx + R_beam * Math.cos(coreRad)).toFixed(2);
const ky = +(cy + R_beam * Math.sin(coreRad)).toFixed(2);

export const beamTrailPath = `M ${cx} ${cy} L ${tx} ${ty} A ${R_beam} ${R_beam} 0 0 1 ${sx} ${sy} Z`;
export const beamCorePath = `M ${cx} ${cy} L ${kx} ${ky} A ${R_beam} ${R_beam} 0 0 1 ${sx} ${sy} Z`;

export const QUAD_SWEEP = QUADRANT_META.map((q) => ({
  id: q.id,
  start: (q.qBase - 180 + 360) % 360,
}));

export const SCAN_DEG_PER_MS = 360 / 1560;
export const FOCUS_CENTER = 45;
export const FOCUS_AMP = 50;
export const FOCUS_OMEGA = SCAN_DEG_PER_MS / FOCUS_AMP;
export const REVEAL_FULL_MS = 1050;

export function blipTriggerOffset(nodeSweepDeg: number, startDeg: number): number {
  const startMod = ((startDeg % 360) + 360) % 360;
  const diff = (nodeSweepDeg - startMod + 360) % 360;
  return diff < 6 ? 12 : diff;
}

export function crossedAngle(from: number, to: number, target: number): boolean {
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  const k = Math.ceil((lo - target) / 360);
  return target + k * 360 <= hi;
}

export function inFocusArc(sweepDeg: number): boolean {
  const rel = ((((sweepDeg - FOCUS_CENTER) % 360) + 540) % 360) - 180;
  return Math.abs(rel) <= FOCUS_AMP - 3;
}

export function rimArcPath(qBase: number): string {
  const pad = 2.4;
  const a0 = ((qBase + pad) * Math.PI) / 180;
  const a1 = ((qBase + 90 - pad) * Math.PI) / 180;
  const x0 = +(cx + R_outer * Math.cos(a0)).toFixed(2);
  const y0 = +(cy + R_outer * Math.sin(a0)).toFixed(2);
  const x1 = +(cx + R_outer * Math.cos(a1)).toFixed(2);
  const y1 = +(cy + R_outer * Math.sin(a1)).toFixed(2);
  return `M ${x0} ${y0} A ${R_outer} ${R_outer} 0 0 1 ${x1} ${y1}`;
}

export function sectorPath(qBase: number): string {
  const a0 = (qBase * Math.PI) / 180;
  const a1 = ((qBase + 90) * Math.PI) / 180;
  const r = R_outer - 1;
  const x0 = +(cx + r * Math.cos(a0)).toFixed(2);
  const y0 = +(cy + r * Math.sin(a0)).toFixed(2);
  const x1 = +(cx + r * Math.cos(a1)).toFixed(2);
  const y1 = +(cy + r * Math.sin(a1)).toFixed(2);
  return `M ${cx} ${cy} L ${x0} ${y0} A ${r} ${r} 0 0 1 ${x1} ${y1} Z`;
}
