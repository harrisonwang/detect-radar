import { getMessages, type Locale } from '../../i18n';

export const TOOL_W = 1200;
export const TOOL_H = 840;
export const SCALE = 2;
export const TOOL_PAD = 48;

export const SANS = `Inter, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif`;
export const MONO = `"JetBrains Mono", ui-monospace, Menlo, monospace`;

export const C = {
  bg: '#020617',
  stage: '#030917',
  panel: 'rgba(15, 23, 42, 0.78)',
  line: 'rgba(255, 255, 255, 0.08)',
  grid: 'rgba(34, 197, 94, 0.03)',
  radar: '#4ade80',
  white: '#ffffff',
  slate100: '#f1f5f9',
  slate200: '#e2e8f0',
  slate300: '#cbd5e1',
  slate400: '#94a3b8',
  slate500: '#64748b',
  slate600: '#475569',
  sig: '#4ade80',
  warn: '#fbbf24',
  leak: '#f87171',
  unknown: '#94a3b8',
  sigSoft: 'rgba(74, 222, 128, 0.12)',
  warnSoft: 'rgba(251, 191, 36, 0.12)',
  leakSoft: 'rgba(248, 113, 113, 0.14)',
  unknownSoft: 'rgba(148, 163, 184, 0.12)',
} as const;

export function font(size: number, weight = 400, family = SANS): string {
  return `${weight} ${size}px ${family}`;
}

export function truncate(ctx: CanvasRenderingContext2D, value: string, maxW: number): string {
  if (maxW <= 12) return '…';
  if (ctx.measureText(value).width <= maxW) return value;
  let cut = value;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxW) {
    cut = cut.slice(0, -1);
  }
  return `${cut}…`;
}

export function drawText(
  ctx: CanvasRenderingContext2D,
  s: string,
  x: number,
  y: number,
  opts: {
    font?: string;
    color?: string;
    align?: CanvasTextAlign;
    baseline?: CanvasTextBaseline;
  } = {},
) {
  ctx.font = opts.font ?? font(14);
  ctx.fillStyle = opts.color ?? C.slate300;
  ctx.textAlign = opts.align ?? 'left';
  ctx.textBaseline = opts.baseline ?? 'middle';
  ctx.fillText(s, x, y);
}

export function panel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string = C.panel,
  radius = 14,
) {
  ctx.fillStyle = fill;
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();
  ctx.stroke();
}

export function dot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  soft: string,
  r = 4.5,
) {
  if (soft !== 'transparent') {
    ctx.fillStyle = soft;
    ctx.beginPath();
    ctx.arc(x, y, r + 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

export function chip(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  label: string,
  color: string,
  soft: string,
  borderColor?: string,
  size = 11.5,
): number {
  ctx.font = font(size, 500, MONO);
  const w = ctx.measureText(label).width + 16;
  const h = size + 11;
  ctx.fillStyle = soft;
  ctx.beginPath();
  ctx.roundRect(x, y - h / 2, w, h, 6);
  ctx.fill();
  if (borderColor) {
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + 8, y + 0.5);
  return w;
}

export function drawBorderlessPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  label: string,
  color: string,
  bg: string,
  size = 11.5,
  family = SANS,
): number {
  ctx.font = font(size, 500, family);
  const w = Math.ceil(ctx.measureText(label).width + 16);
  const h = size + 10;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(x, y - h / 2, w, h, 6);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + 8, y + 0.5);
  return w;
}

export function drawDeepSpaceGrid(ctx: CanvasRenderingContext2D, width: number, height: number) {
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = C.grid;
  ctx.lineWidth = 1;
  for (let x = 0; x <= width; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, height);
    ctx.stroke();
  }
  for (let y = 0; y <= height; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(width, y + 0.5);
    ctx.stroke();
  }
}

export function drawCrosshairMark(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string,
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2);
  ctx.stroke();
  const tickIn = r * 0.48;
  const tickOut = r * 1.05;
  for (const [dx, dy] of [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ]) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * tickIn, cy + dy * tickIn);
    ctx.lineTo(cx + dx * tickOut, cy + dy * tickOut);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawRoundedOrthoWire(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  trunkX: number,
  stroke: string,
  dashed = false,
) {
  ctx.save();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (dashed) ctx.setLineDash([5, 4]);

  ctx.beginPath();
  if (Math.abs(y1 - y0) < 2) {
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
  } else {
    const dir = y1 > y0 ? 1 : -1;
    const r = Math.max(0, Math.min(9, Math.abs(y1 - y0) / 2, trunkX - x0, x1 - trunkX));
    ctx.moveTo(x0, y0);
    ctx.lineTo(trunkX - r, y0);
    ctx.quadraticCurveTo(trunkX, y0, trunkX, y0 + dir * r);
    ctx.lineTo(trunkX, y1 - dir * r);
    ctx.quadraticCurveTo(trunkX, y1, trunkX + r, y1);
    ctx.lineTo(x1, y1);
  }
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(x1 - 6, y1 - 4);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x1 - 6, y1 + 4);
  ctx.stroke();
  ctx.restore();
}

export async function toPngBlob(canvas: HTMLCanvasElement, locale: Locale): Promise<Blob> {
  const errMsg = getMessages(locale).common.imageEmptyError;
  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(errMsg))), 'image/png');
  });
}
