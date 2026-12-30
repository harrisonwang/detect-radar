export type RadarQuadrantId = 'TL' | 'TR' | 'BL' | 'BR';
export type RadarRing = 'inner' | 'middle' | 'outer_hint' | 'outer_unknown';

export interface RadarBlip {
  id: string;
  quadrant: RadarQuadrantId;
  label: string;
  ring: RadarRing;
}

interface PillBox {
  bx: number;
  by: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface SolvedRadarBlip extends RadarBlip {
  deg: number;
  rad: number;
  r: number;
  dx: number;
  dy: number;
  pw: number;
  ph: number;
  sweepDeg: number;
  pillBox: PillBox;
}

export const RADAR_GEO = {
  W: 304,
  H: 272,
  cx: 152,
  cy: 136,
  R_outer: 108,
  R_hint: 103,
  R_unknown: 98,
  R_middle: 74,
  R_inner: 42,
} as const;

export const QUADRANT_META: ReadonlyArray<{
  id: RadarQuadrantId;
  qBase: number;
  labelX: number;
  labelY: number;
  anchor: 'start' | 'end';
}> = [
  { id: 'TL', qBase: 180, labelX: 8, labelY: 17, anchor: 'start' },
  { id: 'TR', qBase: 270, labelX: 296, labelY: 17, anchor: 'end' },
  { id: 'BL', qBase: 90, labelX: 8, labelY: 262, anchor: 'start' },
  { id: 'BR', qBase: 0, labelX: 296, labelY: 262, anchor: 'end' },
];

export const RADAR_COLORS = {
  emerald: '#4ade80',
  amber: '#fbbf24',
  coral: '#f87171',
  hint: '#38bdf8',
  unknown: '#94a3b8',
} as const;

interface RectBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function estimateTextWidth(text: string, cjkW: number, asciiW: number): number {
  let w = 0;
  for (const ch of text) {
    if (ch.charCodeAt(0) > 255) {
      w += cjkW;
    } else if (ch === ' ') {
      w += asciiW * 0.55;
    } else if (/[A-Z]/.test(ch)) {
      w += asciiW * 1.1;
    } else {
      w += asciiW;
    }
  }
  return w;
}

function measurePill(text: string): { w: number; h: number } {
  const w = Math.ceil(estimateTextWidth(text, 11.4, 6.2) + 12);
  return { w, h: 16 };
}

function buildCornerBoxes(cornerLabels: Record<RadarQuadrantId, string>): RectBox[] {
  return QUADRANT_META.map((q) => {
    const w = Math.ceil(estimateTextWidth(cornerLabels[q.id], 12, 6.6) + 10);
    const x1 = q.anchor === 'start' ? 4 : Math.max(4, RADAR_GEO.W - 4 - w);
    const x2 = q.anchor === 'start' ? Math.min(RADAR_GEO.W - 4, 4 + w) : RADAR_GEO.W - 4;
    const isTop = q.id === 'TL' || q.id === 'TR';
    return {
      x1,
      y1: isTop ? 2 : 248,
      x2,
      y2: isTop ? 24 : 270,
    };
  });
}

function boxOverlap(a: RectBox, b: RectBox, pad = 0): number {
  const ox = Math.max(0, Math.min(a.x2 + pad, b.x2) - Math.max(a.x1 - pad, b.x1));
  const oy = Math.max(0, Math.min(a.y2 + pad, b.y2) - Math.max(a.y1 - pad, b.y1));
  return ox * oy;
}

function radiusForRing(ring: RadarRing): number {
  if (ring === 'inner') return RADAR_GEO.R_inner;
  if (ring === 'middle') return RADAR_GEO.R_middle;
  if (ring === 'outer_unknown') return RADAR_GEO.R_unknown;
  return RADAR_GEO.R_hint;
}

function solveQuadrantBlips(
  qId: RadarQuadrantId,
  qBase: number,
  blips: RadarBlip[],
  cornerBoxes: RectBox[],
): SolvedRadarBlip[] {
  const n = blips.length;
  if (n === 0) return [];

  const offsets =
    n === 1 ? [45] : n === 2 ? [27, 63] : n === 3 ? [21, 45, 69] : [15, 35, 55, 75];
  const { cx, cy, W, H } = RADAR_GEO;
  const isRight = qId === 'TR' || qId === 'BR';
  const isBottom = qId === 'BL' || qId === 'BR';
  const outX = isRight ? 1 : -1;

  const nodes = blips.map((b, idx) => {
    const deg = qBase + offsets[Math.min(idx, offsets.length - 1)];
    const rad = (deg * Math.PI) / 180;
    const r = radiusForRing(b.ring);
    const dx = +(cx + r * Math.cos(rad)).toFixed(2);
    const dy = +(cy + r * Math.sin(rad)).toFixed(2);
    const pill = measurePill(b.label);
    const sweepDeg = +((deg - 180 + 360) % 360).toFixed(1);
    return { ...b, deg, rad, r, dx, dy, pw: pill.w, ph: pill.h, sweepDeg };
  });

  type Candidate = PillBox & { baseCost: number };

  const candidatesPerNode: Candidate[][] = nodes.map((node) => {
    const cands: Array<{ bx: number; by: number }> = [];
    const hw = node.pw / 2;
    const hh = node.ph / 2;

    for (const gap of [8, 15]) {
      for (const dyShift of [0, -9, 9, -18, 18, -27, 27]) {
        cands.push({ bx: node.dx + outX * (hw + gap), by: node.dy + dyShift });
      }
    }

    for (const rp of [15, 24]) {
      cands.push({
        bx: node.dx + Math.cos(node.rad) * (hw * 0.65 + rp),
        by: node.dy + Math.sin(node.rad) * (hh + rp * 0.75),
      });
    }

    for (const vy of [-15, 15, -24, 24]) {
      for (const vx of [0, outX * 12, -outX * 10]) {
        cands.push({ bx: node.dx + vx, by: node.dy + vy });
      }
    }

    for (const inGap of [9, 15]) {
      for (const dyShift of [0, -10, 10]) {
        cands.push({ bx: node.dx - outX * (hw + inGap), by: node.dy + dyShift });
      }
    }

    return cands.map((c) => {
      const box: PillBox = {
        bx: +c.bx.toFixed(1),
        by: +c.by.toFixed(1),
        x1: c.bx - hw,
        y1: c.by - hh,
        x2: c.bx + hw,
        y2: c.by + hh,
      };

      let cost = 0.35 * Math.hypot(c.bx - node.dx, c.by - node.dy);

      if (box.x1 < 4) cost += 6000 + (4 - box.x1) * 180;
      if (box.x2 > W - 4) cost += 6000 + (box.x2 - (W - 4)) * 180;
      if (box.y1 < 4) cost += 6000 + (4 - box.y1) * 180;
      if (box.y2 > H - 4) cost += 6000 + (box.y2 - (H - 4)) * 180;

      if (isRight && box.x1 < cx + 2) cost += 2200 + (cx + 2 - box.x1) * 90;
      if (!isRight && box.x2 > cx - 2) cost += 2200 + (box.x2 - (cx - 2)) * 90;
      if (isBottom && box.y1 < cy + 2) cost += 2200 + (cy + 2 - box.y1) * 90;
      if (!isBottom && box.y2 > cy - 2) cost += 2200 + (box.y2 - (cy - 2)) * 90;

      for (const cb of cornerBoxes) {
        const area = boxOverlap(box, cb, 3);
        if (area > 0) cost += 8000 + area * 50;
      }

      for (const od of nodes) {
        const dotBox: RectBox = {
          x1: od.dx - 7.5,
          y1: od.dy - 7.5,
          x2: od.dx + 7.5,
          y2: od.dy + 7.5,
        };
        const area = boxOverlap(box, dotBox, 0);
        if (area > 0) cost += 9000 + area * 80;
      }

      if ((c.bx - node.dx) * outX > 0) cost -= 1.5;
      return { ...box, baseCost: cost };
    });
  });

  let bestCombo: Candidate[] | null = null;
  let bestCost = Infinity;
  const picked: Candidate[] = [];

  function dfs(idx: number, acc: number) {
    if (acc >= bestCost) return;
    if (idx === nodes.length) {
      bestCost = acc;
      bestCombo = picked.slice();
      return;
    }
    for (const cand of candidatesPerNode[idx]) {
      let penalty = 0;
      for (let j = 0; j < idx; j++) {
        const ov = boxOverlap(cand, picked[j], 3.2);
        if (ov > 0) penalty += 15000 + ov * 120;
      }
      picked.push(cand);
      dfs(idx + 1, acc + cand.baseCost + penalty);
      picked.pop();
    }
  }
  dfs(0, 0);

  const chosen = bestCombo ?? candidatesPerNode.map((list) => list[0]);
  return nodes.map((node, i) => ({
    ...node,
    pillBox: {
      bx: chosen[i].bx,
      by: chosen[i].by,
      x1: chosen[i].x1,
      y1: chosen[i].y1,
      x2: chosen[i].x2,
      y2: chosen[i].y2,
    },
  }));
}

export function solveAllRadarBlips(
  blips: RadarBlip[],
  cornerLabels: Record<RadarQuadrantId, string>,
): SolvedRadarBlip[] {
  const cornerBoxes = buildCornerBoxes(cornerLabels);
  const out: SolvedRadarBlip[] = [];
  for (const q of QUADRANT_META) {
    const qBlips = blips.filter((b) => b.quadrant === q.id);
    out.push(...solveQuadrantBlips(q.id, q.qBase, qBlips, cornerBoxes));
  }
  return out;
}

export const DIAL_TICKS = Array.from({ length: 12 }, (_, idx) => {
  const deg = idx * 30;
  const rad = (deg * Math.PI) / 180;
  const cardinal = deg % 90 === 0;
  const innerR = cardinal ? RADAR_GEO.R_outer - 5 : RADAR_GEO.R_outer - 3.2;
  let quadrant: RadarQuadrantId | null = null;
  if (!cardinal) {
    if (deg < 90) quadrant = 'BR';
    else if (deg < 180) quadrant = 'BL';
    else if (deg < 270) quadrant = 'TL';
    else quadrant = 'TR';
  }
  return {
    x1: +(RADAR_GEO.cx + innerR * Math.cos(rad)).toFixed(2),
    y1: +(RADAR_GEO.cy + innerR * Math.sin(rad)).toFixed(2),
    x2: +(RADAR_GEO.cx + RADAR_GEO.R_outer * Math.cos(rad)).toFixed(2),
    y2: +(RADAR_GEO.cy + RADAR_GEO.R_outer * Math.sin(rad)).toFixed(2),
    cardinal,
    quadrant,
  };
});

export function ringStyle(ring: RadarRing) {
  if (ring === 'inner') {
    return { tick: 'rgba(248, 113, 113, 0.55)', text: '#fca5a5', border: 'rgba(248, 113, 113, 0.36)', ping: RADAR_COLORS.coral };
  }
  if (ring === 'middle') {
    return { tick: 'rgba(251, 191, 36, 0.55)', text: '#fde68a', border: 'rgba(251, 191, 36, 0.34)', ping: RADAR_COLORS.amber };
  }
  if (ring === 'outer_hint') {
    return { tick: 'rgba(56, 189, 248, 0.45)', text: '#bae6fd', border: 'rgba(56, 189, 248, 0.28)', ping: '' };
  }
  return { tick: 'rgba(148, 163, 184, 0.45)', text: '#cbd5e1', border: 'rgba(100, 116, 139, 0.42)', ping: '' };
}

export function connectorStart(dx: number, dy: number, x1: number, y1: number, x2: number, y2: number) {
  const nearX = Math.max(x1, Math.min(dx, x2));
  const nearY = Math.max(y1, Math.min(dy, y2));
  const vx = nearX - dx;
  const vy = nearY - dy;
  const dist = Math.hypot(vx, vy) || 1;
  return {
    lx1: +(dx + (vx / dist) * Math.min(5.2, dist)).toFixed(2),
    ly1: +(dy + (vy / dist) * Math.min(5.2, dist)).toFixed(2),
    lx2: +nearX.toFixed(1),
    ly2: +nearY.toFixed(1),
  };
}
