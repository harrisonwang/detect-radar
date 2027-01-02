// @ts-check
import { defineConfig } from 'astro/config';
import { existsSync } from 'node:fs';
import { access, copyFile, cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const IS_ISOLATED_VERIFY = process.env.ASTRO_ISOLATED_CACHE === '1' || process.argv.includes('build') || process.argv.includes('check');

import svelte from '@astrojs/svelte';
import sitemap from '@astrojs/sitemap';
import rehypeWrapTables from './src/lib/rehypeWrapTables.mjs';

import tailwindcss from '@tailwindcss/vite';

const CORE_LOCALIZED_PATHS = new Set(['/', '/ip/', '/dns-leak-test/', '/webrtc-leak-test/', '/ipv6-leak-test/', '/split-routing-test/', '/about/']);

/** @type {Record<string, { priority: number; changefreq: 'weekly' | 'yearly'; lastmod: string }>} */
const SITEMAP_META = {
  '/': { priority: 1.0, changefreq: 'weekly', lastmod: '2026-12-14' },
  '/en/': { priority: 1.0, changefreq: 'weekly', lastmod: '2026-12-28' },
  '/ip/': { priority: 0.9, changefreq: 'weekly', lastmod: '2027-01-01' },
  '/dns-leak-test/': { priority: 0.9, changefreq: 'weekly', lastmod: '2026-12-30' },
  '/en/dns-leak-test/': { priority: 0.9, changefreq: 'weekly', lastmod: '2026-12-30' },
  '/webrtc-leak-test/': { priority: 0.9, changefreq: 'weekly', lastmod: '2026-12-30' },
  '/en/webrtc-leak-test/': { priority: 0.9, changefreq: 'weekly', lastmod: '2026-12-30' },
  '/ipv6-leak-test/': { priority: 0.9, changefreq: 'weekly', lastmod: '2026-12-06' },
  '/en/ipv6-leak-test/': { priority: 0.9, changefreq: 'weekly', lastmod: '2026-12-30' },
  '/de/dns-leak-test/': { priority: 0.9, changefreq: 'weekly', lastmod: '2026-12-28' },
  '/de/webrtc-leak-test/': { priority: 0.9, changefreq: 'weekly', lastmod: '2026-12-28' },
  '/de/ipv6-leak-test/': { priority: 0.9, changefreq: 'weekly', lastmod: '2026-12-14' },
  '/ja/dns-leak-test/': { priority: 0.9, changefreq: 'weekly', lastmod: '2026-12-28' },
  '/ja/webrtc-leak-test/': { priority: 0.9, changefreq: 'weekly', lastmod: '2026-12-28' },
  '/ja/ipv6-leak-test/': { priority: 0.9, changefreq: 'weekly', lastmod: '2026-12-14' },
  '/split-routing-test/': { priority: 0.9, changefreq: 'weekly', lastmod: '2026-12-29' },
  '/guides/': { priority: 0.8, changefreq: 'weekly', lastmod: '2026-12-31' },
  '/guides/ai-terminal-exit-mismatch/': { priority: 0.8, changefreq: 'weekly', lastmod: '2026-12-29' },
  '/guides/timezone-language-mismatch/': { priority: 0.8, changefreq: 'weekly', lastmod: '2026-12-31' },
  '/en/guides/timezone-language-mismatch/': { priority: 0.8, changefreq: 'weekly', lastmod: '2026-12-31' },
  '/guides/datacenter-vs-residential-ip/': { priority: 0.8, changefreq: 'weekly', lastmod: '2026-12-31' },
  '/guides/fix-webrtc-leak/': { priority: 0.8, changefreq: 'weekly', lastmod: '2026-12-31' },
  '/guides/multiple-exit-ips-split-routing/': { priority: 0.8, changefreq: 'weekly', lastmod: '2026-12-29' },
  '/guides/understanding-score-and-modes/': { priority: 0.8, changefreq: 'weekly', lastmod: '2026-12-31' },
  '/guides/exit-ip-leak-benchmark-2026/': { priority: 0.8, changefreq: 'weekly', lastmod: '2026-12-31' },
  '/guides/fix-ipv6-leak/': { priority: 0.8, changefreq: 'weekly', lastmod: '2026-12-31' },
  '/guides/fix-dns-leak/': { priority: 0.8, changefreq: 'weekly', lastmod: '2026-12-31' },
  '/guides/router-proxy-desktop-clean-mobile-leaks/': { priority: 0.8, changefreq: 'weekly', lastmod: '2026-12-28' },
  '/guides/ip-quality-score-explained/': { priority: 0.8, changefreq: 'weekly', lastmod: '2026-12-31' },
  '/guides/dnsbl-ip-blacklist-check-explained/': { priority: 0.8, changefreq: 'weekly', lastmod: '2026-12-31' },
  '/guides/webrtc-leak-after-switching-proxy/': { priority: 0.8, changefreq: 'weekly', lastmod: '2026-12-28' },
  '/guides/residential-ip-latency-rtt/': { priority: 0.8, changefreq: 'weekly', lastmod: '2026-12-31' },
  '/en/research/tcp-vs-http2-rtt/': { priority: 0.8, changefreq: 'yearly', lastmod: '2026-12-31' },
  '/card/': { priority: 0.7, changefreq: 'weekly', lastmod: '2026-12-31' },
  '/developers/': { priority: 0.7, changefreq: 'weekly', lastmod: '2026-12-31' },
  '/panels/': { priority: 0.7, changefreq: 'weekly', lastmod: '2026-12-31' },
  '/macos/': { priority: 0.7, changefreq: 'weekly', lastmod: '2026-12-31' },
  '/about/': { priority: 0.8, changefreq: 'weekly', lastmod: '2026-12-31' },
  '/en/about/': { priority: 0.8, changefreq: 'weekly', lastmod: '2026-12-31' },
  '/de/about/': { priority: 0.8, changefreq: 'weekly', lastmod: '2026-12-31' },
  '/ja/about/': { priority: 0.8, changefreq: 'weekly', lastmod: '2026-12-31' },
  '/contact/': { priority: 0.3, changefreq: 'yearly', lastmod: '2026-11-26' },
  '/privacy/': { priority: 0.3, changefreq: 'yearly', lastmod: '2026-12-30' },
  '/terms/': { priority: 0.3, changefreq: 'yearly', lastmod: '2026-12-30' },
};

export default defineConfig({
  site: process.env.PUBLIC_SITE_URL ?? 'https://detectradar.com',
  trailingSlash: 'always',
  cacheDir: IS_ISOLATED_VERIFY ? './node_modules/.astro-verify' : './node_modules/.astro',
  markdown: {
    shikiConfig: { themes: { dark: 'github-dark', light: 'github-light' }, defaultColor: false },
    rehypePlugins: [rehypeWrapTables],
  },
  server: {
    allowedHosts: true,
  },
  i18n: {
    defaultLocale: 'zh',
    locales: ['zh', 'en', 'de', 'ja'],
    routing: {
      prefixDefaultLocale: false,
    },
  },

  integrations: [
    svelte(),
    sitemap({
      changefreq: 'weekly',
      priority: 0.7,
      i18n: {
        defaultLocale: 'zh',
        locales: {
          zh: 'zh',
          en: 'en',
          de: 'de',
          ja: 'ja',
        },
      },
      serialize(item) {
        const parsed = new URL(item.url);
        const basePath = parsed.pathname.replace(/^\/(?:en|de|ja)(?=\/|$)/, '') || '/';
        const meta = SITEMAP_META[parsed.pathname] ?? SITEMAP_META[basePath];
        const enPath = basePath === '/' ? '/en/' : `/en${basePath}`;
        const defaultUrl = new URL(enPath, parsed.origin).href;
        let allowedLangs = new Set(['zh', 'en']);
        if (basePath.startsWith('/research/')) allowedLangs = new Set(['en']);
        else if (CORE_LOCALIZED_PATHS.has(basePath)) allowedLangs = new Set(['zh', 'en', 'de', 'ja']);
        const links = (item.links ? [...item.links] : []).filter((l) => allowedLangs.has(l.lang));
        if (links.length > 0 && !links.some((l) => l.lang === 'x-default')) {
          links.push({ lang: 'x-default', url: defaultUrl });
        }
        if (!meta) return { ...item, links };
        return {
          ...item,
          priority: meta.priority,
          changefreq: /** @type {NonNullable<typeof item.changefreq>} */ (/** @type {unknown} */ (meta.changefreq)),
          lastmod: meta.lastmod,
          links,
        };
      },
    }),
    {
      name: 'sitemap-alias',
      hooks: {
        'astro:build:done': async ({ dir }) => {
          /** @param {string} fileName */
          const formatSitemapXml = async (fileName) => {
            const fileUrl = new URL(fileName, dir);
            if (!existsSync(fileUrl)) return;
            let xml = await readFile(fileUrl, 'utf8');
            xml = xml
              .replace(/\s+xmlns:news="[^"]*"/g, '')
              .replace(/\s+xmlns:image="[^"]*"/g, '')
              .replace(/\s+xmlns:video="[^"]*"/g, '')
              .replace(/T00:00:00\.000Z<\/lastmod>/g, '</lastmod>')
              .replace(/>\s*</g, '>\n<');
            await writeFile(fileUrl, `${xml.trim()}\n`, 'utf8');
          };
          await formatSitemapXml('sitemap-index.xml');
          await formatSitemapXml('sitemap-0.xml');
          let hasMultipleShards = false;
          try {
            await access(new URL('sitemap-1.xml', dir));
            hasMultipleShards = true;
          } catch {
            hasMultipleShards = false;
          }
          const source = hasMultipleShards ? 'sitemap-index.xml' : 'sitemap-0.xml';
          await copyFile(new URL(source, dir), new URL('sitemap.xml', dir));

          const distRoot = fileURLToPath(dir);
          const staticDepsCache = new Map();
          const STATIC_IMPORT_RE =
            /(?:^|[;}\n])\s*import(?:\s*(?:\{[^}]*\}|\*\s*as\s+[\w$]+|[\w$]+(?:\s*,\s*(?:\{[^}]*\}|\*\s*as\s+[\w$]+))?)\s*from\s*)?["'](\.[^"']+\.js)["']/g;
          /** @param {string} assetUrl */
          const getStaticDeps = async (assetUrl) => {
            if (staticDepsCache.has(assetUrl)) return staticDepsCache.get(assetUrl);
            const fullPath = path.join(distRoot, assetUrl.replace(/^\/+/, ''));
            /** @type {string[]} */
            let deps = [];
            try {
              const code = await readFile(fullPath, 'utf8');
              const seen = new Set();
              for (const match of code.matchAll(STATIC_IMPORT_RE)) {
                const resolved = new URL(match[1], `https://detectradar.local${assetUrl}`).pathname;
                if (resolved.startsWith('/_astro/') && resolved.endsWith('.js') && !seen.has(resolved)) {
                  seen.add(resolved);
                  deps.push(resolved);
                }
              }
            } catch {
              deps = [];
            }
            staticDepsCache.set(assetUrl, deps);
            return deps;
          };

          /** @type {string[]} */
          const htmlFiles = [];
          /** @param {string} currentDir */
          const collectHtml = async (currentDir) => {
            const entries = await readdir(currentDir, { withFileTypes: true });
            for (const entry of entries) {
              const fullPath = path.join(currentDir, entry.name);
              if (entry.isDirectory()) {
                await collectHtml(fullPath);
              } else if (entry.isFile() && entry.name.endsWith('.html')) {
                htmlFiles.push(fullPath);
              }
            }
          };
          await collectHtml(distRoot);

          for (const htmlFile of htmlFiles) {
            const html = await readFile(htmlFile, 'utf8');
            const queue = [];
            const visited = new Set();
            for (const islandMatch of html.matchAll(/<astro-island\b[^>]*>/g)) {
              const tag = islandMatch[0];
              if (!/\bclient=["']load["']/.test(tag)) continue;
              const comp = tag.match(/\bcomponent-url=["']([^"']+)["']/)?.[1];
              const rend = tag.match(/\brenderer-url=["']([^"']+)["']/)?.[1];
              for (const entryUrl of [comp, rend]) {
                if (entryUrl && entryUrl.startsWith('/_astro/') && entryUrl.endsWith('.js') && !visited.has(entryUrl)) {
                  visited.add(entryUrl);
                  queue.push(entryUrl);
                }
              }
            }
            if (queue.length === 0) continue;

            for (let i = 0; i < queue.length; i++) {
              const deps = await getStaticDeps(queue[i]);
              for (const dep of deps) {
                if (!visited.has(dep)) {
                  visited.add(dep);
                  queue.push(dep);
                }
              }
            }

            const headEnd = html.indexOf('</head>');
            if (headEnd === -1) continue;
            const headHtml = html.slice(0, headEnd);
            const preloads = queue
              .filter((href) => !headHtml.includes(`href="${href}"`) || !new RegExp(`<link[^>]+rel=["']modulepreload["'][^>]+href=["']${href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`).test(headHtml))
              .map((href) => `<link rel="modulepreload" href="${href}">`)
              .join('');
            if (!preloads) continue;

            let insertPos = headEnd;
            const stylesheetMatches = [...headHtml.matchAll(/<link\b[^>]*\brel=["']stylesheet["'][^>]*>/g)];
            if (stylesheetMatches.length > 0) {
              const last = stylesheetMatches[stylesheetMatches.length - 1];
              if (last.index !== undefined) {
                insertPos = last.index + last[0].length;
              }
            }
            const nextHtml = html.slice(0, insertPos) + preloads + html.slice(insertPos);
            await writeFile(htmlFile, nextHtml, 'utf8');
          }

          const repoModulesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'modules');
          const distModulesDir = fileURLToPath(new URL('modules/', dir));
          for (const sub of ['surge', 'stash', 'loon', 'scripts']) {
            const srcSub = path.join(repoModulesDir, sub);
            if (!existsSync(srcSub)) continue;
            await mkdir(distModulesDir, { recursive: true });
            await cp(srcSub, path.join(distModulesDir, sub), { recursive: true });
          }
        },
      },
    },
  ],

  vite: {
    cacheDir: IS_ISOLATED_VERIFY ? 'node_modules/.vite-verify' : 'node_modules/.vite',
    plugins: [
      tailwindcss(),
      {
        name: 'detectradar-dev-api-proxy',
        enforce: 'post',
        configureServer(server) {
          const proxyHandler = (
            /** @type {import('node:http').IncomingMessage} */ req,
            /** @type {import('node:http').ServerResponse} */ res,
            /** @type {() => void} */ next,
          ) => {
            const url = req.url ?? '';
            if (!url.startsWith('/api/') && !url.startsWith('/c/')) {
              return next();
            }
            const headers = {
              ...req.headers,
              host: '127.0.0.1:8080',
              ...(req.headers.host ? { 'x-forwarded-host': req.headers.host } : {}),
            };
            const upstream = http.request(
              {
                hostname: '127.0.0.1',
                port: 8080,
                path: url,
                method: req.method,
                headers,
              },
              (upRes) => {
                res.writeHead(upRes.statusCode ?? 502, upRes.headers);
                upRes.pipe(res);
              },
            );
            upstream.on('error', () => {
              if (!res.headersSent) {
                res.writeHead(502, { 'content-type': 'application/json' });
                res.end(JSON.stringify({ error: 'dev API backend (:8080) unreachable' }));
              }
            });
            req.pipe(upstream);
          };
          // Post-hook runs after Astro's vite-plugin-astro-server post-hook, placing proxy ahead of trailingSlashMiddleware.
          return () => {
            server.middlewares.stack.unshift({ route: '', handle: proxyHandler });
          };
        },
      },
    ],
  },
});
