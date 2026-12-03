import { defineCollection } from 'astro:content';
import { glob, file } from 'astro/loaders';
import { z } from 'astro/zod';

/** Bilingual text. `en` may be missing; the site then falls back to `zh` and marks it. */
const L = z.object({ zh: z.string().min(1), en: z.string().min(1).optional() });

/** Clay palette names. Members may only pick from these (contrast pre-checked). */
export const CLAY = ['blue', 'up', 'down', 'sun', 'pink', 'grey', 'violet'] as const;

const members = defineCollection({
  loader: glob({ pattern: '*.json', base: './src/data/members' }),
  schema: ({ image }) => z.object({
    name: L,
    /** Online handle shown after the English name ("Ju-Shen Huang / OG_Matcha"). */
    handle: z.string().max(30).optional(),
    cohort: z.number().int().min(1).max(4),
    order: z.number().int(),
    degree: z.enum(['master', 'bachelor']).optional(),
    status: z.enum(['enrolled', 'graduated']),
    /** Shown as-is under the name; keep it short. */
    headline: L.optional(),
    /** Shorter line for name tags and member cards; the profile page shows the full headline. Falls back to headline. */
    badge: L.optional(),
    /** Up to four headline numbers shown big on the profile page ("16" / "competition awards"). */
    highlights: z.array(z.object({ value: z.string().max(8), label: L })).max(4).default([]),
    /** Graduates: where they went after the lab (employer or school), shown on the card and the profile. */
    now: L.optional(),
    founder: z.boolean().default(false),
    /** 'lab' = maintained by site maintainers (graduates / placeholders); 'self' = member edits it. */
    maintainedBy: z.enum(['self', 'lab']),
    placeholder: z.boolean().default(false),
    /** Blocks the member's own section (src/custom/<id>/) already shows in its own way: the profile then leaves them out
     *  below it, so the page does not say the same thing twice. The data stays here for search and the assistant. */
    customCovers: z.array(z.enum(['projects', 'awards'])).default([]),
    bio: L.optional(),
    education: z
      .array(z.object({ school: L, degree: L, period: z.string(), /** one line under it: grades, how they got in */ note: L.optional() }))
      .default([]),
    experience: z
      .array(z.object({ title: L, org: L, period: z.string() }))
      .default([]),
    projects: z
      .array(z.object({ name: z.string(), year: z.string(), desc: L, url: z.url().optional() }))
      .default([]),
    awards: z.array(L).default([]),
    research: z.array(z.string()).default([]),
    interests: z.array(L).default([]),
    thesis: z.string().optional(),
    links: z
      .object({
        schoolEmail: z.email().optional(),
        github: z.url().optional(),
        linkedin: z.url().optional(),
        website: z.url().optional(),
      })
      .default({}),
    /** Square portrait in src/assets/members/, at least 400px (checked when the member page builds). Converted to AVIF/WebP. */
    photo: image().optional(),
    /** No photo yet: show the stock male or female portrait (src/assets/members/default-*.png) instead. Ask; never guess it from the name. */
    avatar: z.enum(['male', 'female']).optional(),
    figure: z
      .object({
        clay: z.enum(CLAY).default('grey'),
        accessory: z.enum(['none', 'cat', 'phones', 'glasses', 'guitar']).default('none'),
        /** Optional whole-figure design instead of the gumdrop; ask the maintainers to add a new one. */
        model: z.enum(['og-matcha', 'wei-hua', 'yu-bin']).optional(),
      })
      .default({ clay: 'grey', accessory: 'none' }),
  }),
});

const publications = defineCollection({
  loader: file('./src/data/publications.json'),
  schema: z.object({
    kind: z.enum(['journal', 'working']),
    year: z.number().int(),
    status: z.enum(['published', 'forthcoming', 'working']),
    title: z.string(),
    authors: z.array(z.string()).min(1),
    /** Index in `authors` of the corresponding author(s). */
    corresponding: z.array(z.number().int()).default([]),
    venue: z.string().optional(),
    volume: z.string().optional(),
    pages: z.string().optional(),
    doi: z.string().optional(),
    /** Link when the paper has no DOI (publisher page, notebook). */
    url: z.url().optional(),
    /** Public slide deck for the paper. */
    slides: z.url().optional(),
    tags: z.array(z.string()).default([]),
    area: z.enum(['empirical', 'behavioral', 'pricing', 'ai', 'forecast', 'apps']),
    plain: L.optional(),
    /** the published abstract, verbatim (publisher, RePEc, OpenAlex or Airiti); zh only for Chinese-language journals */
    abstract: z.object({ en: z.string().optional(), zh: z.string().optional() }).optional(),
    /** question / method / finding, each taken only from the published abstract (checked line by line against it) */
    points: z.object({ question: L, method: L, finding: L }).optional(),
  }),
});

const theses = defineCollection({
  loader: file('./src/data/theses.json'),
  schema: z.object({
    member: z.string(),
    academicYear: z.number().int(),
    title: L,
    fullTextFrom: z.string().optional(),
    /** plain-language summary written from the catalogue abstract */
    plain: L.optional(),
    keywords: z.object({ zh: z.array(z.string()), en: z.array(z.string()) }).optional(),
    /** the NCU repository record */
    url: z.url().optional(),
    area: z.enum(['empirical', 'behavioral', 'pricing', 'ai', 'forecast', 'apps']),
  }),
});

const grants = defineCollection({
  loader: file('./src/data/grants.json'),
  schema: z.object({
    title: L,
    period: z.string(),
    kind: L,
    pi: z.string(),
    url: z.url().optional(),
  }),
});

export const collections = { members, publications, theses, grants };
