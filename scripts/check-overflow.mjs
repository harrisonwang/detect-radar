#!/usr/bin/env node
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST_DIR = path.join(ROOT, 'client', 'dist');

const ROUTES = [
  '/',
  '/ip/',
  '/dns-leak-test/',
  '/webrtc-leak-test/',
  '/ipv6-leak-test/',
  '/split-routing-test/',
  '/guides/',
  '/guides/ai-terminal-exit-mismatch/',
  '/guides/exit-ip-leak-benchmark-2026/',
  '/card/',
  '/developers/',
  '/panels/',
  '/macos/',
  '/about/',
  '/en/',
  '/en/ip/',
  '/en/dns-leak-test/',
  '/en/webrtc-leak-test/',
  '/en/ipv6-leak-test/',
  '/en/split-routing-test/',
  '/en/guides/',
  '/en/guides/exit-ip-leak-benchmark-2026/',
  '/en/card/',
  '/en/developers/',
  '/en/panels/',
  '/en/macos/',
  '/de/',
  '/de/ip/',
  '/de/dns-leak-test/',
  '/de/webrtc-leak-test/',
  '/de/ipv6-leak-test/',
  '/de/split-routing-test/',
  '/de/about/',
  '/ja/',
  '/ja/ip/',
  '/ja/dns-leak-test/',
  '/ja/webrtc-leak-test/',
  '/ja/ipv6-leak-test/',
  '/ja/split-routing-test/',
  '/ja/about/',
];

const VIEWPORTS = [
  { name: 'mobile-375', width: 375, height: 812, mobile: true },
  { name: 'desktop-1440', width: 1440, height: 900, mobile: false },
];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.xml': 'application/xml',
  '.ico': 'image/x-icon',
};

function findChrome() {
  const candidates = [
    process.env.CHROME,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null;
}

async function startStaticServer() {
  const server = http.createServer(async (req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    if (urlPath.startsWith('/api/') || urlPath === '/health') {
      res.writeHead(204);
      res.end();
      return;
    }
    let filePath = path.join(DIST_DIR, urlPath);
    try {
      const st = await stat(filePath);
      if (st.isDirectory()) filePath = path.join(filePath, 'index.html');
      const data = await readFile(filePath);
      const ext = path.extname(filePath);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end('Not found');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

async function startChrome(bin) {
  const userDataDir = path.join(os.tmpdir(), `dr-overflow-${process.pid}-${Date.now()}`);
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    'about:blank',
  ];
  if (process.platform === 'linux') {
    args.push('--no-sandbox', '--disable-dev-shm-usage');
  }
  const proc = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  const wsUrl = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Chrome DevTools startup timeout')), 15000);
    let buf = '';
    proc.stderr.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timeout);
        resolve(m[1]);
      }
    });
    proc.on('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Chrome exited early with code ${code}: ${buf}`));
    });
  });

  const httpBase = wsUrl.replace(/^ws:\/\//, 'http://').replace(/\/devtools\/.*$/, '');
  const targets = await (await fetch(`${httpBase}/json/list`)).json();
  const pageTarget = targets.find((t) => t.type === 'page') ?? targets[0];
  if (!pageTarget?.webSocketDebuggerUrl) {
    proc.kill('SIGKILL');
    throw new Error('No page target found in headless Chrome');
  }
  return { proc, pageWsUrl: pageTarget.webSocketDebuggerUrl };
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method && this.listeners.has(msg.method)) {
        for (const fn of this.listeners.get(msg.method)) fn(msg.params);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  once(method, timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`CDP timeout waiting for ${method}`)), timeoutMs);
      const list = this.listeners.get(method) ?? [];
      const handler = (params) => {
        clearTimeout(timer);
        this.listeners.set(method, (this.listeners.get(method) ?? []).filter((f) => f !== handler));
        resolve(params);
      };
      list.push(handler);
      this.listeners.set(method, list);
    });
  }
}

const chromeBin = findChrome();
if (!chromeBin) {
  if (process.env.REQUIRE_CHROME === '1') {
    console.error('Overflow check FAILED: Chrome/Chromium not found.');
    process.exit(1);
  }
  console.log('Overflow check SKIPPED: Chrome/Chromium not found (set CHROME or REQUIRE_CHROME=1).');
  process.exit(0);
}

const { server, baseUrl } = await startStaticServer();
const { proc, pageWsUrl } = await startChrome(chromeBin);
const ws = new WebSocket(pageWsUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true });
  ws.addEventListener('error', reject, { once: true });
});

const cdp = new CDP(ws);
const failures = [];

try {
  await cdp.send('Page.enable');
  await cdp.send('Network.enable');
  await cdp.send('Network.setBlockedURLs', {
    urls: ['*://detectradar.com/*', '*://*.detectradar.com/*', '*://cloud.umami.is/*'],
  });

  for (const vp of VIEWPORTS) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: vp.width,
      height: vp.height,
      deviceScaleFactor: 1,
      mobile: vp.mobile,
    });

    for (const route of ROUTES) {
      const loaded = cdp.once('Page.loadEventFired', 15000);
      await cdp.send('Page.navigate', { url: `${baseUrl}${route}` });
      await loaded;
      await new Promise((r) => setTimeout(r, 120));

      const evalRes = await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          const sw = document.documentElement.scrollWidth;
          const iw = window.innerWidth;
          const offenders = [];
          if (sw > iw) {
            for (const el of document.querySelectorAll('*')) {
              const r = el.getBoundingClientRect();
              if (r.right > iw + 1 && r.width > 0 && r.height > 0) {
                offenders.push(el.tagName.toLowerCase() + (el.className ? '.' + String(el.className).trim().split(/\\s+/).slice(0,2).join('.') : '') + ' right=' + Math.round(r.right));
                if (offenders.length >= 5) break;
              }
            }
          }
          return { sw, iw, offenders };
        })()`,
        returnByValue: true,
      });

      const { sw, iw, offenders } = evalRes.result.value;
      if (sw > iw) {
        failures.push(`${vp.name} ${route}: scrollWidth=${sw} > innerWidth=${iw} (${offenders.join(', ')})`);
      }
    }
  }
} finally {
  ws.close();
  proc.kill('SIGTERM');
  server.close();
}

if (failures.length > 0) {
  console.error(`Overflow check FAILED (${failures.length} page(s)):`);
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}

console.log(`Overflow check PASSED (${ROUTES.length} routes × ${VIEWPORTS.length} viewports, zero horizontal overflow).`);
