import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const docs = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/docs' }),
  schema: z.object({
    title: z.string(),
    h1: z.string(),
    description: z.string(),
    canonical: z.string(),
    locale: z.enum(['zh-CN', 'en', 'de', 'ja']),
    ogImage: z.string().optional(),
    pageType: z.enum(['article', 'static']).default('static'),
    datePublished: z.string().optional(),
    dateModified: z.string(),
    hasFaqs: z.boolean().optional(),
  }),
});

const guides = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/guides' }),
  schema: z.object({
    guideSlug: z.string(),
    title: z.string(),
    h1: z.string(),
    description: z.string(),
    tldr: z.string(),
    summary: z.string(),
    category: z.enum(['routing', 'consistency', 'ip', 'leak', 'scoring']),
    categoryLabel: z.string(),
    canonical: z.string(),
    locale: z.enum(['zh-CN', 'en', 'de', 'ja']),
    order: z.number(),
    ogImage: z.string().optional(),
    datePublished: z.string(),
    dateModified: z.string(),
    toolHref: z.string(),
    toolLabel: z.string(),
    relatedSlugs: z.array(z.string()).default([]),
    faqs: z
      .array(
        z.object({
          question: z.string(),
          answer: z.string(),
        }),
      )
      .optional(),
  }),
});

export const collections = { docs, guides };
