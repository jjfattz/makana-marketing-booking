/** Turns domain records into the plain objects Liquid templates see (snake_case, like Shopify). */
import { durationLabel, formatMoney, time12, type Category, type ImageRef, type Menu, type MenuItem, type Page, type Tour } from '@makana/core';

export interface SiteInfo {
  id: string;
  name: string;
  handle: string;
  /** Primary address, e.g. https://kaioceanhawaii.com */
  url: string;
  locale: string;
  currency: string;
  tourPrefix: string;
  categoryPrefix: string;
  email?: string;
  phone?: string;
}

export interface SiteData {
  site: SiteInfo;
  tours: Tour[];
  categories: Category[];
  pages: Page[];
  menus: Menu[];
}

export type Drop = Record<string, unknown>;

export function imageDrop(img: ImageRef | string | null | undefined): Drop | null {
  if (!img) return null;
  const i = typeof img === 'string' ? { src: img, alt: '' } : img;
  if (!i.src) return null;
  return {
    src: i.src,
    url: i.src,
    alt: i.alt ?? '',
    width: i.width ?? null,
    height: i.height ?? null,
    aspect_ratio: i.width && i.height ? i.width / i.height : null
  };
}

/** Keyed access on arrays: tours['sunset-sail'] and categories['snorkel-tours'] work, and so does for-in. */
function keyed<T extends Drop>(items: T[], key: string): T[] {
  const arr = [...items];
  for (const it of items) {
    const k = it[key];
    if (typeof k === 'string' && !/^\d+$/.test(k) && !(k in arr)) Object.defineProperty(arr, k, { value: it, enumerable: false });
  }
  return arr;
}

export function tourUrl(site: SiteInfo, t: Pick<Tour, 'slug'>) {
  return `/${site.tourPrefix}/${t.slug}`;
}
export function categoryUrl(site: SiteInfo, c: Pick<Category, 'slug'>) {
  return `/${site.categoryPrefix}/${c.slug}`;
}

export function tourDrop(t: Tour, site: SiteInfo, cats: Category[]): Drop {
  const images = t.images.map(imageDrop).filter(Boolean) as Drop[];
  const categories = cats.filter((c) => t.categoryIds.includes(c.id) && c.status === 'published');
  return {
    id: t.id,
    name: t.name,
    title: t.name,
    handle: t.slug,
    slug: t.slug,
    url: tourUrl(site, t),
    subtitle: t.subtitle,
    description: t.description,
    highlights: t.highlights,
    know_before: t.knowBefore,
    faq: t.faq.map((f) => ({ question: f.q, answer: f.a })),
    duration_minutes: t.durationMinutes,
    duration: durationLabel(t.durationMinutes),
    price: t.priceFrom,
    price_from: t.priceFrom,
    price_label: formatMoney(t.priceFrom, site.currency, site.locale.includes('-') ? site.locale : 'en-US'),
    price_unit: t.priceUnit,
    times: t.times,
    times_label: t.times.map(time12),
    capacity: t.capacity,
    images,
    featured_image: images[0] ?? null,
    location: { name: t.location.name, address: t.location.address, notes: t.location.notes },
    categories: categories.map((c) => ({ id: c.id, name: c.name, handle: c.slug, url: categoryUrl(site, c) })),
    rating: t.rating ? { score: t.rating.score, count: t.rating.count } : null,
    template_suffix: t.template.startsWith('tour.') ? t.template.slice(5) : '',
    source: t.source,
    available: t.status === 'active',
    seo_title: t.seo.title || t.name,
    seo_description: t.seo.description || t.subtitle
  };
}

export function sortTours(tours: Tour[], c: Category): Tour[] {
  const inCat = tours.filter((t) => t.categoryIds.includes(c.id));
  switch (c.sort) {
    case 'name':
      return inCat.sort((a, b) => a.name.localeCompare(b.name));
    case 'price-asc':
      return inCat.sort((a, b) => a.priceFrom - b.priceFrom);
    case 'price-desc':
      return inCat.sort((a, b) => b.priceFrom - a.priceFrom);
    case 'newest':
      return inCat.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    default: {
      const pos = (id: string) => {
        const i = c.tourOrder.indexOf(id);
        return i < 0 ? 1e6 : i;
      };
      return inCat.sort((a, b) => pos(a.id) - pos(b.id));
    }
  }
}

export function categoryDrop(c: Category, site: SiteInfo, tourDrops: Map<string, Drop>, tours: Tour[]): Drop {
  const list = sortTours(tours, c)
    .map((t) => tourDrops.get(t.id))
    .filter(Boolean) as Drop[];
  return {
    id: c.id,
    name: c.name,
    title: c.name,
    handle: c.slug,
    slug: c.slug,
    url: categoryUrl(site, c),
    description: c.description,
    image: imageDrop(c.image),
    // The category's gallery (#22), shown as a strip of photos by Harbor's Category section.
    images: (c.gallery ?? []).map(imageDrop).filter(Boolean),
    tours: keyed(list, 'handle'),
    tours_count: list.length,
    template_suffix: c.template.startsWith('category.') ? c.template.slice(9) : '',
    seo_title: c.seo.title || c.name,
    seo_description: c.seo.description || c.description.slice(0, 160)
  };
}

export function pageDrop(p: Page): Drop {
  return {
    id: p.id,
    title: p.title,
    handle: p.path === '/' ? 'home' : p.path.split('/').filter(Boolean).join('-'),
    url: p.path,
    template_suffix: p.template.startsWith('page.') ? p.template.slice(5) : '',
    seo_title: p.seo.title || p.title,
    seo_description: p.seo.description
  };
}

function linkDrop(item: MenuItem, path: string): Drop {
  const links = (item.items ?? []).map((i) => linkDrop(i, path));
  const active = item.url === path;
  return {
    title: item.title,
    url: item.url,
    active,
    child_active: links.some((l) => l.active || l.child_active),
    current: active,
    links,
    levels: links.length ? 1 : 0
  };
}

export function menuDrop(m: Menu, path: string): Drop {
  const links = m.items.map((i) => linkDrop(i, path));
  return { handle: m.handle, title: m.title, links, levels: links.some((l) => (l.links as Drop[]).length) ? 2 : 1 };
}

export interface Globals {
  site: Drop;
  shop: Drop;
  tours: Drop[];
  categories: Drop[];
  pages: Drop[];
  menus: Drop;
  linklists: Drop;
  routes: Drop;
}

/** Everything that's the same for every page of a site. */
export function siteGlobals(data: SiteData): { globals: Omit<Globals, 'menus' | 'linklists'>; tourDrops: Map<string, Drop>; categoryDrops: Map<string, Drop> } {
  const { site } = data;
  const tourDrops = new Map(data.tours.map((t) => [t.id, tourDrop(t, site, data.categories)]));
  const categoryDrops = new Map(data.categories.map((c) => [c.id, categoryDrop(c, site, tourDrops, data.tours)]));
  const siteDrop: Drop = {
    id: site.id,
    name: site.name,
    url: site.url,
    domain: site.url.replace(/^https?:\/\//, ''),
    locale: site.locale,
    currency: site.currency,
    email: site.email ?? '',
    phone: site.phone ?? ''
  };
  return {
    globals: {
      site: siteDrop,
      shop: siteDrop,
      tours: keyed([...tourDrops.values()], 'handle'),
      categories: keyed([...categoryDrops.values()], 'handle'),
      pages: keyed(data.pages.map(pageDrop), 'handle'),
      routes: {
        root_url: '/',
        tours_url: `/${site.tourPrefix}`,
        cart_url: '/cart',
        search_url: '/search'
      }
    },
    tourDrops,
    categoryDrops
  };
}

export function menusFor(menus: Menu[], path: string): Drop {
  const out: Drop = {};
  for (const m of menus) out[m.handle] = menuDrop(m, path);
  return out;
}
