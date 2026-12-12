import { z } from 'zod';
import { ROLES } from './roles.ts';
import { BookingRules, Closure, Pickup, PricingRule, Question, ResaleSettings, Schedule, Ticket, TourPolicies } from './booking.ts';

/* ---------- shared pieces ---------- */

const text = (max = 200) => z.string().trim().max(max);
export const slugString = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and hyphens');
export const handleString = z
  .string()
  .trim()
  .min(2)
  .max(40)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and hyphens');
/** A site path such as "/about" or "/policies/privacy". */
export const sitePath = z
  .string()
  .trim()
  .max(200)
  .regex(/^\/(?:[a-z0-9._~-]+(?:\/[a-z0-9._~-]+)*)?$/, 'Paths start with / and use lowercase letters, numbers and hyphens');
const isoDate = z.string();
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour time, like 17:15');

export const ImageRef = z.object({
  mediaId: z.string().optional(),
  src: z.string().max(2000),
  alt: text(300).default(''),
  /** Caption in galleries. */
  title: text(200).optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional()
});
export type ImageRef = z.infer<typeof ImageRef>;

export const Seo = z.object({
  title: text(120).default(''),
  description: text(320).default(''),
  noindex: z.boolean().default(false)
});
export type Seo = z.infer<typeof Seo>;

/* ---------- accounts, people ---------- */

export const Account = z.object({
  id: z.string(),
  name: text(120).min(1),
  handle: handleString,
  kind: z.enum(['operator', 'reseller', 'both']).default('operator'),
  status: z.enum(['active', 'suspended']).default('active'),
  plan: z.string().default('starter'),
  timezone: z.string().default('Pacific/Honolulu'),
  currency: z.string().length(3).default('USD'),
  locale: z.string().default('en-US'),
  contactEmail: z.string().email().optional(),
  phone: text(40).optional(),
  createdAt: isoDate,
  updatedAt: isoDate
});
export type Account = z.infer<typeof Account>;

export const User = z.object({
  id: z.string(),
  email: z.string().email(),
  name: text(120).default(''),
  /** Makana staff (the HQ workspace). Also set as a custom claim. */
  staff: z.boolean().default(false),
  accountIds: z.array(z.string()).default([]),
  phone: text(40).optional(),
  createdAt: isoDate,
  lastSignInAt: isoDate.optional()
});
export type User = z.infer<typeof User>;

export const Member = z.object({
  uid: z.string(),
  email: z.string().email(),
  name: text(120).default(''),
  role: z.enum(ROLES),
  status: z.enum(['active', 'invited']).default('active'),
  /** Guides and captains can be limited to some tours; empty means all. */
  tourIds: z.array(z.string()).optional(),
  createdAt: isoDate
});
export type Member = z.infer<typeof Member>;

/* ---------- catalog ---------- */

export const Faq = z.object({ q: text(300).min(1), a: text(4000) });

export const Tour = z.object({
  id: z.string(),
  name: text(140).min(1),
  slug: slugString,
  status: z.enum(['draft', 'active', 'archived']).default('draft'),
  source: z.enum(['own', 'resale']).default('own'),
  subtitle: text(240).default(''),
  /** One or two sentences for category pages and search results. */
  summary: text(200).default(''),
  /** Simple HTML: paragraphs, lists, bold, italic and links. Sanitized on save. */
  description: text(20000).default(''),
  highlights: z.array(text(200)).max(20).default([]),
  knowBefore: z.array(text(300)).max(30).default([]),
  included: z.array(text(120)).max(30).default([]),
  excluded: z.array(text(120)).max(30).default([]),
  bring: text(1000).default(''),
  /** Language codes the tour page is published in. */
  languages: z.array(z.string().max(10)).max(20).default(['en']),
  faq: z.array(Faq).max(40).default([]),
  durationMinutes: z.number().int().min(5).max(60 * 24 * 14).default(120),
  /** Lowest adult price, in cents. Real pricing arrives with availability. */
  priceFrom: z.number().int().min(0).default(0),
  priceUnit: z.enum(['person', 'group']).default('person'),
  times: z.array(hhmm).max(24).default([]),
  capacity: z.number().int().min(1).max(10000).default(20),
  categoryIds: z.array(z.string()).max(50).default([]),
  images: z.array(ImageRef).max(40).default([]),
  location: z
    .object({ name: text(200).default(''), address: text(300).default(''), notes: text(2000).default(''), pin: text(60).default('') })
    .default({ name: '', address: '', notes: '', pin: '' }),
  rating: z.object({ score: z.number().min(0).max(5), count: z.number().int().min(0) }).optional(),
  /** Template variant, e.g. "tour.private-charter". Empty uses "tour". */
  template: z.string().max(80).default(''),
  seo: Seo.default({ title: '', description: '', noindex: false }),
  /* ---- booking: what it sells, when it runs and what guests are asked ---- */
  tickets: z.array(Ticket).max(20).default([]),
  /** Guests per unit for private (per-group) tours. */
  groupSize: z.number().int().min(1).max(500).default(6),
  /** Private tours: most guests one booking can bring, counting extra guests. */
  groupMax: z.number().int().min(1).max(500).default(12),
  /** Private tours: price for each guest over groupSize, in cents. */
  extraGuest: z.number().int().min(0).default(0),
  /** Add Product, Event and FAQ markup to the tour page. */
  structured: z.boolean().default(true),
  /** Boat, vehicle or guide team this tour uses. */
  resource: text(120).default(''),
  schedules: z.array(Schedule).max(20).default([]),
  closures: z.array(Closure).max(60).default([]),
  rules: z.array(PricingRule).max(20).default([]),
  /** Add-ons from the account's library offered on this tour. */
  addons: z.array(z.object({ id: z.string(), on: z.boolean().default(true) })).max(40).default([]),
  questions: z.array(Question).max(40).default([]),
  policies: TourPolicies.prefault({}),
  offerPickup: z.boolean().default(false),
  pickups: z.array(Pickup).max(40).default([]),
  /** Special instructions printed on tickets. */
  special: text(2000).default(''),
  /** Values for the account's custom fields. */
  custom: z.record(z.string(), z.string().max(400)).default({}),
  bookingRules: BookingRules.prefault({}),
  resale: ResaleSettings.prefault({}),
  /** e.g. "Dec 15 – Apr 15" */
  season: text(80).default(''),
  createdAt: isoDate,
  updatedAt: isoDate
});
export type Tour = z.infer<typeof Tour>;

export const Category = z.object({
  id: z.string(),
  name: text(120).min(1),
  slug: slugString,
  status: z.enum(['published', 'hidden']).default('published'),
  description: text(4000).default(''),
  image: ImageRef.nullable().optional(),
  /** A strip of photos on the category page (#22), `category.images` in themes. Optional. */
  gallery: z.array(ImageRef).max(24).default([]),
  /**
   * Where the category comes in the account's order (#22): 0 first. Set by dragging rows on the Categories page
   * (`POST /categories/order`); lists, menus made for new sites and themes' `categories` follow it. Ties sort by name.
   */
  position: z.number().int().min(0).default(0),
  sort: z.enum(['manual', 'name', 'price-asc', 'price-desc', 'newest']).default('manual'),
  /** Manual order. Tours in the category but missing here sort after these. */
  tourOrder: z.array(z.string()).default([]),
  template: z.string().max(80).default(''),
  seo: Seo.default({ title: '', description: '', noindex: false }),
  createdAt: isoDate,
  updatedAt: isoDate
});
export type Category = z.infer<typeof Category>;

export const Media = z.object({
  id: z.string(),
  filename: text(200),
  contentType: z.string(),
  size: z.number().int(),
  key: z.string(),
  url: z.string(),
  alt: text(300).default(''),
  width: z.number().int().optional(),
  height: z.number().int().optional(),
  createdAt: isoDate
});
export type Media = z.infer<typeof Media>;

/* ---------- websites ---------- */

/** A DNS record a custom domain needs, and whether the last check found it. */
export const DnsRecord = z.object({
  type: z.enum(['A', 'AAAA', 'CNAME', 'TXT']),
  /** Full name, e.g. "_makana.konanightdives.com". */
  name: z.string(),
  value: z.string(),
  /** point: sends visitors to Makana. verify: proves the business owns the domain. certificate: lets Google issue the certificate. */
  purpose: z.enum(['point', 'verify', 'certificate']),
  /** AAAA is recommended, not required: without it, visitors reach the site over IPv4. */
  required: z.boolean().default(true),
  found: z.boolean().default(false),
  /** Other values seen at this name, such as an old host's address, that would send visitors elsewhere. */
  other: z.array(z.string()).default([])
});
export type DnsRecord = z.infer<typeof DnsRecord>;

export const Domain = z.object({
  host: z.string().toLowerCase(),
  primary: z.boolean().default(false),
  /**
   * pending-dns: waiting for the records. issuing-certificate: records found, Google is issuing the certificate.
   * active: live on this domain. error: the certificate failed, or a live domain's records stopped pointing at Makana.
   */
  status: z.enum(['pending-dns', 'issuing-certificate', 'active', 'error']).default('pending-dns'),
  /** True for the free name.makana.marketing address. */
  managed: z.boolean().default(false),
  /** The TXT value that proves ownership (shared by a domain and its www). */
  token: z.string().optional(),
  records: z.array(DnsRecord).optional(),
  addedAt: isoDate.optional(),
  checkedAt: isoDate.nullable().optional(),
  verifiedAt: isoDate.nullable().optional(),
  /** When the certificate was requested from Certificate Manager. */
  certAt: isoDate.nullable().optional(),
  liveAt: isoDate.nullable().optional(),
  certExpiresAt: isoDate.nullable().optional(),
  /** What's wrong, in words for the business, while status is error (or a pending domain has a known problem). */
  problem: z.string().nullable().optional(),
  /** Checks in a row that failed on a live domain; one bad lookup doesn't take a site down. */
  misses: z.number().int().optional(),
  /** Set when the business was alerted about the current problem, so it's raised once. */
  alertedAt: isoDate.nullable().optional()
});
export type Domain = z.infer<typeof Domain>;

/** A Google Analytics 4 measurement ID, such as G-8K2XQ7R1PD. */
export const GA4_ID = /^G-[A-Z0-9]{6,12}$/;
/** A Meta (Facebook) pixel ID: only digits, 15 or 16 of them today; 10 to 20 are accepted. */
export const META_PIXEL_ID = /^\d{10,20}$/;

/**
 * A site's analytics tags (#17). Empty means not connected. Published pages load the tags (`buildSite` in
 * packages/themes/src/build.ts) and the Makana checkout sends a purchase event to them (services/api/src/embed/v1.js).
 * The IDs end up inside a script, so only these exact formats are stored.
 */
export const SiteAnalytics = z.object({
  ga4: z
    .string()
    .trim()
    .toUpperCase()
    .refine((s) => s === '' || GA4_ID.test(s), 'A Google Analytics 4 measurement ID looks like G-8K2XQ7R1PD (Admin → Data streams in Google Analytics)')
    .default(''),
  metaPixel: z
    .string()
    .trim()
    .refine((s) => s === '' || META_PIXEL_ID.test(s), 'A Meta pixel ID is a number of 15 or 16 digits (Events Manager → Data sources)')
    .default('')
});
export type SiteAnalytics = z.infer<typeof SiteAnalytics>;

export const Site = z.object({
  id: z.string(),
  name: text(120).min(1),
  handle: handleString,
  status: z.enum(['draft', 'live']).default('draft'),
  domains: z.array(Domain).default([]),
  /** Force HTTPS redirects http:// requests; HSTS tells browsers to always use HTTPS (only with Force HTTPS). */
  security: z.object({ forceHttps: z.boolean().default(true), hsts: z.boolean().default(true) }).default({ forceHttps: true, hsts: true }),
  /** Google Analytics 4 and Meta pixel IDs; they reach the live site when it's next published. */
  analytics: SiteAnalytics.default({ ga4: '', metaPixel: '' }),
  mainThemeId: z.string().default(''),
  liveVersion: z.number().int().nullable().default(null),
  publishedAt: isoDate.nullable().default(null),
  /**
   * Publish catalog changes automatically (#20): tour and category edits republish the site from the job runner once
   * they've been quiet for 2 minutes, but only when nothing else is waiting to be published and the site isn't rolled
   * back (`autoPublish` in services/api/src/sites.ts). On for new sites; missing (off) on sites made before #20.
   */
  autoPublish: z.boolean().default(false),
  /** Which tours this site sells: every active tour, or a chosen list. */
  tours: z.union([z.literal('all'), z.array(z.string())]).default('all'),
  tourPrefix: slugString.default('tours'),
  categoryPrefix: slugString.default('activities'),
  locale: z.string().default('en'),
  /**
   * Edits that go into the built pages but leave no timestamp of their own (site settings, menus, deleted pages and
   * redirects), as key → when, so "Publish N changes" can count them (`pendingChanges` in services/api/src/sites.ts).
   * Keys: `settings`, `menu:<handle>`, `page-deleted:<id>`, `redirect-deleted:<id>`. Entries older than the live
   * version are dropped on the next edit.
   */
  edits: z.record(z.string(), isoDate).default({}),
  createdAt: isoDate,
  updatedAt: isoDate
});
export type Site = z.infer<typeof Site>;

export const Page = z.object({
  id: z.string(),
  title: text(140).min(1),
  path: sitePath,
  /** Theme template name: "index", "page", "page.about", "tours", "cart", "404" */
  template: z.string().min(1).max(80).regex(/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/),
  status: z.enum(['draft', 'published']).default('draft'),
  /** System pages (home, all tours, cart, 404) can't be deleted or moved. */
  system: z.boolean().default(false),
  seo: Seo.default({ title: '', description: '', noindex: false }),
  createdAt: isoDate,
  updatedAt: isoDate
});
export type Page = z.infer<typeof Page>;

export type MenuItem = { title: string; url: string; items?: MenuItem[] };
export const MenuItem: z.ZodType<MenuItem> = z.lazy(() =>
  z.object({ title: text(80).min(1), url: z.string().max(500), items: z.array(MenuItem).max(30).optional() })
);
export const Menu = z.object({
  handle: handleString,
  title: text(80).min(1),
  items: z.array(MenuItem).max(30).default([])
});
export type Menu = z.infer<typeof Menu>;

export const Redirect = z.object({
  id: z.string(),
  from: sitePath,
  to: z.string().min(1).max(500),
  createdAt: isoDate
});
export type Redirect = z.infer<typeof Redirect>;

export const ThemeFileState = z.object({
  /** custom: a changed copy of a base file. added: a file the base doesn't have. deleted: hides a base file. */
  state: z.enum(['custom', 'added', 'deleted']),
  size: z.number().int(),
  sha: z.string(),
  updatedAt: isoDate,
  updatedBy: z.string().default('')
});
export type ThemeFileState = z.infer<typeof ThemeFileState>;

export const Theme = z.object({
  id: z.string(),
  name: text(80).min(1),
  role: z.enum(['main', 'unpublished']).default('unpublished'),
  base: z.object({
    kind: z.enum(['library', 'upload', 'blank', 'copy']),
    /** Library theme name and version, e.g. Harbor 2.4.0 */
    name: z.string(),
    version: z.string(),
    /** Blob prefix holding the read-only base files. */
    key: z.string()
  }),
  files: z.record(z.string(), ThemeFileState).default({}),
  /** Bumped on every save so editors can detect conflicts. */
  rev: z.number().int().default(0),
  createdAt: isoDate,
  updatedAt: isoDate,
  updatedBy: z.string().default('')
});
export type Theme = z.infer<typeof Theme>;

export const Deploy = z.object({
  id: z.string(),
  version: z.number().int(),
  themeId: z.string(),
  themeName: z.string(),
  status: z.enum(['building', 'live', 'failed', 'superseded']),
  files: z.number().int().default(0),
  bytes: z.number().int().default(0),
  /** Pages in the build (home, tours, categories, the site's own pages); missing on deploys made before #16. */
  pages: z.number().int().optional(),
  error: z.string().optional(),
  /** The teammate's email, or `auto` for an automatic publish of catalog changes (#20). */
  by: z.string(),
  /** The teammate's name when the deploy was made (#20). */
  byName: z.string().optional(),
  /** What set off an automatic publish (#20): a tour or category edit. */
  auto: z.enum(['tour', 'category']).optional(),
  /**
   * What this deploy changed on the live site (#20), as labels from `pendingList` in services/api/src/sites.ts (the
   * first 20; `changeCount` has them all). null for the site's first publish. Missing on deploys made before #20.
   */
  changes: z.array(z.string()).nullable().optional(),
  changeCount: z.number().int().optional(),
  /** Where a build is while it runs, or where it stopped when it failed, for the publish dialog's steps (#20). */
  step: z.enum(['render', 'upload', 'switch']).optional(),
  /** How long the build took, from the start to live (#20). */
  durationMs: z.number().int().optional(),
  /** The last time someone rolled back or forward to this version (#20). */
  restored: z.object({ by: z.string(), at: isoDate }).optional(),
  /** Its files were deleted (only the newest 10 versions are kept), so it can't be rolled back to (#20). */
  pruned: z.boolean().optional(),
  createdAt: isoDate
});
export type Deploy = z.infer<typeof Deploy>;

/* ---------- request bodies ---------- */

/**
 * Every field optional and no defaults, so a PATCH changes only the fields it sends.
 * (Zod's own partial() keeps defaults, which would quietly reset unsent fields.)
 */
export function patchOf<S extends z.ZodRawShape>(schema: z.ZodObject<S>) {
  const shape: Record<string, z.ZodType> = {};
  for (const [k, v] of Object.entries(schema.shape)) {
    let t = v as z.ZodType;
    while (t instanceof z.ZodDefault || t instanceof z.ZodPrefault || t instanceof z.ZodOptional) t = t.unwrap() as z.ZodType;
    shape[k] = t.optional();
  }
  return z.object(shape) as unknown as ReturnType<z.ZodObject<S>['partial']>;
}

export const TourInput = Tour.omit({ id: true, createdAt: true, updatedAt: true });
export const TourPatch = patchOf(TourInput);
export const CategoryInput = Category.omit({ id: true, createdAt: true, updatedAt: true });
export const CategoryPatch = patchOf(CategoryInput);
/** The whole new order of categories, first to last (#22). */
export const CategoryOrder = z.object({ ids: z.array(z.string()).max(500) });

/** Categories in the account's order (#22): by `position`, then by name. Returns a new array. */
export function sortCategories<T extends Pick<Category, 'name'> & { position?: number }>(list: T[]): T[] {
  return [...list].sort((x, y) => (x.position ?? 0) - (y.position ?? 0) || x.name.localeCompare(y.name));
}
export const SiteInput = z.object({ name: text(120).min(1), handle: handleString.optional() });
export const SitePatch = patchOf(Site.pick({ name: true, tours: true, tourPrefix: true, categoryPrefix: true, locale: true, security: true, analytics: true, autoPublish: true }));
export const DomainInput = z.object({ host: z.string().trim().min(1).max(260), www: z.boolean().default(true) });
export const PageInput = z.object({
  title: text(140).min(1),
  path: sitePath.optional(),
  status: z.enum(['draft', 'published']).optional(),
  /** Starter layout for the new page's template. */
  preset: z.enum(['blank', 'landing', 'about', 'contact', 'faq', 'collection']).default('blank'),
  /** Use an existing template instead of creating one. */
  template: z.string().optional(),
  seo: patchOf(Seo).optional()
});
export const PagePatch = patchOf(Page.pick({ title: true, path: true, status: true, template: true }).extend({ seo: patchOf(Seo) }));
export const RedirectInput = Redirect.pick({ from: true, to: true });
export const MemberInput = z.object({ email: z.string().email(), name: text(120).optional(), role: z.enum(ROLES) });
