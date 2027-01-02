const ENV = (import.meta as unknown as { env?: Record<string, string | boolean> }).env ?? {};
const PROBE_URL = typeof ENV.PUBLIC_CONNPROBE_URL === 'string' ? ENV.PUBLIC_CONNPROBE_URL.trim() : '';
const DEFAULT_SAMPLE_RATE = 0.01;
const BUFFERBLOAT = ENV.PUBLIC_CONNPROBE_BUFFERBLOAT === 'true' || ENV.PUBLIC_CONNPROBE_BUFFERBLOAT === '1';
const LABELS = new Set(['direct', 'vpn', 'socks5', 'http_connect', 'vps_local']);

function sampleRate(): number {
  const raw = ENV.PUBLIC_CONNPROBE_SAMPLE_RATE;
  if (typeof raw !== 'string' || raw.trim() === '') return DEFAULT_SAMPLE_RATE;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 1) return DEFAULT_SAMPLE_RATE;
  return value;
}

function probeID(): string {
  if (crypto.randomUUID) return crypto.randomUUID();
  return `probe_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

export function startConnectionProbe(scanId: string): void {
  if (!PROBE_URL || !scanId || typeof Worker === 'undefined') return;
  if (Math.random() >= sampleRate()) return;
  let base: URL;
  try {
    base = new URL(PROBE_URL);
    if (base.protocol !== 'https:' && base.protocol !== 'http:') return;
  } catch {
    return;
  }
  const requestedLabel = new URLSearchParams(window.location.search).get('shadow_label') ?? '';
  const label = LABELS.has(requestedLabel) ? requestedLabel : '';
  let worker: Worker;
  try {
    worker = new Worker(new URL('./connProbeWorker.ts', import.meta.url), { type: 'module' });
  } catch {
    return;
  }
  const stop = () => worker.terminate();
  const timer = window.setTimeout(stop, BUFFERBLOAT ? 15000 : 8000);
  worker.onmessage = () => {
    window.clearTimeout(timer);
    stop();
  };
  worker.onerror = () => {
    window.clearTimeout(timer);
    stop();
  };
  worker.postMessage({ baseURL: base.origin, scanId, probeId: probeID(), label, bufferbloat: BUFFERBLOAT });
}
