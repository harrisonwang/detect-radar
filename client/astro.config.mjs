// @ts-check
import { defineConfig } from 'astro/config';
import { access, copyFile, readFile, writeFile } from 'node:fs/promises';

import svelte from '@astrojs/svelte';
import sitemap from '@astrojs/sitemap';

import tailwindcss from '@tailwindcss/vite';

/** @type {Record<string, { priority: number; changefreq: 'weekly' | 'yearly'; lastmod: string }>} */
const SITEMAP_META = {
  '/': { priority: 1.0, changefreq: 'weekly', lastmod: '2026-11-28' },
  '/dns-leak-test/': { priority: 0.9, changefreq: 'weekly', lastmod: '2026-11-28' },
  '/webrtc-leak-test/': { priority: 0.9, changefreq: 'weekly', lastmod: '2026-11-26' },
  '/ipv6-leak-test/': { priority: 0.9, changefreq: 'weekly', lastmod: '2026-11-27' },
  '/macos/': { priority: 0.7, changefreq: 'weekly', lastmod: '2026-11-27' },
  '/about/': { priority: 0.8, changefreq: 'weekly', lastmod: '2026-11-28' },
  '/contact/': { priority: 0.3, changefreq: 'yearly', lastmod: '2026-11-26' },
  '/privacy/': { priority: 0.3, changefreq: 'yearly', lastmod: '2026-11-28' },
  '/terms/': { priority: 0.3, changefreq: 'yearly', lastmod: '2026-11-26' },
};

export default defineConfig({
  site: process.env.PUBLIC_SITE_URL ?? 'https://detectradar.com',
  trailingSlash: 'always',
  i18n: {
    defaultLocale: 'zh',
    locales: ['zh', 'en'],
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
        },
      },
      serialize(item) {
        const parsed = new URL(item.url);
        const basePath = parsed.pathname.replace(/^\/en(?=\/|$)/, '') || '/';
        const meta = SITEMAP_META[parsed.pathname] ?? SITEMAP_META[basePath];
        const enPath = basePath === '/' ? '/en/' : `/en${basePath}`;
        const defaultUrl = new URL(enPath, parsed.origin).href;
        const links = item.links ? [...item.links] : [];
        if (!links.some((l) => l.lang === 'x-default')) {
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
            try {
              const fileUrl = new URL(fileName, dir);
              let xml = await readFile(fileUrl, 'utf8');
              xml = xml
                .replace(/^<\?xml version="1\.0" encoding="UTF-8"\?>/, '<?xml version="1.0" encoding="UTF-8"?>\n<?xml-stylesheet type="text/css" href="/sitemap.css"?>')
                .replace(/\s+xmlns:news="[^"]*"/g, '')
                .replace(/\s+xmlns:image="[^"]*"/g, '')
                .replace(/\s+xmlns:video="[^"]*"/g, '')
                .replace(/T00:00:00\.000Z<\/lastmod>/g, '</lastmod>')
                .replace(/>\s*</g, '>\n<');
              await writeFile(fileUrl, `${xml.trim()}\n`, 'utf8');
            } catch {
            }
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
        },
      },
    },
  ],

  vite: {
    plugins: [tailwindcss()]
  }
});
