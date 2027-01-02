interface ConnectionProbeRequest {
  baseURL: string;
  scanId: string;
  probeId: string;
  label?: string;
  bufferbloat: boolean;
}

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<ConnectionProbeRequest>) => void) | null;
  postMessage: (message: { ok: boolean }) => void;
};

workerScope.onmessage = async (event) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const { baseURL, scanId, probeId, label, bufferbloat } = event.data;
    const rtts: number[] = [];
    for (let sequence = 0; sequence < 3; sequence += 1) {
      const url = new URL('/probe', baseURL);
      url.searchParams.set('probe_id', probeId);
      if (scanId) url.searchParams.set('scan_id', scanId);
      if (label) url.searchParams.set('label', label);
      url.searchParams.set('seq', String(sequence));
      const startedAt = performance.now();
      const response = await fetch(url, {
        cache: 'no-store',
        credentials: 'omit',
        mode: 'cors',
        redirect: 'error',
        signal: controller.signal,
      });
      await response.text();
      if (!response.ok) throw new Error('probe rejected');
      rtts.push(performance.now() - startedAt);
    }
    const response = await fetch(new URL('/report', baseURL), {
      method: 'POST',
      body: JSON.stringify({ probe_id: probeId, scan_id: scanId, rtts_ms: rtts }),
      cache: 'no-store',
      credentials: 'omit',
      headers: { 'Content-Type': 'text/plain' },
      mode: 'cors',
      redirect: 'error',
      signal: controller.signal,
    });
    await response.text();
    if (!response.ok) throw new Error('report rejected');
    if (bufferbloat) {
      await new Promise((resolve) => setTimeout(resolve, 2600));
      const query = new URLSearchParams({ probe_id: probeId, scan_id: scanId });
      if (label) query.set('label', label);
      const downloadStartedAt = performance.now();
      const download = await fetch(`${new URL('/bufferbloat/download', baseURL)}?${query}`, {
        cache: 'no-store',
        credentials: 'omit',
        mode: 'cors',
        redirect: 'error',
        signal: controller.signal,
      });
      const payload = await download.arrayBuffer();
      const downloadMS = performance.now() - downloadStartedAt;
      if (!download.ok || payload.byteLength === 0) throw new Error('download rejected');
      const uploadStartedAt = performance.now();
      const upload = await fetch(`${new URL('/bufferbloat/upload', baseURL)}?${query}`, {
        method: 'POST',
        body: new Uint8Array(32 * 1024),
        cache: 'no-store',
        credentials: 'omit',
        headers: { 'Content-Type': 'text/plain' },
        mode: 'cors',
        redirect: 'error',
        signal: controller.signal,
      });
      await upload.text();
      const uploadMS = performance.now() - uploadStartedAt;
      if (!upload.ok) throw new Error('upload rejected');
      const report = await fetch(new URL('/report', baseURL), {
        method: 'POST',
        body: JSON.stringify({
          probe_id: probeId,
          scan_id: scanId,
          rtts_ms: [downloadMS, uploadMS],
          download_ms: downloadMS,
          upload_ms: uploadMS,
        }),
        cache: 'no-store',
        credentials: 'omit',
        headers: { 'Content-Type': 'text/plain' },
        mode: 'cors',
        redirect: 'error',
        signal: controller.signal,
      });
      await report.text();
      if (!report.ok) throw new Error('bufferbloat report rejected');
    }
    workerScope.postMessage({ ok: true });
  } catch {
    workerScope.postMessage({ ok: false });
  } finally {
    clearTimeout(timeout);
  }
};
