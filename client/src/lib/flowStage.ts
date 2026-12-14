export type Pt = readonly [number, number];

export interface DiamondNodePositions {
  left: Pt;
  top: Pt;
  bottom: Pt;
  right: Pt;
}

export const DESKTOP_UPPER_PATH: readonly Pt[] = [
  [106, 148],
  [214, 84],
  [380, 84],
  [546, 84],
  [654, 148],
];

export const DESKTOP_UPPER_HALT: readonly Pt[] = [
  [106, 148],
  [214, 84],
  [318, 84],
];

export const DESKTOP_LOWER_PATH: readonly Pt[] = [
  [106, 148],
  [214, 212],
  [380, 212],
  [546, 212],
  [654, 148],
];

export const DESKTOP_LOWER_HALT: readonly Pt[] = [
  [106, 148],
  [214, 212],
  [318, 212],
];

export const MOBILE_UPPER_PATH: readonly Pt[] = [
  [170, 42],
  [78, 42],
  [78, 152],
  [166, 152],
  [166, 254],
];

export const MOBILE_UPPER_HALT: readonly Pt[] = [
  [170, 42],
  [78, 42],
  [78, 96],
];

export const MOBILE_LOWER_PATH: readonly Pt[] = [
  [170, 42],
  [262, 42],
  [262, 152],
  [174, 152],
  [174, 254],
];

export const MOBILE_LOWER_HALT: readonly Pt[] = [
  [170, 42],
  [262, 42],
  [262, 96],
];

export const DIAMOND_NODES_DESKTOP: DiamondNodePositions = {
  left: [106, 148],
  top: [380, 84],
  bottom: [380, 212],
  right: [654, 148],
};

export const DIAMOND_NODES_MOBILE: DiamondNodePositions = {
  left: [170, 42],
  top: [78, 152],
  bottom: [262, 152],
  right: [170, 254],
};

export function pillWidth(label: string, minW = 38): number {
  let w = 16;
  for (const ch of label) {
    w += /[\u3000-\u9fff]/.test(ch) ? 10 : 6.1;
  }
  return Math.max(minW, Math.ceil(w));
}

export function pointAlong(pts: readonly Pt[], rawT: number): { x: number; y: number } {
  const t = Math.max(0, Math.min(1, rawT));
  if (pts.length === 0) return { x: 0, y: 0 };
  if (pts.length === 1 || t <= 0) return { x: pts[0][0], y: pts[0][1] };
  if (t >= 1) return { x: pts[pts.length - 1][0], y: pts[pts.length - 1][1] };

  const lens: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - pts[i - 1][0];
    const dy = pts[i][1] - pts[i - 1][1];
    const len = Math.hypot(dx, dy);
    lens.push(len);
    total += len;
  }
  if (total === 0) return { x: pts[0][0], y: pts[0][1] };

  let target = t * total;
  for (let i = 0; i < lens.length; i++) {
    if (target <= lens[i] || i === lens.length - 1) {
      const local = lens[i] > 0 ? target / lens[i] : 0;
      return {
        x: pts[i][0] + (pts[i + 1][0] - pts[i][0]) * local,
        y: pts[i][1] + (pts[i + 1][1] - pts[i][1]) * local,
      };
    }
    target -= lens[i];
  }
  return { x: pts[pts.length - 1][0], y: pts[pts.length - 1][1] };
}

export function polyToD(pts: readonly Pt[]): string {
  return pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p[0]} ${p[1]}`).join(' ');
}

export function easeInOut(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function easeOut(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - x, 3);
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function truncateSvgText(str: string, max: number): string {
  let width = 0;
  let cutIdx = str.length;
  let overflow = false;
  for (let i = 0; i < str.length; i++) {
    const w = /[\u3000-\u9fff\uff00-\uffef]/.test(str[i]) ? 1 : 0.62;
    if (width + w > max) {
      overflow = true;
      break;
    }
    width += w;
    if (width <= max - 0.8) cutIdx = i + 1;
  }
  return overflow ? `${str.slice(0, Math.max(1, cutIdx)).trimEnd()}…` : str;
}

export function handleSvgNodeKey(e: KeyboardEvent, onActivate: () => void): void {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    onActivate();
  }
}
