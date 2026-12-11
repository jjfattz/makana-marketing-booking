/* Website builder: theme library, the full-screen editor (#editor-<site>) with its visual and code modes, pages and menus.
   Themes follow the model theme developers already know from Shopify's Online Store 2.0:
   a theme is a layout, JSON templates that list each page's sections, Liquid sections with a settings schema, snippets,
   blocks, assets, config and locales.
   - Basic: edit sections and styles visually with a live preview. Everything saves as a draft until you publish.
   - In between: "Edit code" on one section makes your own copy of just that file. Theme updates keep applying to the rest.
   - Advanced: edit every file, add new ones, upload a theme as a .zip, sync it from GitHub, or build it locally with the CLI. */
{
  const MK = window.MK; const D = MK.data;
  const { icon, esc, btn, pill } = MK;
  const R = MK.routes;
  const W = D.web = {};
  let uid = 0;
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const slugify = (t) => String(t).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const get = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
  const set = (o, p, v) => { const ks = p.split('.'); const last = ks.pop(); ks.reduce((a, k) => a[k], o)[last] = v; };

  /* ---------- editor state ---------- */
  const E = MK.ed = { site: 'main', theme: 'harbor', page: 'home', sel: null, blk: null, dev: 'desktop', mode: 'visual', lt: 'sections', sample: 'sunset', mob: 'preview', undo: [], redo: [], log: [], status: 'All changes saved', file: 'sections/hero.liquid', tabs: ['sections/hero.liquid', 'templates/index.json'], fold: { locales: true, blocks: true }, libCat: 'All', libQ: '' };

  /* ---------- themes ---------- */
  D.themes = [
    { id: 'harbor', name: 'Harbor', from: 'Makana theme', ver: '2.4', role: 'live', site: 'main', c: ['#0f3b4c', '#ff7a59'], scene: 'sunset', edited: 'Edited 12 min ago by you' },
    { id: 'holiday', name: 'Harbor · Holiday 2026', from: 'Copy of Harbor', ver: '2.4', role: 'draft', site: 'main', c: ['#5b1a24', '#f2b632'], scene: 'fire', edited: 'Edited yesterday by Marcus Bell' },
    { id: 'kai', name: 'Kai Ocean custom', from: 'GitHub · kai-ocean/site-theme · main', ver: 'commit 4e1a9c2', role: 'draft', site: 'main', git: true, c: ['#10302a', '#00a888'], scene: 'reef', edited: 'Synced from GitHub 2 hr ago' },
    { id: 'reef', name: 'Reef', from: 'Makana theme', ver: '1.9', role: 'live', site: 'whales', c: ['#173f5c', '#f2b632'], scene: 'whale', edited: 'Published Nov 2' },
    { id: 'night', name: 'Night Dive', from: 'Makana theme', ver: '1.2', role: 'live', site: 'kona', c: ['#0b1d3a', '#7fd3ff'], scene: 'night', edited: 'Preview only until the domain is connected' }
  ];
  const STORE = [
    ['Harbor', 'Bold photos and a big booking button. Built for boat and water tours.', 'sunset', '#0f3b4c', '#ff7a59', 'Water'],
    ['Reef', 'Light and airy, with a calendar on every tour card.', 'reef', '#0b5876', '#f2b632', 'Water'],
    ['Summit', 'Rugged type for hikes, zip lines and land tours.', 'ridge', '#3b4a36', '#e2553f', 'Land'],
    ['Night Dive', 'Dark and cinematic for night and evening tours.', 'night', '#0b1d3a', '#7fd3ff', 'Water'],
    ['Luau', 'Event pages with dates, menus and seating.', 'fire', '#5b1a24', '#f2b632', 'Events'],
    ['Paddle', 'One-tour landing pages that load instantly.', 'kayak', '#134e4a', '#f59e0b', 'One tour']
  ];
  const theme = () => D.themes.find((t) => t.id === E.theme) || D.themes[0];
  const site = () => D.site(E.site) || D.sites[0];
  W.sts = {};
  const CSS0 = `/* Kai Ocean tweaks. Loaded after theme.css, so these win. */
.hero__title--wave::after {
  content: "";
  display: block;
  width: 64px;
  height: 6px;
  margin-top: 14px;
  background: url("wave.svg") no-repeat;
}
.tour-card__local { color: var(--color-accent); font-weight: 600; }`;
  const stOf = (id) => { const t = D.themes.find((x) => x.id === id) || D.themes[0]; return (W.sts[t.id] ||= { pb: t.c[0], pa: t.c[1], ink: '#16201f', sand: '#f6efe4', hf: 'Schibsted Grotesk', bf: 'Inter', hs: 100, rad: 10, bstyle: 'Filled', bcase: 'Normal', width: '1200', space: 100, css: t.id === 'harbor' ? CSS0 : '' }); };
  const st = () => stOf(E.theme);
  const varsOf = (s) => `--w-pb:${s.pb};--w-pa:${s.pa};--w-ink:${s.ink};--w-sand:${s.sand};--w-hf:'${s.hf}',ui-sans-serif,system-ui,sans-serif;--w-bf:'${s.bf}',ui-sans-serif,system-ui,sans-serif;--w-hs:${s.hs / 100};--w-rad:${s.rad}px;--w-max:${s.width === 'Full' ? '100%' : s.width + 'px'};--w-sp:${s.space / 100}`;
  const vars = () => varsOf(st());
  const sbCls = (s) => `sb${s.bstyle === 'Outline' ? ' btn-outline' : ''}${s.bcase === 'Uppercase' ? ' btn-upper' : ''}`;
  const scoped = (css, sel = '#sb') => (css ? `@scope (${sel}) { ${String(css).replace(/<\/style/gi, '')} }` : '');

  /* ---------- data the preview binds to ---------- */
  const SCN = { sunset: 'Sunset sail', reef: 'Reef snorkel', ridge: 'Diamond Head ridge', whale: 'Whale breach', island: 'Island coast', night: 'Night dive', fire: 'Luau fire show', kayak: 'Mokulua kayak' };
  const catScene = { sailing: 'sunset', snorkel: 'reef', land: 'ridge', seasonal: 'whale', private: 'island', culture: 'fire', paddle: 'kayak' };
  const t12 = (hm) => { const [h, m] = String(hm).split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
  const sample = () => D.tour(E.sample) || D.tours[0];
  const binds = () => { const t = sample(); const x = D.tx(t); return { 'tour.name': t.name, 'tour.subtitle': x.subtitle, 'tour.duration': t.dur, 'tour.price_from | money': `$${t.price}`, 'tour.meeting_point': t.loc, 'tour.special_notes': x.special, 'tour.slug': t.slug, 'category.name': 'Snorkel & dive', 'category.slug': 'snorkel-tours', 'site.name': D.account.name, 'site.phone': '(808) 555-0100' }; };
  const DYN = [['tour.name', 'Tour', 'Name'], ['tour.subtitle', 'Tour', 'Subtitle'], ['tour.duration', 'Tour', 'Duration'], ['tour.price_from | money', 'Tour', 'Price from'], ['tour.meeting_point', 'Tour', 'Meeting point'], ['tour.special_notes', 'Tour', 'Special notes'], ['category.name', 'Category', 'Name'], ['site.name', 'Site', 'Business name'], ['site.phone', 'Site', 'Phone']];
  const bind = (v) => String(v ?? '').replace(/\{\{\s*([^}]+?)\s*\}\}/g, (m, k) => binds()[k] ?? m);
  const isDyn = (v) => /\{\{.*\}\}/.test(String(v || ''));
  const dynLabel = (v) => { const k = (String(v).match(/\{\{\s*([^}]+?)\s*\}\}/) || [])[1]; const d = DYN.find((x) => x[0] === k); return d ? `${d[1]} › ${d[2]}` : k; };
  const REV = [['Best sunset of our whole trip. The crew made our daughter’s birthday.', 'Megan R.', 'Sunset Sail'], ['Saw six turtles in the first ten minutes. Guides were patient with our nervous swimmer.', 'Daniel O.', 'Turtle Canyon Snorkel'], ['A humpback breached right beside the boat. Worth every penny.', 'Aiko S.', 'Whale Watch Cruise'], ['Small group, great music, strong mai tais. Book the front rail.', 'Chris P.', 'Sunset Sail'], ['Captain Ana knew every reef by name.', 'Priya K.', 'Turtle Canyon Snorkel'], ['Smooth check-in and the photos were free.', 'Tom W.', 'Whale Watch Cruise']];
  const clean = (h) => String(h).replace(/<\s*\/?\s*(script|iframe|object|embed|link|meta|style|base|form)[^>]*>/gi, '').replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '').replace(/javascript:/gi, '');

  /* inline text: while a section is selected its text can be typed on directly */
  let live = false;
  const tx = (s, k, tag = 'span', cls = '') => `<${tag}${cls ? ` class="${cls}"` : ''} data-k="${k}"${live && !isDyn(get(s, k)) ? ' contenteditable="plaintext-only" spellcheck="false"' : ''}>${esc(bind(get(s, k)))}</${tag}>`;
  const head = (s, more) => (s.heading || more ? `<div class="sb-head">${s.heading ? tx(s, 'heading', 'h2') : '<span></span>'}${more ? `<span class="sb-link">${esc(more)} →</span>` : ''}</div>` : '');
  const pick = (src, n) => {
    const all = D.tours.filter((t) => t.status === 'Active');
    const cat = { 'Snorkel & dive': 'snorkel', 'Sailing & sunset': 'sailing', 'Land & hiking': 'land' }[src];
    let l = cat ? all.filter((t) => t.cat === cat) : src === 'Best sellers' ? [...all].sort((a, b) => b.b30 - a.b30) : all;
    if (l.length < 2) l = all;
    return l.slice(0, n);
  };
  const tcard = (t, s) => `<div class="sb-card"><div class="sb-img">${MK.scene(t.scene)}${s.badge && t.id === 'sunset' ? '<span class="sb-badge">4 seats left</span>' : ''}</div><div class="sb-cb"><b>${esc(t.name)}</b><span class="sb-meta">${esc(t.dur)} · ★ 4.9</span>${s.price ? `<span class="sb-price">from <b>$${t.price}</b></span>` : ''}</div></div>`;
  const toursR = (s) => `${head(s, s.more)}<div class="sb-grid" style="--cols:${s.cols}">${pick(s.src, s.n).map((t) => tcard(t, s)).join('')}</div>`;
  const toursF = [['heading', 'Heading', 'text'], ['src', 'Tours from', 'select', ['Best sellers', 'All tours', 'Sailing & sunset', 'Snorkel & dive', 'Land & hiking']], ['n', 'Number of tours', 'range', 2, 8], ['cols', 'Columns on desktop', 'seg', ['2', '3', '4']], ['price', 'Show prices', 'check'], ['badge', 'Show “seats left” badges', 'check'], ['more', 'Link label', 'text']];

  /* ---------- section types ---------- */
  const T = {
    announce: { n: 'Announcement bar', ic: 'bell', file: 'announcement-bar.liquid', cat: 'Banners', desc: 'A thin strip above the header',
      d: { text: 'Whale season is here · book by Dec 31 and save 10%', link: '/tours/whale-watch-cruise', pt: 9, pbm: 9, sch: 'brand' },
      f: [['text', 'Text', 'text'], ['link', 'Link', 'link']],
      r: (s) => `<div class="sb-ann">${tx(s, 'text')}</div>` },
    header: { n: 'Header', ic: 'menu', file: 'header.liquid',
      d: { logo: 'Left', cta: 'Book now', sticky: true, pt: 14, pbm: 14 },
      f: [['logo', 'Logo position', 'seg', ['Left', 'Center']], ['menu', 'Menu', 'menu'], ['cta', 'Button label', 'text'], ['sticky', 'Stay at the top when scrolling', 'check']],
      r: (s) => `<div class="sb-nav${s.logo === 'Center' ? ' center' : ''}"><b class="sb-logo"><i></i>Kai Ocean</b><nav class="sb-links">${W.menu.filter((m) => !m.sub).map((m) => `<span>${esc(m.l)}</span>`).join('')}</nav><span class="sb-btn sm">${tx(s, 'cta')}</span><span class="sb-burger">${icon('menu')}</span></div>` },
    hero: { n: 'Hero banner', ic: 'image', file: 'hero.liquid', cat: 'Banners', desc: 'Big photo with a heading and buttons',
      d: { heading: 'Sail, snorkel and see Oʻahu from the water', sub: 'Small-group boat tours from Kewalo Basin Harbor since 2009. Free cancellation up to 24 hours before.', btn: 'Find a tour', link: '/tours', btn2: 'Gift cards', scene: 'sunset', alt: 'Catamaran sailing at sunset off Waikiki', h: 'Large', align: 'Left', ov: 45, pt: 0, pbm: 0 },
      f: [['heading', 'Heading', 'text'], ['sub', 'Text', 'area'], ['btn', 'Button label', 'text'], ['link', 'Button link', 'link'], ['btn2', 'Second button', 'text'], ['scene', 'Image', 'image'], ['h', 'Height', 'seg', ['Small', 'Medium', 'Large', 'Full screen']], ['align', 'Text position', 'seg', ['Left', 'Center']], ['ov', 'Darken the photo', 'range', 0, 80, '%']],
      r: (s) => `<div class="sb-hero h-${String(s.h).split(' ')[0].toLowerCase()} a-${String(s.align).toLowerCase()}"><div class="sb-bg">${MK.scene(s.scene)}<i style="opacity:${s.ov / 100}"></i></div><div class="sb-hc">${tx(s, 'heading', 'h1')}${tx(s, 'sub', 'p')}<div class="sb-btns">${s.btn ? `<span class="sb-btn">${tx(s, 'btn')}</span>` : ''}${s.btn2 ? `<span class="sb-btn ghost">${tx(s, 'btn2')}</span>` : ''}</div></div></div>` },
    tourhero: { n: 'Tour header', ic: 'image', file: 'tour-hero.liquid', cat: 'Tour pages', dyn: true, desc: 'Tour name, rating and photos',
      d: { heading: '{{ tour.name }}', sub: '{{ tour.subtitle }}', rating: true, layout: 'Photo grid', pt: 28, pbm: 8 },
      f: [['heading', 'Heading', 'text'], ['sub', 'Subtitle', 'text'], ['layout', 'Photos', 'seg', ['Single photo', 'Photo grid']], ['rating', 'Show rating and badges', 'check']],
      r: (s) => { const t = sample(); return `<div class="sb-th">${tx(s, 'heading', 'h1')}${tx(s, 'sub', 'p')}${s.rating ? `<div class="sb-meta-row"><span>★ 4.9 · 1,240 reviews</span><span>${esc(t.dur)}</span><span>Free cancellation</span><span>${esc(t.loc)}</span></div>` : ''}<div class="sb-photos${s.layout === 'Photo grid' ? ' grid' : ''}"><div>${MK.scene(t.scene)}</div>${s.layout === 'Photo grid' ? '<div>' + MK.scene('island') + '</div><div>' + MK.scene('reef') + '</div>' : ''}</div></div>`; } },
    booking: { n: 'Tour details and booking', ic: 'calendar', file: 'tour-booking.liquid', cat: 'Tour pages', dyn: true, desc: 'Description beside the live booking calendar',
      d: { layout: 'Calendar right', btn: 'Book now', prices: true, seats: true, sticky: true, pt: 24, pbm: 40 },
      f: [['layout', 'Layout', 'seg', ['Calendar right', 'Calendar below']], ['btn', 'Button label', 'text'], ['prices', 'Show prices on dates', 'check'], ['seats', 'Show seats left', 'check'], ['sticky', 'Keep the calendar in view when scrolling', 'check']],
      r: (s) => {
        const t = sample(); const x = D.tx(t);
        const cal = ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => `<i class="h">${d}</i>`).join('') + Array.from({ length: 14 }, (_, i) => { const d = MK.addDays(MK.today, i); return `<i class="${i === 2 ? 'on' : i === 0 ? 'x' : ''}">${d.getDate()}${s.prices ? `<small>$${t.price + (d.getDay() % 6 === 0 ? 10 : 0)}</small>` : ''}</i>`; }).join('');
        return `<div class="sb-book${s.layout === 'Calendar below' ? ' below' : ''}"><div class="sb-desc"><h3>About this tour</h3><p>${esc(x.subtitle)}. Small groups, local guides, and everything you need is included.</p><h3>Highlights</h3><ul><li>Small groups with local guides</li><li>Free cancellation up to 24 hours before</li><li>Photos from the trip included</li></ul></div>
          <div class="sb-bw"><div class="sb-pr">$${t.price} <small>per adult</small></div><div class="sb-cal">${cal}</div>${s.seats ? `<div class="sb-seats"><span>${t12(t.times[0])}</span><b>4 seats left</b></div>` : ''}<span class="sb-btn wide">${tx(s, 'btn')}</span><small class="sb-fine">Reserve now · free cancellation</small></div></div>`;
      } },
    trust: { n: 'Trust bar', ic: 'shield', file: 'trust-bar.liquid', cat: 'Social proof', desc: 'Ratings and promises in one row',
      d: { items: [{ t: '4.9 out of 5', d: '2,180 Google and TripAdvisor reviews', ic: 'star' }, { t: 'Free cancellation', d: 'Up to 24 hours before', ic: 'shield' }, { t: 'Small groups', d: 'Never more than 49 guests', ic: 'users' }, { t: 'Since 2009', d: 'Family-run in Honolulu', ic: 'clock' }], pt: 24, pbm: 24, sch: 'sand' },
      items: { label: 'Item', f: [['t', 'Title'], ['d', 'Detail']] }, f: [],
      r: (s) => `<div class="sb-trust">${s.items.map((it, i) => `<div>${icon(it.ic || 'check')}<span>${tx(s, `items.${i}.t`, 'b')}${tx(s, `items.${i}.d`, 'small')}</span></div>`).join('')}</div>` },
    tours: { n: 'Featured tours', ic: 'grid', file: 'featured-tours.liquid', cat: 'Tours', desc: 'Tour cards from a category or your best sellers',
      d: { heading: 'Most-booked tours', src: 'Best sellers', n: 3, cols: '3', price: true, badge: true, more: 'All tours' }, f: toursF, r: toursR },
    related: { n: 'Related tours', ic: 'compass', file: 'related-tours.liquid', cat: 'Tour pages', desc: 'More tours under the current one',
      d: { heading: 'You might also like', src: 'All tours', n: 3, cols: '3', price: true, badge: false, more: '' }, f: toursF, r: toursR },
    cats: { n: 'Category tiles', ic: 'layers', file: 'category-tiles.liquid', cat: 'Tours', desc: 'Photo tiles that link to categories',
      d: { heading: 'Find your kind of day', n: 6, cols: '3', style: 'Text on photo' },
      f: [['heading', 'Heading', 'text'], ['n', 'Number of categories', 'range', 2, 6], ['cols', 'Columns on desktop', 'seg', ['2', '3', '4']], ['style', 'Tile style', 'seg', ['Text on photo', 'Text below']]],
      r: (s) => `${head(s)}<div class="sb-grid" style="--cols:${s.cols}">${D.cats.filter((c) => c.vis === 'Published').slice(0, s.n).map((c) => `<div class="sb-tile${s.style === 'Text below' ? ' below' : ''}"><div class="sb-img">${MK.scene(catScene[c.id] || 'island')}</div><b>${esc(c.name)}</b></div>`).join('')}</div>` },
    imgtext: { n: 'Image with text', ic: 'para', file: 'image-with-text.liquid', cat: 'Content', desc: 'A photo beside a heading, text and button',
      d: { eyebrow: 'Family-run since 2009', heading: 'Captains who grew up on these waters', text: 'Every trip is led by a local crew who know where the turtles feed and when the whales come close. We keep groups small so there is room at the rail for everyone.', btn: 'Meet the crew', link: '/about', scene: 'island', alt: 'Crew on the deck of a catamaran', side: 'Left' },
      f: [['eyebrow', 'Small heading', 'text'], ['heading', 'Heading', 'text'], ['text', 'Text', 'area'], ['btn', 'Button label', 'text'], ['link', 'Button link', 'link'], ['scene', 'Image', 'image'], ['side', 'Image side', 'seg', ['Left', 'Right']]],
      r: (s) => `<div class="sb-split${s.side === 'Right' ? ' rev' : ''}"><div class="sb-img r">${MK.scene(s.scene)}</div><div class="sb-st">${s.eyebrow ? tx(s, 'eyebrow', 'small', 'sb-eye') : ''}${tx(s, 'heading', 'h2')}${tx(s, 'text', 'p')}${s.btn ? `<span class="sb-btn">${tx(s, 'btn')}</span>` : ''}</div></div>` },
    reviews: { n: 'Reviews', ic: 'star', file: 'reviews.liquid', cat: 'Social proof', desc: 'Guest reviews from Google and TripAdvisor',
      d: { heading: 'What guests say', src: 'Google and TripAdvisor', n: 3, sch: 'sand' },
      f: [['heading', 'Heading', 'text'], ['src', 'Reviews from', 'select', ['Google and TripAdvisor', 'Google', 'TripAdvisor', 'Makana post-trip surveys']], ['n', 'Reviews shown', 'range', 1, 6]],
      r: (s) => `${head(s)}<p class="sb-sum">★★★★★ <b>4.9</b> from 2,180 reviews on ${esc(s.src)}</p><div class="sb-grid" style="--cols:3">${REV.slice(0, s.n).map(([q, w, t]) => `<div class="sb-rev"><span class="st">★★★★★</span><q>${esc(q)}</q><small><b>${esc(w)}</b> · ${esc(t)}</small></div>`).join('')}</div>` },
    rich: { n: 'Rich text', ic: 'text', file: 'rich-text.liquid', cat: 'Content', desc: 'A heading and paragraphs',
      d: { heading: 'Our story', text: 'Kai Ocean Adventures started with one boat and a cooler of mai tais in 2009. Today our crew of 40 takes 60,000 guests a year sailing, snorkeling and whale watching off Waikiki.', align: 'Center' },
      f: [['heading', 'Heading', 'text'], ['text', 'Text', 'area'], ['align', 'Alignment', 'seg', ['Left', 'Center']]],
      r: (s) => `<div class="sb-rich a-${String(s.align).toLowerCase()}">${s.heading ? tx(s, 'heading', 'h2') : ''}${tx(s, 'text', 'p')}</div>` },
    faq: { n: 'FAQ', ic: 'help', file: 'faq.liquid', cat: 'Content', desc: 'Questions that open to show the answer',
      d: { heading: 'Questions, answered', src: 'Written here', items: [{ q: 'What should I bring?', a: 'Sunscreen, a towel and a light jacket for the ride back. We have snorkel gear in every size.' }, { q: 'What if the weather is bad?', a: 'We only cancel for unsafe ocean conditions, and you get a full refund or a free rebooking.' }, { q: 'Is parking available?', a: 'Yes, in the Kewalo Basin lot. Bring your ticket to check-in for validation.' }, { q: 'Can kids come?', a: 'Children 3 and up are welcome on every boat tour.' }] },
      items: { label: 'Question', f: [['q', 'Question'], ['a', 'Answer', 'area']] },
      f: [['heading', 'Heading', 'text'], ['src', 'Questions from', 'seg', ['Written here', 'The tour’s FAQ']]],
      r: (s) => { const items = s.src === 'The tour’s FAQ' ? D.tx(sample()).faq : s.items; const own = s.src !== 'The tour’s FAQ'; return `${head(s)}<div class="sb-faq">${items.map((it, i) => `<div class="sb-q">${own ? tx(s, `items.${i}.q`, 'b') : `<b>${esc(it.q)}</b>`}${i === 0 ? (own ? tx(s, `items.${i}.a`, 'p') : `<p>${esc(it.a)}</p>`) : ''}<span>${i === 0 ? '−' : '+'}</span></div>`).join('')}</div>`; } },
    gallery: { n: 'Photo gallery', ic: 'image', file: 'gallery.liquid', cat: 'Content', desc: 'A grid, mosaic or carousel of photos',
      d: { heading: 'From the deck', style: 'Mosaic', cols: '4' },
      f: [['heading', 'Heading', 'text'], ['style', 'Style', 'seg', ['Grid', 'Mosaic', 'Carousel']], ['cols', 'Columns', 'seg', ['3', '4', '5']]],
      r: (s) => `${head(s)}<div class="sb-gal ${String(s.style).toLowerCase()}" style="--cols:${s.cols}">${['sunset', 'reef', 'whale', 'island', 'kayak', 'ridge', 'fire'].map((k) => `<div class="sb-img">${MK.scene(k)}</div>`).join('')}</div>` },
    kbb: { n: 'Know before you book', ic: 'listcheck', file: 'know-before-you-book.liquid', cat: 'Tour pages', dyn: true, desc: 'The tour’s list of things to know',
      d: { heading: 'Know before you book', style: 'Two columns' },
      f: [['heading', 'Heading', 'text'], ['style', 'Layout', 'seg', ['One column', 'Two columns']]],
      r: (s) => `${head(s)}<ul class="sb-kbb${s.style === 'Two columns' ? ' two' : ''}">${D.tx(sample()).kbb.map((k) => `<li>${icon('check', 'sm')}<span>${esc(k)}</span></li>`).join('')}</ul>` },
    map: { n: 'Meeting point', ic: 'pin', file: 'meeting-point.liquid', cat: 'Tour pages', dyn: true, desc: 'Map with the tour’s meeting point and notes',
      d: { heading: 'Where we meet', notes: true },
      f: [['heading', 'Heading', 'text'], ['notes', 'Show special notes', 'check']],
      r: (s) => { const t = sample(); const x = D.tx(t); return `<div class="sb-split"><div class="sb-map"><span class="pin">${icon('pin')}</span></div><div class="sb-st">${tx(s, 'heading', 'h2')}<p><b>${esc(t.loc)}</b></p>${s.notes ? `<p>${esc(x.special)}</p>` : ''}<span class="sb-btn ghost" style="margin-top:18px">Get directions</span></div></div>`; } },
    news: { n: 'Newsletter signup', ic: 'mail', file: 'newsletter.liquid', cat: 'Forms', desc: 'Email signup that adds to your customers',
      d: { heading: 'Get whale season dates first', text: 'One email a month with new tours and kamaʻāina deals.', btn: 'Sign up', list: 'Customers · newsletter', sch: 'brand' },
      f: [['heading', 'Heading', 'text'], ['text', 'Text', 'area'], ['btn', 'Button label', 'text'], ['list', 'Add signups to', 'select', ['Customers · newsletter', 'Customers · whale season']]],
      r: (s) => `<div class="sb-news">${tx(s, 'heading', 'h2')}${tx(s, 'text', 'p')}<div class="sb-form"><span class="sb-inp">Email address</span><span class="sb-btn">${tx(s, 'btn')}</span></div></div>` },
    form: { n: 'Inquiry form', ic: 'inbox', file: 'inquiry-form.liquid', cat: 'Forms', desc: 'Questions for groups, charters and events',
      d: { heading: 'Plan a private charter', text: 'Weddings, birthdays and company outings for up to 49 guests. Tell us what you have in mind and we’ll reply within a day.', btn: 'Send inquiry', to: 'events@kaioceanhawaii.com', date: true, size: true },
      f: [['heading', 'Heading', 'text'], ['text', 'Text', 'area'], ['btn', 'Button label', 'text'], ['to', 'Send inquiries to', 'text'], ['date', 'Ask for a date', 'check'], ['size', 'Ask for group size', 'check']],
      r: (s) => `<div class="sb-split"><div class="sb-st">${tx(s, 'heading', 'h2')}${tx(s, 'text', 'p')}</div><div class="sb-formbox">${['Name', 'Email', 'Phone', ...(s.date ? ['Preferred date'] : []), ...(s.size ? ['Group size'] : []), 'Tell us about your event'].map((l, i, a) => `<span class="sb-inp${i === a.length - 1 ? ' tall' : ''}">${l}</span>`).join('')}<span class="sb-btn">${tx(s, 'btn')}</span></div></div>` },
    code: { n: 'Custom Liquid', ic: 'code', file: 'custom-liquid.liquid', cat: 'Apps and code', desc: 'Your own HTML and Liquid, right in the page',
      d: { code: '<div style="display:flex;gap:10px;align-items:center;justify-content:center;flex-wrap:wrap;padding:14px 18px;border:1px dashed #e0a25a;border-radius:12px;background:#fff6ea;color:#5a3b12">\n  <strong>Kamaʻāina?</strong> Show a Hawaii ID at check-in for 15% off any {{ site.name }} tour.\n</div>', pt: 20, pbm: 20 },
      f: [['code', 'Liquid or HTML', 'code']],
      r: (s) => `<div class="sb-custom">${clean(bind(s.code))}</div>` },
    cart: { n: 'Cart', ic: 'cart', file: 'cart.liquid',
      d: { heading: 'Your cart', upsell: true, note: true },
      f: [['heading', 'Heading', 'text'], ['upsell', 'Suggest add-ons', 'check'], ['note', 'Let guests leave a note for the crew', 'check']],
      r: (s) => `${tx(s, 'heading', 'h2')}<div class="sb-cart"><div class="sb-lines">${[['sunset', 'Sunset Sail & Mai Tai Cruise', 'Thu, Dec 17 · 5:15 PM · 2 adults', 258], ['reef', 'Turtle Canyon Snorkel', 'Sat, Dec 19 · 8:00 AM · 2 adults, 1 child', 247]].map(([sc, n, d, p]) => `<div class="sb-line"><div class="sb-img">${MK.scene(sc)}</div><div><b>${n}</b><small>${d}</small></div><b>$${p}</b></div>`).join('')}${s.upsell ? `<div class="sb-up">${icon('plus', 'sm')} Add the GoPro photo package · $39</div>` : ''}${s.note ? '<span class="sb-inp">Note for the crew (optional)</span>' : ''}</div><div class="sb-sumbox"><div><span>Subtotal</span><b>$505.00</b></div><div><span>Taxes and fees</span><b>$41.62</b></div><div class="tot"><span>Total</span><b>$546.62</b></div><span class="sb-btn wide">Checkout</span><small>Secure checkout by Makana</small></div></div>` },
    footer: { n: 'Footer', ic: 'layout', file: 'footer.liquid',
      d: { about: 'Small-group boat tours from Kewalo Basin Harbor, Honolulu. Open daily 7 AM to 8 PM.', news: true, powered: true, sch: 'dark', pt: 44, pbm: 24 },
      f: [['about', 'About text', 'area'], ['menu', 'Footer menu', 'menu'], ['news', 'Show newsletter signup', 'check'], ['powered', 'Show “Booking by Makana”', 'check']],
      r: (s) => {
        const cols = []; W.fmenu.forEach((m) => { if (!m.sub) cols.push({ h: m.l, items: [] }); else if (cols.length) cols[cols.length - 1].items.push(m.l); });
        return `<div class="sb-foot" style="--fc:${cols.length}"><div class="sb-fb"><b class="sb-logo"><i></i>Kai Ocean</b>${tx(s, 'about', 'p')}${s.news ? '<div class="sb-form sm"><span class="sb-inp">Email address</span><span class="sb-btn sm">Join</span></div>' : ''}</div>${cols.map((c) => `<div class="sb-fc"><b>${esc(c.h)}</b>${c.items.map((i) => `<span>${esc(i)}</span>`).join('')}</div>`).join('')}</div><div class="sb-fbar"><span>© 2026 ${esc(D.account.name)}</span>${s.powered ? '<span>Booking by Makana</span>' : ''}</div>`;
      } }
  };
  const S = (t, s = {}, x = {}) => ({ id: 's' + (++uid), t, s: clone({ pt: 48, pbm: 48, vis: 'All devices', sch: 'light', ...T[t].d, ...s }), hide: false, ...x });

  /* ---------- pages, menus and saved sections ---------- */
  W.menu = [{ l: 'Tours', u: '/tours' }, { l: 'Sailing & sunset', u: '/activities/sailing-tours', sub: true }, { l: 'Snorkel & dive', u: '/activities/snorkel-tours', sub: true }, { l: 'Land & hiking', u: '/activities/hiking-and-island-tours', sub: true }, { l: 'Whale season', u: '/activities/whale-watching' }, { l: 'Private charters', u: '/tours/private-catamaran-charter' }, { l: 'About', u: '/about' }, { l: 'Gift cards', u: '/gift-cards' }];
  W.fmenu = [{ l: 'Tours', u: '/tours' }, { l: 'Sailing & sunset', u: '/activities/sailing-tours', sub: true }, { l: 'Snorkel & dive', u: '/activities/snorkel-tours', sub: true }, { l: 'Whale season', u: '/activities/whale-watching', sub: true }, { l: 'Company', u: '/about' }, { l: 'About us', u: '/about', sub: true }, { l: 'FAQ', u: '/faq', sub: true }, { l: 'Gift cards', u: '/gift-cards', sub: true }, { l: 'Policies', u: '/policies' }, { l: 'Cancellation', u: '/policies/cancellation', sub: true }, { l: 'Privacy', u: '/policies/privacy', sub: true }];
  W.header = [S('announce'), S('header')];
  W.footer = [S('footer')];
  W.pages = [
    { id: 'home', title: 'Home', path: '/', tpl: 'index', kind: 'Page', secs: [S('hero'), S('trust'), S('tours'), S('cats'), S('imgtext'), S('reviews'), S('news')] },
    { id: 'tour', title: 'Tour pages', path: '/tours/{{ tour.slug }}', tpl: 'tour', kind: 'Template', n: 8, secs: [S('tourhero'), S('booking'), S('kbb'), S('gallery', { heading: 'Photos from this tour', cols: '4' }), S('faq', { heading: 'Questions about this tour', src: 'The tour’s FAQ' }), S('map'), S('reviews', { heading: 'Reviews of this tour' }), S('related')] },
    { id: 'charter', title: 'Tour pages · Private charter', path: '/tours/private-catamaran-charter', tpl: 'tour.private-charter', kind: 'Template', n: 1, secs: [S('tourhero', { layout: 'Single photo' }), S('imgtext', { eyebrow: 'Your boat, your plan', heading: 'The whole catamaran, just for your group', text: 'Up to 49 guests, a private crew, and a route we plan with you: sunset, snorkel, whales or all three.', btn: '', scene: 'island' }), S('form'), S('gallery', { heading: 'Past charters' }), S('faq', { src: 'The tour’s FAQ' })] },
    { id: 'category', title: 'Category pages', path: '/activities/{{ category.slug }}', tpl: 'category', kind: 'Template', n: 6, secs: [S('rich', { heading: '{{ category.name }}', text: 'Every snorkel and dive trip we run, from turtle reefs to night dives with manta rays.', align: 'Left', pbm: 16 }), S('tours', { heading: '', src: 'Snorkel & dive', n: 4, cols: '4', more: '', pt: 16 }), S('faq', { heading: 'Good to know' })] },
    { id: 'about', title: 'About us', path: '/about', tpl: 'page.about', kind: 'Page', secs: [S('rich'), S('imgtext'), S('imgtext', { eyebrow: 'Ocean first', heading: 'We leave the reef better than we found it', text: 'Reef-safe sunscreen on every boat, mooring buoys instead of anchors, and 1% of every booking to Malama Maunalua.', btn: '', scene: 'kayak', side: 'Right', sch: 'sand' }), S('reviews', { sch: 'light' })] },
    { id: 'faq', title: 'FAQ', path: '/faq', tpl: 'page.faq', kind: 'Page', secs: [S('rich', { heading: 'Frequently asked questions', text: 'Can’t find your answer? Call us at (808) 555-0100, 7 AM to 8 PM every day.', pbm: 8 }), S('faq', { heading: 'Booking and payment', items: [{ q: 'Can I change my date?', a: 'Yes, up to 24 hours before at no cost, from the link in your confirmation email.' }, { q: 'Do you offer kamaʻāina rates?', a: '15% off with a Hawaii ID at check-in.' }, { q: 'Can I pay later?', a: 'Private charters can reserve with a 30% deposit.' }] }), S('faq', { heading: 'On the day' })] },
    { id: 'gift', title: 'Gift cards', path: '/gift-cards', tpl: 'page.gift-cards', kind: 'Page', status: 'Draft', secs: [S('hero', { heading: 'Give a day on the water', sub: 'Gift cards from $25, delivered by email and good for every tour for 5 years.', btn: 'Buy a gift card', btn2: '', scene: 'whale', h: 'Medium', align: 'Center' }), S('rich', { heading: 'How it works', text: 'Choose an amount, add a message and pick a delivery date. They pick the tour and the day.' })] },
    { id: 'cart', title: 'Cart', path: '/cart', tpl: 'cart', kind: 'System', secs: [S('cart', { pt: 32 }), S('related', { heading: 'Add another adventure' })] },
    { id: '404', title: 'Page not found', path: '/404', tpl: '404', kind: 'System', secs: [S('rich', { heading: 'We couldn’t find that page', text: 'It may have moved. These tours are still sailing:', pbm: 8 }), S('tours', { heading: '', more: '', pt: 8 })] }
  ];
  W.lib = [
    { n: 'Whale season banner', t: 'hero', s: { heading: 'The humpbacks are back', sub: 'December to April, twice a day from Kewalo Basin. See a whale or your next trip is free.', btn: 'Book whale watch', btn2: '', scene: 'whale', h: 'Medium', ov: 30 }, used: 2, by: 'Leilani Kahale' },
    { n: 'Kamaʻāina offer strip', t: 'code', s: {}, used: 3, by: 'Marcus Bell' },
    { n: 'Captain bios', t: 'imgtext', s: { eyebrow: 'Meet the crew', heading: 'Captain Ana and Captain Keoni', text: 'Thirty years on these waters between them, and they still get excited about every turtle.', btn: '', scene: 'kayak', side: 'Right' }, used: 1, by: 'Leilani Kahale' }
  ];
  const PRE = {
    blank: ['Blank', 'doc', 'One text section to start from', (t) => [S('rich', { heading: t, text: 'Start writing here, or add sections from the panel on the left.', align: 'Left' })]],
    landing: ['Landing page', 'rocket', 'Hero, tours, reviews and a signup', (t) => [S('hero', { heading: t, h: 'Medium' }), S('trust'), S('tours'), S('reviews'), S('news')]],
    about: ['About us', 'users', 'Your story, photos and reviews', () => [S('rich'), S('imgtext'), S('reviews')]],
    contact: ['Contact', 'mail', 'Text and an inquiry form', () => [S('rich', { heading: 'Get in touch', text: 'Call (808) 555-0100 or send us a message.', pbm: 8 }), S('form', { heading: 'Send us a message', text: 'We reply within a day.', date: false, size: false })]],
    faq: ['FAQ', 'help', 'Questions grouped by topic', () => [S('rich', { heading: 'Questions, answered', text: '', pbm: 8 }), S('faq')]],
    collection: ['Tour collection', 'grid', 'A hand-picked set of tours', (t) => [S('rich', { heading: t, text: 'Our favorite ways to spend a day on Oʻahu.', align: 'Left', pbm: 12 }), S('tours', { heading: '', src: 'All tours', n: 8, cols: '4', more: '', pt: 12 })]],
    events: ['Private events', 'star', 'Your template · hero, details and form', (t) => [S('hero', { heading: t, sub: 'Weddings, birthdays and company outings on the water.', btn: 'Ask about dates', btn2: '', scene: 'fire', h: 'Medium' }), S('imgtext', { scene: 'sunset' }), S('form', { heading: 'Tell us about your event' }), S('gallery')]]
  };
  const pg = () => W.pages.find((p) => p.id === E.page) || W.pages[0];
  const find = (id) => {
    for (const [arr, grp] of [[W.header, 'hdr'], [pg().secs, 'tpl'], [W.footer, 'ftr']]) { const i = arr.findIndex((x) => x.id === id); if (i >= 0) return { x: arr[i], arr, i, grp }; }
    return null;
  };
  const sname = (x) => x.name || T[x.t].n;

  /* ---------- theme files ---------- */
  W.files = [
    ['layout', ['theme.liquid', 'password.liquid']],
    ['templates', ['index.json', 'tour.json', 'tour.private-charter.json', 'category.json', 'page.about.json', 'page.faq.json', 'page.gift-cards.json', 'cart.json', '404.json']],
    ['sections', ['announcement-bar.liquid', 'header.liquid', 'hero.liquid', 'trust-bar.liquid', 'featured-tours.liquid', 'category-tiles.liquid', 'image-with-text.liquid', 'reviews.liquid', 'rich-text.liquid', 'faq.liquid', 'gallery.liquid', 'newsletter.liquid', 'inquiry-form.liquid', 'tour-hero.liquid', 'tour-booking.liquid', 'know-before-you-book.liquid', 'meeting-point.liquid', 'related-tours.liquid', 'custom-liquid.liquid', 'cart.liquid', 'footer.liquid', 'whale-season-banner.liquid']],
    ['blocks', ['button.liquid', 'review-card.liquid', 'trust-item.liquid']],
    ['snippets', ['tour-card.liquid', 'image.liquid', 'price.liquid', 'rating.liquid']],
    ['assets', ['theme.css', 'custom.css', 'theme.js', 'logo.svg']],
    ['config', ['settings_schema.json', 'settings_data.json']],
    ['locales', ['en.default.json', 'ja.json']]
  ];
  W.fstate = { 'sections/hero.liquid': 'custom', 'sections/faq.liquid': 'custom', 'snippets/tour-card.liquid': 'custom', 'sections/whale-season-banner.liquid': 'new', 'assets/custom.css': 'new', 'templates/tour.private-charter.json': 'new' };
  W.fsaved = {}; W.drafts = {};
  const addFile = (dir, f, state) => { const g = W.files.find((x) => x[0] === dir); if (g && !g[1].includes(f)) g[1].push(f); if (state) W.fstate[`${dir}/${f}`] = state; };
  const ORIG = {};
  ORIG['layout/theme.liquid'] = `<!doctype html>
<html lang="{{ request.locale.iso_code }}">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>{{ page_title }}{% unless page_title contains site.name %} · {{ site.name }}{% endunless %}</title>
    {%- render 'meta-tags' -%}
    {{ 'theme.css' | asset_url | stylesheet_tag }}
    {{ 'custom.css' | asset_url | stylesheet_tag }}
    {%- comment -%} Makana adds analytics, structured data and the booking components here {%- endcomment -%}
    {{ content_for_header }}
  </head>
  <body class="template-{{ template.name }}">
    {% sections 'header-group' %}
    <main id="main">{{ content_for_layout }}</main>
    {% sections 'footer-group' %}
    <makana-cart></makana-cart>
    <script src="{{ 'theme.js' | asset_url }}" defer></script>
  </body>
</html>`;
  ORIG['sections/hero.liquid'] = `{%- comment -%}
  Hero banner · Harbor 2.4
  A full-width photo with a heading, text and up to two buttons.
{%- endcomment -%}
{{ 'section-hero.css' | asset_url | stylesheet_tag }}

<section class="hero hero--{{ section.settings.height }} color-{{ section.settings.color_scheme }}">
  <div class="hero__media">
    {%- render 'image', image: section.settings.image, sizes: '100vw', loading: 'eager' -%}
    <span class="hero__overlay" style="opacity: {{ section.settings.overlay | divided_by: 100.0 }}"></span>
  </div>
  <div class="hero__content page-width text-{{ section.settings.alignment }}">
    <h1 class="hero__title">{{ section.settings.heading | escape }}</h1>
    <p class="hero__text">{{ section.settings.text }}</p>
    <div class="hero__buttons">
      {%- for block in section.blocks -%}
        {%- render 'button', block: block -%}
      {%- endfor -%}
    </div>
  </div>
</section>

{% schema %}
{
  "name": "Hero banner",
  "settings": [
    { "type": "text", "id": "heading", "label": "Heading", "default": "Your next adventure" },
    { "type": "textarea", "id": "text", "label": "Text" },
    { "type": "image_picker", "id": "image", "label": "Image" },
    { "type": "select", "id": "height", "label": "Height", "default": "large",
      "options": [
        { "value": "small", "label": "Small" },
        { "value": "medium", "label": "Medium" },
        { "value": "large", "label": "Large" },
        { "value": "full", "label": "Full screen" }
      ] },
    { "type": "range", "id": "overlay", "label": "Darken the photo", "min": 0, "max": 80, "step": 5, "unit": "%", "default": 30 },
    { "type": "color_scheme", "id": "color_scheme", "label": "Colour scheme", "default": "light" }
  ],
  "blocks": [{ "type": "button", "limit": 2 }],
  "presets": [{ "name": "Hero banner", "blocks": [{ "type": "button" }] }]
}
{% endschema %}`;
  W.fsaved['sections/hero.liquid'] = ORIG['sections/hero.liquid']
    .replace('    <h1 class="hero__title">{{ section.settings.heading | escape }}</h1>', `    <h1 class="hero__title hero__title--wave">{{ section.settings.heading | escape }}</h1>
    {%- if section.settings.show_rating -%}
      {%- render 'rating', score: site.reviews.score, count: site.reviews.count -%}
    {%- endif -%}`)
    .replace('    { "type": "image_picker", "id": "image", "label": "Image" },', `    { "type": "image_picker", "id": "image", "label": "Image" },
    { "type": "checkbox", "id": "show_rating", "label": "Show our rating", "default": true },`);
  ORIG['sections/faq.liquid'] = `{%- comment -%} FAQ · Harbor 2.4 {%- endcomment -%}
<section class="faq color-{{ section.settings.color_scheme }}">
  <div class="page-width">
    {%- if section.settings.heading != blank -%}
      <h2 class="section-heading">{{ section.settings.heading }}</h2>
    {%- endif -%}
    {%- for block in section.blocks -%}
      <details class="faq__item" {{ block.shopify_attributes }}>
        <summary><h3>{{ block.settings.question }}</h3></summary>
        <div class="faq__answer">{{ block.settings.answer }}</div>
      </details>
    {%- endfor -%}
  </div>
</section>

{% schema %}
{
  "name": "FAQ",
  "settings": [
    { "type": "text", "id": "heading", "label": "Heading", "default": "Questions, answered" },
    { "type": "color_scheme", "id": "color_scheme", "label": "Colour scheme", "default": "light" }
  ],
  "blocks": [{ "type": "question", "name": "Question", "settings": [
    { "type": "text", "id": "question", "label": "Question" },
    { "type": "richtext", "id": "answer", "label": "Answer" }
  ] }],
  "presets": [{ "name": "FAQ" }]
}
{% endschema %}`;
  W.fsaved['sections/faq.liquid'] = ORIG['sections/faq.liquid']
    .replace('<section class="faq color-{{ section.settings.color_scheme }}">', '<section class="faq color-{{ section.settings.color_scheme }}" itemscope itemtype="https://schema.org/FAQPage">')
    .replace('      <details class="faq__item" {{ block.shopify_attributes }}>', '      <details class="faq__item" itemscope itemprop="mainEntity" itemtype="https://schema.org/Question">')
    .replace('        <summary><h3>{{ block.settings.question }}</h3></summary>', '        <summary><h3 itemprop="name">{{ block.settings.question }}</h3></summary>');
  ORIG['snippets/tour-card.liquid'] = `{%- comment -%}
  Tour card · Harbor 2.4
  Used by Featured tours, Related tours and category pages.
  Accepts: tour, show_price, show_badge
{%- endcomment -%}
<a class="tour-card" href="{{ tour.url }}">
  <div class="tour-card__media">
    {%- render 'image', image: tour.cover, sizes: '(min-width: 990px) 33vw, 100vw' -%}
    {%- if show_badge and tour.next_session.seats_left < 6 -%}
      <span class="badge badge--accent">{{ tour.next_session.seats_left }} seats left</span>
    {%- endif -%}
  </div>
  <div class="tour-card__body">
    <h3 class="tour-card__title">{{ tour.name }}</h3>
    <p class="tour-card__meta">{{ tour.duration }} · {% render 'rating', score: tour.rating %}</p>
    {%- if show_price -%}
      <p class="tour-card__price">from {% render 'price', amount: tour.price_from %}</p>
    {%- endif -%}
  </div>
</a>`;
  W.fsaved['snippets/tour-card.liquid'] = ORIG['snippets/tour-card.liquid'].replace(`    <h3 class="tour-card__title">{{ tour.name }}</h3>`, `    <h3 class="tour-card__title">{{ tour.name }}</h3>
    <img class="tour-card__icon" src="{{ 'wave.svg' | asset_url }}" alt="">
    {%- if tour.ticket_types contains 'kamaaina' -%}
      <span class="tour-card__local">Kamaʻāina rate available</span>
    {%- endif -%}`);
  ORIG['sections/whale-season-banner.liquid'] = `{%- comment -%} Whale season banner · your section {%- endcomment -%}
{%- assign whale_tour = tours['whale-watch-cruise'] -%}
<section class="whale-banner color-{{ section.settings.color_scheme }}">
  <div class="page-width whale-banner__inner">
    <h2>{{ section.settings.heading }}</h2>
    <p>Next departure {{ whale_tour.next_session.starts_at | date: '%a %b %-d, %-I:%M %p' }}
       · {{ whale_tour.next_session.seats_left }} seats left</p>
    <makana-book tour="{{ whale_tour.slug }}">Book whale watch</makana-book>
  </div>
</section>

{% schema %}
{
  "name": "Whale season banner",
  "settings": [
    { "type": "text", "id": "heading", "label": "Heading", "default": "The humpbacks are back" },
    { "type": "color_scheme", "id": "color_scheme", "label": "Colour scheme", "default": "brand" }
  ],
  "presets": [{ "name": "Whale season banner" }]
}
{% endschema %}`;
  ORIG['assets/theme.css'] = `/* Harbor 2.4 · theme.css */
:root {
  --page-width: {{ settings.page_width }}px;
  --radius: {{ settings.button_radius }}px;
}
.page-width { max-width: var(--page-width); margin: 0 auto; padding: 0 clamp(18px, 4vw, 56px); }
.button { display: inline-flex; align-items: center; height: 46px; padding: 0 22px; border-radius: var(--radius); font-weight: 700; }
.button--primary { background: var(--color-accent); color: #fff; }
.tour-card { display: grid; border-radius: calc(var(--radius) + 4px); overflow: hidden; border: 1px solid rgb(0 0 0 / .08); }
.hero { position: relative; display: grid; align-items: end; color: #fff; }
.hero--large { min-height: 520px; }
@media (max-width: 749px) {
  .hero--large { min-height: 440px; }
}`;
  ORIG['assets/theme.js'] = `// Harbor 2.4 · theme.js
// Booking, cart and checkout are Makana web components; this file only handles the menu and the sticky header.
const header = document.querySelector('.header');
document.querySelector('.header__menu-button')?.addEventListener('click', () => {
  header.classList.toggle('is-open');
});
if (header?.dataset.sticky === 'true') {
  new IntersectionObserver(([e]) => header.classList.toggle('is-stuck', !e.isIntersecting)).observe(document.querySelector('#top'));
}`;
  ORIG['assets/logo.svg'] = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 32" role="img" aria-label="Kai Ocean">
  <circle cx="16" cy="16" r="14" fill="#0f3b4c"/>
  <path d="M4 20c4-3 8-3 12 0s8 3 12 0" stroke="#ff7a59" stroke-width="3" fill="none"/>
  <text x="38" y="22" font-family="Schibsted Grotesk" font-weight="800" font-size="16">Kai Ocean</text>
</svg>`;
  ORIG['config/settings_schema.json'] = `[
  { "name": "theme_info", "theme_name": "Harbor", "theme_version": "2.4.0", "theme_author": "Makana" },
  { "name": "Colours", "settings": [
    { "type": "color", "id": "brand", "label": "Brand", "default": "#0f3b4c" },
    { "type": "color", "id": "accent", "label": "Buttons and accents", "default": "#ff7a59" }
  ] },
  { "name": "Typography", "settings": [
    { "type": "font_picker", "id": "type_heading_font", "label": "Headings", "default": "schibsted_grotesk_n8" },
    { "type": "font_picker", "id": "type_body_font", "label": "Body text", "default": "inter_n4" }
  ] }
]`;
  ORIG['locales/en.default.json'] = `{
  "general": { "book_now": "Book now", "from": "from", "seats_left": "{{ count }} seats left" },
  "tour": { "know_before": "Know before you book", "meeting_point": "Where we meet" },
  "cart": { "title": "Your cart", "checkout": "Checkout" }
}`;
  ORIG['locales/ja.json'] = `{
  "general": { "book_now": "予約する", "from": "から", "seats_left": "残り{{ count }}席" },
  "tour": { "know_before": "ご予約前にご確認ください", "meeting_point": "集合場所" },
  "cart": { "title": "カート", "checkout": "購入手続きへ" }
}`;
  const tplKey = (x) => `${x.t}_${x.id}`;
  const tplJson = (p) => JSON.stringify({ name: p.title, sections: Object.fromEntries(p.secs.map((x) => { const { items, ...settings } = x.s; return [tplKey(x), { type: T[x.t].file.replace('.liquid', ''), ...(x.hide ? { disabled: true } : {}), settings, ...(items ? { blocks: items.map((it) => ({ type: 'item', settings: it })) } : {}) }]; })), order: p.secs.map(tplKey) }, null, 2);
  const SMAP = [['pb', 'colors.brand'], ['pa', 'colors.accent'], ['ink', 'colors.text'], ['sand', 'colors.soft_background'], ['hf', 'type_heading_font'], ['bf', 'type_body_font'], ['hs', 'heading_scale'], ['rad', 'button_radius'], ['bstyle', 'button_style'], ['bcase', 'button_case'], ['width', 'page_width'], ['space', 'section_spacing']];
  const settingsJson = () => { const o = { current: { colors: {} } }; SMAP.forEach(([k, p]) => set(o.current, p, st()[k])); return JSON.stringify(o, null, 2); };
  const stub = (f, t) => {
    const name = t ? t.n : f.replace('.liquid', '');
    const fields = t ? t.f.filter((x) => !['menu', 'image'].includes(x[2])).map(([id, l, ty, a, b]) => `    { "type": "${{ text: 'text', area: 'textarea', seg: 'select', range: 'range', check: 'checkbox', select: 'select', link: 'url', code: 'liquid' }[ty] || 'text'}", "id": "${id}", "label": "${l.replace(/"/g, '\\"')}"${ty === 'range' ? `, "min": ${a}, "max": ${b}` : ''}${ty === 'seg' || ty === 'select' ? `, "options": [${a.map((o) => `{ "value": "${slugify(o)}", "label": "${o.replace(/"/g, '\\"')}" }`).join(', ')}]` : ''} },`) : [];
    return `{%- comment -%} ${name} · Harbor 2.4 {%- endcomment -%}
<section class="${f.replace('.liquid', '')} color-{{ section.settings.color_scheme }}">
  <div class="page-width">
    {%- if section.settings.heading != blank -%}
      <h2 class="section-heading">{{ section.settings.heading | escape }}</h2>
    {%- endif -%}
    {%- for block in section.blocks -%}
      {%- render block -%}
    {%- endfor -%}
  </div>
</section>

{% schema %}
{
  "name": "${name}",
  "settings": [
${fields.join('\n')}
    { "type": "color_scheme", "id": "color_scheme", "label": "Colour scheme", "default": "light" }
  ],
  "presets": [{ "name": "${name}" }]
}
{% endschema %}`;
  };
  const orig = (p) => {
    if (ORIG[p]) return ORIG[p];
    const [dir, f] = p.split('/');
    if (dir === 'templates') { const x = W.pages.find((y) => `${y.tpl}.json` === f); return x ? tplJson(x) : '{\n  "sections": {},\n  "order": []\n}'; }
    if (p === 'config/settings_data.json') return settingsJson();
    if (p === 'assets/custom.css') return st().css;
    if (dir === 'sections') return stub(f, Object.values(T).find((y) => y.file === f));
    return `{%- comment -%} ${p} · Harbor 2.4 {%- endcomment -%}\n`;
  };
  const generated = (p) => /^templates\/.+\.json$/.test(p) || p === 'config/settings_data.json' || p === 'assets/custom.css';
  const fileText = (p) => W.drafts[p] ?? W.fsaved[p] ?? orig(p);
  const lang = (p) => (p.endsWith('.json') ? 'json' : p.endsWith('.css') ? 'css' : p.endsWith('.js') ? 'js' : 'liquid');
  const LANGN = { json: 'JSON', css: 'CSS', js: 'JavaScript', liquid: 'Liquid' };
  const RX = {
    liquid: /(\{%-?\s*comment\s*-?%\}[\s\S]*?\{%-?\s*endcomment\s*-?%\}|<!--[\s\S]*?-->)|(\{%-?[\s\S]*?-?%\}|\{\{-?[\s\S]*?-?\}\})|(<\/?[a-zA-Z][\w-]*|\/?>)|("[^"\n]*")/g,
    json: /("(?:[^"\\\n]|\\.)*")(\s*:)?|(\b(?:true|false|null)\b|-?\b\d+(?:\.\d+)?\b)/g,
    css: /(\/\*[\s\S]*?\*\/)|("[^"\n]*"|'[^'\n]*')|(#[0-9a-fA-F]{3,8}\b|-?\b\d+(?:\.\d+)?(?:px|rem|em|%|s|ms|vh|vw|fr)?\b)|(@[a-z-]+|[a-z-]+(?=\s*:))/g,
    js: /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("[^"\n]*"|'[^'\n]*'|`[^`]*`)|(\b(?:const|let|var|function|return|if|else|for|of|new|class|import|export|from|await|async)\b)|(\b\d+\b)/g
  };
  const CLS = { liquid: ['c', 'lq', 'tg', 'st'], css: ['c', 'st', 'nu', 'kw'], js: ['c', 'st', 'kw', 'nu'] };
  const hl = (src, lg) => {
    const re = new RegExp(RX[lg].source, 'g'); let out = ''; let i = 0; let m;
    while ((m = re.exec(src))) {
      if (!m[0]) { re.lastIndex++; continue; }
      out += esc(src.slice(i, m.index));
      if (lg === 'json') out += m[1] ? `<span class="${m[2] ? 'ky' : 'st'}">${esc(m[1])}</span>${m[2] ? esc(m[2]) : ''}` : `<span class="nu">${esc(m[3])}</span>`;
      else { const g = [1, 2, 3, 4].find((n) => m[n] != null); out += `<span class="${CLS[lg][g - 1]}">${esc(m[0])}</span>`; }
      i = re.lastIndex;
    }
    return out + esc(src.slice(i));
  };
  const PROB = [['warn', 'snippets/tour-card.liquid', 15, '<img> has no width or height, so cards can jump while loading'], ['warn', 'sections/faq.liquid', 9, 'Heading levels skip from h1 to h3 inside the FAQ'], ['info', 'assets/custom.css', 3, 'custom.css overrides 2 rules from theme.css']];

  /* ---------- undo, redo and saving ---------- */
  const state = () => JSON.stringify({ p: W.pages, h: W.header, f: W.footer, st: W.sts, m: W.menu, fm: W.fmenu });
  const restore = (j) => { const o = JSON.parse(j); W.pages = o.p; W.header = o.h; W.footer = o.f; W.sts = o.st; W.menu = o.m; W.fmenu = o.fm; };
  const paintStatus = () => {
    const el = document.getElementById('ed-status'); if (el) el.textContent = E.status;
    const u = document.querySelector('.ed-top [data-act="ed-undo"]'); if (u) u.disabled = !E.undo.length;
    const r = document.querySelector('.ed-top [data-act="ed-redo"]'); if (r) r.disabled = !E.redo.length;
  };
  const dirty = () => { E.status = 'Saving…'; paintStatus(); clearTimeout(E._sv); E._sv = setTimeout(() => { E.status = 'Draft saved'; paintStatus(); }, 650); site().pending = 3 + new Set(E.log).size; };
  const snap = (why) => { E.undo.push(state()); if (E.undo.length > 80) E.undo.shift(); E.redo = []; if (why) E.log.push(why); dirty(); };
  let snapEl = null;
  const once = (el, why) => { if (snapEl !== el) { snap(why); snapEl = el; } };
  document.addEventListener('focusout', () => { snapEl = null; });
  const redraw = () => {
    const keep = ['ed-ls', 'ed-cv', 'ed-rs', 'cx-tree', 'cx-scroll'].map((id) => [id, document.getElementById(id)]).filter(([, el]) => el).map(([id, el]) => [id, el.scrollTop, el.scrollLeft]);
    MK.render();
    keep.forEach(([id, t, l]) => { const el = document.getElementById(id); if (el) { el.scrollTop = t; el.scrollLeft = l; } });
  };
  const toSel = () => setTimeout(() => { const el = document.querySelector(`#sb [data-id="${E.sel}"]`); if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 40);

  /* ---------- the preview ---------- */
  const custom = (x) => W.fstate['sections/' + T[x.t].file] === 'custom';
  const grpOf = (id) => (W.header.some((x) => x.id === id) ? 'hdr' : W.footer.some((x) => x.id === id) ? 'ftr' : 'tpl');
  const secHtml = (x) => {
    const t = T[x.t]; const s = x.s; const sel = E.sel === x.id;
    const off = x.hide ? 'is hidden' : s.vis === 'Desktop only' && E.dev === 'phone' ? 'is hidden on phones' : s.vis === 'Phone only' && E.dev !== 'phone' ? 'only shows on phones' : '';
    if (off) return `<div class="sb-hidden${sel ? ' is-sel' : ''}" data-act="ed-sel" data-id="${x.id}">${icon('eyeoff', 'sm')}<span>${esc(sname(x))} ${off}</span></div>`;
    live = sel; const inner = t.r(s, x); live = false;
    const tpl = grpOf(x.id) === 'tpl';
    const tools = sel ? `<span class="sb-tools">${(tpl ? [['ed-move', 'arrowup', 'Move up', -1], ['ed-move', 'arrowdown', 'Move down', 1], ['ed-dup', 'copy', 'Duplicate'], ['ed-hide', 'eyeoff', 'Hide'], ['ed-del', 'trash', 'Remove']] : [['ed-hide', 'eyeoff', 'Hide']]).map(([a, ic, l, d]) => `<button type="button" data-act="${a}" data-id="${x.id}"${d ? ` data-d="${d}"` : ''} title="${l}" aria-label="${l}">${icon(ic, 'sm')}</button>`).join('')}</span>` : '';
    return `<section class="sb-s${sel ? ' is-sel' : ''}" data-t="${x.t}" data-act="ed-sel" data-id="${x.id}" data-sch="${s.sch || 'light'}" style="--pt:${s.pt ?? 48}px;--pbm:${s.pbm ?? 48}px">${s.css ? `<style>${scoped(s.css, `[data-id="${x.id}"]`)}</style>` : ''}<span class="sb-tag">${esc(sname(x))}${custom(x) ? ' · code customized' : ''}</span>${tools}<div class="sb-in">${inner}</div></section>`;
  };
  const paint = (x) => { const el = document.querySelector(`#sb [data-id="${x.id}"]`); if (el) el.outerHTML = secHtml(x); };
  const applyStyles = () => {
    const s = st();
    document.querySelectorAll('.ed .wv, #sb').forEach((el) => el.setAttribute('style', vars()));
    const sb = document.getElementById('sb'); if (sb) sb.className = sbCls(s);
    const css = document.getElementById('sb-css'); if (css) css.textContent = scoped(s.css);
  };

  /* ---------- editor layout ---------- */
  const topBar = () => {
    const th = theme(); const p = pg();
    return `<header class="ed-top">
      <a class="icon-btn" href="#site-${E.site}" data-act="ed-exit" title="Back to ${esc(site().domain)}" aria-label="Exit the editor">${icon('chevl')}</a>
      <button class="ed-pick" type="button" data-act="ed-theme" aria-haspopup="menu"><span class="ed-sw" style="background:linear-gradient(135deg,${th.c[0]} 55%,${th.c[1]} 55%)"></span><span><b>${esc(th.name)}</b><small>${th.role === 'live' ? 'Live theme' : 'Draft theme'}</small></span>${icon('chevd', 'sm')}</button>
      <span class="ed-div"></span>
      <button class="ed-pick" type="button" data-act="ed-page" aria-haspopup="menu">${icon(p.kind === 'Template' ? 'layers' : p.kind === 'System' ? 'lock' : 'doc', 'sm')}<span><b>${esc(p.title)}</b><small>${esc(p.path)}</small></span>${icon('chevd', 'sm')}</button>
      <span class="spacer"></span>
      <div class="seg ed-mode">${[['visual', 'Visual', 'palette'], ['code', 'Code', 'code']].map(([k, l, ic]) => `<button type="button" class="${E.mode === k ? 'on' : ''}" data-act="ed-mode" data-v="${k}">${icon(ic, 'sm')}<span>${l}</span></button>`).join('')}</div>
      ${E.mode === 'visual' ? `<div class="seg ed-dev">${[['desktop', 'Desktop', 'desktop'], ['tablet', 'Tablet', 'tablet'], ['phone', 'Phone', 'mobile']].map(([k, l, ic]) => `<button type="button" class="${E.dev === k ? 'on' : ''}" data-act="ed-dev" data-v="${k}" title="${l}" aria-label="${l}">${icon(ic, 'sm')}</button>`).join('')}</div>` : ''}
      <button class="icon-btn" type="button" data-act="ed-undo" title="Undo (⌘Z)" aria-label="Undo"${E.undo.length ? '' : ' disabled'}>${icon('undo')}</button>
      <button class="icon-btn" type="button" data-act="ed-redo" title="Redo (⇧⌘Z)" aria-label="Redo"${E.redo.length ? '' : ' disabled'}>${icon('undo', 'flip')}</button>
      <span class="ed-status" id="ed-status">${E.status}</span>
      ${btn('Preview', { icon: 'eye', act: 'ed-preview', cls: 'ed-pv' })}
      ${btn(th.role === 'live' ? 'Publish' : 'Publish theme', { kind: 'primary', icon: 'rocket', act: 'ed-publish' })}
    </header>`;
  };
  const node = (x, grp) => `<div class="tr${E.sel === x.id ? ' on' : ''}${x.hide ? ' off' : ''}" data-act="ed-sel" data-id="${x.id}"${grp === 'tpl' ? ' draggable="true"' : ''}>
      <span class="gr">${grp === 'tpl' ? icon('grip', 'sm') : ''}</span>${icon(T[x.t].ic, 'sm')}<span class="nm">${esc(sname(x))}</span>${custom(x) ? '<span class="cz" title="Code customized">{ }</span>' : ''}
      <button type="button" class="tb" data-act="ed-hide" data-id="${x.id}" title="${x.hide ? 'Show' : 'Hide'}" aria-label="${x.hide ? 'Show' : 'Hide'} ${esc(sname(x))}">${icon(x.hide ? 'eyeoff' : 'eye', 'sm')}</button>
      <button type="button" class="tb" data-act="ed-more" data-id="${x.id}" title="More" aria-label="More for ${esc(sname(x))}">${icon('more', 'sm')}</button></div>
    ${E.sel === x.id && x.s.items && !(x.t === 'faq' && x.s.src === 'The tour’s FAQ') ? x.s.items.map((it, i) => `<div class="tr sub${String(E.blk) === String(i) ? ' on' : ''}" data-act="ed-sel" data-id="${x.id}" data-i="${i}">${icon('chevr', 'sm')}<span class="nm">${esc(it.t || it.q || `${T[x.t].items.label} ${i + 1}`)}</span></div>`).join('') : ''}`;
  const tree = () => {
    const p = pg();
    const note = p.kind === 'Template' ? `<div class="ed-tpl-note"><span>${icon('refresh', 'sm')} One layout for ${p.n} ${p.id === 'category' ? 'categories' : p.n === 1 ? 'tour' : 'tours'}. Text and photos come from each ${p.id === 'category' ? 'category' : 'tour'}.</span>${p.id === 'category' ? '' : `<label class="row tight" style="flex-wrap:nowrap"><span class="muted nowrap">Preview with</span><select class="sel" data-ed-sample style="height:32px">${D.tours.map((t) => `<option value="${t.id}"${t.id === E.sample ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>`}</div>` : '';
    return `<div class="tg"><div class="tgh">Header<span>On every page</span></div>${W.header.map((x) => node(x, 'hdr')).join('')}</div>
      <div class="tg"><div class="tgh">${p.kind === 'Template' ? 'Template' : 'Page'} · ${esc(p.title)}<span>templates/${esc(p.tpl)}.json</span></div>${note}${p.secs.map((x) => node(x, 'tpl')).join('')}
        <button type="button" class="tr add" data-act="ed-add"><span class="gr"></span>${icon('plusc', 'sm')}<span class="nm">Add section</span></button></div>
      <div class="tg"><div class="tgh">Footer<span>On every page</span></div>${W.footer.map((x) => node(x, 'ftr')).join('')}</div>`;
  };
  const FONTS = ['Schibsted Grotesk', 'Inter', 'Georgia', 'Palatino', 'Avenir Next', 'Trebuchet MS', 'system-ui'];
  const SCH = [['light', 'Light'], ['sand', 'Sand'], ['brand', 'Brand'], ['accent', 'Accent'], ['dark', 'Dark']];
  const styles = () => {
    const s = st();
    const col = (k, l, h) => `<label class="ins-col"><input type="color" value="${s[k]}" data-sv="${k}" aria-label="${l}"><span><b>${l}</b><small>${h}</small></span><code>${s[k]}</code></label>`;
    const rng = (k, l, a, b, u) => MK.field(l, `<div class="ins-rng"><input type="range" min="${a}" max="${b}" value="${s[k]}" data-sv="${k}" data-u="${u}" aria-label="${l}"><output>${s[k]}${u}</output></div>`);
    const seg = (k, l, opts) => MK.field(l, `<div class="seg ed-seg">${opts.map((o) => `<button type="button" class="${String(s[k]) === o ? 'on' : ''}" data-act="ed-segs" data-k="${k}" data-v="${o}">${o === 'Full' ? 'Full width' : /^\d+$/.test(o) ? o + ' px' : o}</button>`).join('')}</div>`);
    const font = (k, l) => MK.field(l, `<select class="sel" data-sv="${k}">${FONTS.map((f) => `<option${f === s[k] ? ' selected' : ''}>${f}</option>`).join('')}<option value="__upload">Upload a font…</option></select>`);
    return `<div class="ins-g"><div class="ins-gh">Colours</div>${col('pb', 'Brand', 'Header, dark sections and links')}${col('pa', 'Buttons and accents', 'Book buttons and badges')}${col('ink', 'Text', 'Headings and body text')}${col('sand', 'Soft background', 'Used by Sand sections')}
        <div class="sch-row wv" style="${vars()}">${SCH.map(([k, l]) => `<span data-sch="${k}"><b>Aa</b>${l}</span>`).join('')}</div><p class="notice">Each section uses one of these 5 colour schemes.</p></div>
      <div class="ins-g"><div class="ins-gh">Typography</div>${font('hf', 'Headings')}${font('bf', 'Body text')}${rng('hs', 'Heading size', 80, 130, '%')}</div>
      <div class="ins-g"><div class="ins-gh">Buttons</div>${rng('rad', 'Corner radius', 0, 28, 'px')}${seg('bstyle', 'Style', ['Filled', 'Outline'])}${seg('bcase', 'Text', ['Normal', 'Uppercase'])}</div>
      <div class="ins-g"><div class="ins-gh">Layout</div>${seg('width', 'Page width', ['1100', '1200', '1400', 'Full'])}${rng('space', 'Space between sections', 50, 150, '%')}</div>
      <div class="ins-g"><div class="ins-gh">Logo and icons</div><div class="ins-img"><span class="thumb" style="display:grid;place-items:center;background:${s.pb}"><b class="sb-logo" style="color:#fff;font-size:11px;--w-pa:${s.pa};--w-pb:${s.pb}"><i style="width:14px;height:14px"></i></b></span><span><b>logo.svg</b><small>Shown in the header and emails</small></span>${btn('Change', { size: 'sm', act: 'toast', data: { msg: 'Opens the file picker · SVG, PNG or WebP' } })}</div><div class="ins-img"><span class="thumb" style="display:grid;place-items:center">${icon('globe', 'sm')}</span><span><b>favicon.png</b><small>Browser tab icon, 512 × 512</small></span>${btn('Change', { size: 'sm', act: 'toast', data: { msg: 'Opens the file picker · square PNG' } })}</div></div>
      <div class="ins-g"><div class="ins-gh">Social links</div>${['Instagram', 'Facebook', 'TikTok'].map((n, i) => MK.field(n, MK.input('', ['instagram.com/kaioceanhawaii', 'facebook.com/kaioceanhawaii', ''][i], { ph: `${n.toLowerCase()}.com/…` }))).join('')}</div>
      <div class="ins-g"><div class="ins-gh">Custom CSS</div><textarea class="ta mono" data-sv="css" spellcheck="false" style="min-height:150px" aria-label="Custom CSS">${esc(s.css)}</textarea><span class="hint">Applies to the whole site. Saved as assets/custom.css, so developers see the same file.</span></div>
      <div class="ins-g">${MK.callout('Cart, checkout and booking emails use these colours and fonts automatically.', 'info', 'card')}</div>`;
  };
  const left = () => `<aside class="ed-left"><div class="ed-ltabs" role="tablist">${[['sections', 'Sections'], ['styles', 'Styles']].map(([k, l]) => `<button type="button" class="${E.lt === k ? 'on' : ''}" data-act="ed-lt" data-v="${k}">${l}</button>`).join('')}</div><div class="ed-scroll" id="ed-ls">${E.lt === 'styles' ? styles() : tree()}</div></aside>`;
  const canvas = () => {
    const p = pg(); const s = st();
    return `<main class="ed-canvas" id="ed-cv" data-act="ed-desel"><div class="ed-frame ${E.dev}"><div class="ed-url">${icon('lock', 'sm')}<span>${esc(site().domain)}${esc(bind(p.path))}</span>${p.kind === 'Template' && p.id !== 'category' ? `<span class="ed-urlnote">${esc(sample().name)}</span>` : ''}</div>
      <div class="${sbCls(s)}" id="sb" style="${vars()}"><style id="sb-css">${scoped(s.css)}</style>${[...W.header, ...p.secs, ...W.footer].map(secHtml).join('')}</div></div></main>`;
  };

  /* ---------- inspector ---------- */
  const fld = (x, spec, base = '') => {
    const [k0, l, type, a, b, unit] = spec; const k = base + k0; const v = get(x.s, k); const id = 'fi-' + k.replace(/\./g, '_');
    const tplPage = pg().kind === 'Template';
    const dynB = (type === 'text' || type === 'area') && !base ? `<button type="button" class="dyn-b" data-act="ed-dyn" data-k="${k}" title="Insert a dynamic value" aria-label="Insert a dynamic value for ${l}">${icon('zap', 'sm')}</button>` : '';
    let c;
    if ((type === 'text' || type === 'area') && isDyn(v) && /^\s*\{\{[^}]+\}\}\s*$/.test(v)) c = `<div class="dyn">${icon('zap', 'sm')}<span><b>${esc(dynLabel(v))}</b><small>${tplPage ? 'e.g. ' : ''}${esc(bind(v))}</small></span><button type="button" class="tb" data-act="ed-unlink" data-k="${k}" title="Disconnect" aria-label="Disconnect">${icon('x', 'sm')}</button></div>`;
    else if (type === 'text') c = `<div class="dyn-w"><input class="in" id="${id}" data-f="${k}" value="${esc(v ?? '')}">${dynB}</div>`;
    else if (type === 'area') c = `<div class="dyn-w"><textarea class="ta" id="${id}" data-f="${k}" style="min-height:84px">${esc(v ?? '')}</textarea>${dynB}</div>`;
    else if (type === 'seg') c = `<div class="seg ed-seg" data-f="${k}">${a.map((o) => `<button type="button" class="${o === v ? 'on' : ''}" data-act="ed-segf" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
    else if (type === 'range') c = `<div class="ins-rng"><input type="range" id="${id}" min="${a}" max="${b}" value="${v}" data-f="${k}" data-u="${unit || ''}" aria-label="${l}"><output>${v}${unit || ''}</output></div>`;
    else if (type === 'check') return `<label class="ins-ck"><input type="checkbox" class="cb" data-f="${k}"${v ? ' checked' : ''}><span>${l}</span></label>`;
    else if (type === 'select') c = `<select class="sel" id="${id}" data-f="${k}">${a.map((o) => `<option${o === v ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    else if (type === 'image') c = `<div class="ins-img"><span class="thumb">${MK.scene(v)}</span><span><b>${esc((SCN[v] || v).toLowerCase().replace(/ /g, '-'))}.jpg</b><small>2400 × 1350 · served as WebP</small></span>${btn('Change', { size: 'sm', act: 'ed-img', data: { k } })}</div><input class="in" data-f="alt" value="${esc(x.s.alt || '')}" placeholder="Alt text: describe the photo" aria-label="Alt text" style="margin-top:8px">`;
    else if (type === 'link') c = `<div class="affix"><span>${icon('link', 'sm')}</span><input class="in" id="${id}" data-f="${k}" value="${esc(v ?? '')}" placeholder="/page or https://"></div>`;
    else if (type === 'menu') { const ft = x.t === 'footer'; const list = ft ? W.fmenu : W.menu; c = `<button type="button" class="ins-menu" data-act="menu-edit" data-m="${ft ? 'footer' : 'main'}">${icon('menu', 'sm')}<span><b>${ft ? 'Footer menu' : 'Main menu'}</b><small>${list.filter((m) => !m.sub).length} links · ${list.filter((m) => m.sub).length} in dropdowns</small></span>${icon('chevr', 'sm')}</button>`; }
    else if (type === 'code') c = `<textarea class="ta mono" id="${id}" data-f="${k}" spellcheck="false" style="min-height:170px">${esc(v ?? '')}</textarea><span class="hint">Liquid works here, for example {{ site.name }}. Scripts are removed; add them to assets/theme.js in Code.</span>`;
    return MK.field(l, c);
  };
  const itemsEd = (x) => {
    const t = T[x.t]; if (!t.items) return '';
    if (x.t === 'faq' && x.s.src === 'The tour’s FAQ') return `<div class="ins-g">${MK.callout(`Questions come from each tour’s FAQ. <a href="#tour-${E.sample}" style="text-decoration:underline">Edit them on the tour</a>.`, 'info', 'zap')}</div>`;
    return `<div class="ins-g"><div class="ins-gh">${t.items.label}s<span>${x.s.items.length}</span></div>${x.s.items.map((it, i) => `<div class="ins-item${String(E.blk) === String(i) ? ' on' : ''}" id="it-${i}"><div class="row between"><b style="font-size:13px">${t.items.label} ${i + 1}</b><span class="row tight">${i ? `<button type="button" class="tb" data-act="ed-item-up" data-i="${i}" title="Move up" aria-label="Move up">${icon('arrowup', 'sm')}</button>` : ''}<button type="button" class="tb" data-act="ed-item-rm" data-i="${i}" title="Remove" aria-label="Remove ${t.items.label.toLowerCase()} ${i + 1}">${icon('trash', 'sm')}</button></span></div>${t.items.f.map(([k, l, ty]) => fld(x, [k, l, ty || 'text'], `items.${i}.`)).join('')}</div>`).join('')}${btn(`Add ${t.items.label.toLowerCase()}`, { size: 'sm', icon: 'plus', act: 'ed-item-add' })}</div>`;
  };
  const inspector = ({ x, grp }) => {
    const t = T[x.t]; const f = 'sections/' + t.file; const fs = W.fstate[f]; const p = pg();
    return `<div class="ins-h"><span class="ico-tile">${icon(t.ic)}</span><span><b>${esc(sname(x))}</b><small>${grp === 'hdr' ? 'Header · on every page' : grp === 'ftr' ? 'Footer · on every page' : esc(p.title)}</small></span><button type="button" class="tb" data-act="ed-more" data-id="${x.id}" title="More" aria-label="More">${icon('more')}</button></div>
      ${x.hide ? `<div class="ins-g">${MK.callout(`Hidden. Guests don’t see this section. ${btn('Show it', { size: 'sm', act: 'ed-hide', data: { id: x.id } })}`, 'warn', 'eyeoff')}</div>` : ''}
      ${t.dyn || p.kind === 'Template' ? `<p class="ins-note">${icon('zap', 'sm')}<span>Fills in from each ${p.id === 'category' ? 'category' : 'tour'}. Previewing ${esc(p.id === 'category' ? 'Snorkel & dive' : sample().name)}.</span></p>` : ''}
      ${t.f.length ? `<div class="ins-g"><div class="ins-gh">Content</div>${t.f.map((s) => fld(x, s)).join('')}</div>` : ''}
      ${itemsEd(x)}
      <div class="ins-g"><div class="ins-gh">Appearance</div>
        ${MK.field('Colour scheme', `<div class="sch-pick wv" style="${vars()}">${SCH.map(([k, l]) => `<button type="button" class="${(x.s.sch || 'light') === k ? 'on' : ''}" data-act="ed-sch" data-v="${k}" title="${l}"><span data-sch="${k}">Aa</span>${l}</button>`).join('')}</div>`)}
        ${fld(x, ['pt', 'Space above', 'range', 0, 120, 'px'])}${fld(x, ['pbm', 'Space below', 'range', 0, 120, 'px'])}${fld(x, ['vis', 'Show on', 'seg', ['All devices', 'Desktop only', 'Phone only']])}</div>
      <div class="ins-g"><div class="ins-gh">Advanced</div>
        ${MK.field('Custom CSS for this section', `<textarea class="ta mono" data-f="css" spellcheck="false" style="min-height:70px" placeholder="h2 { letter-spacing: .02em; }">${esc(x.s.css || '')}</textarea>`, 'Only applies inside this section.')}
        <div class="ins-code"><div>${icon('code', 'sm')}<span><b>sections/${t.file}</b><small>${fs === 'custom' ? 'Customized. Theme updates to this file wait for your review.' : fs === 'new' ? 'Your own section.' : `${esc(theme().name)} original. Editing it makes your own copy of just this section.`}</small></span></div>
          <div class="row">${btn(fs === 'custom' ? 'Edit code' : 'Customize code', { size: 'sm', icon: 'code', act: 'ed-code-sec', data: { id: x.id } })}${fs === 'custom' ? btn('Compare', { size: 'sm', kind: 'ghost', act: 'cx-diff', data: { p: f } }) + btn('Reset', { size: 'sm', kind: 'ghost', act: 'ed-reset', data: { p: f } }) : ''}</div></div>
        <div class="row">${btn('Save as reusable section', { size: 'sm', icon: 'archive', act: 'ed-save-sec', data: { id: x.id } })}${grp === 'tpl' ? btn('Remove', { size: 'sm', kind: 'ghost danger', icon: 'trash', act: 'ed-del', data: { id: x.id } }) : ''}</div></div>`;
  };
  const pageSet = () => {
    const p = pg(); const seo = p.seo || `${p.kind === 'Template' ? '{{ tour.name }}' : p.title} | Kai Ocean Adventures`; const desc = p.desc ?? (p.id === 'home' ? 'Small-group sailing, snorkel and whale watch tours from Kewalo Basin Harbor in Honolulu. Free cancellation up to 24 hours before.' : '');
    return `<div class="ins-h"><span class="ico-tile">${icon(p.kind === 'Template' ? 'layers' : 'doc')}</span><span><b>${esc(p.title)}</b><small>${p.kind === 'Template' ? `Template · used by ${p.n} ${p.id === 'category' ? 'categories' : p.n === 1 ? 'tour' : 'tours'}` : p.kind === 'System' ? 'System page' : (p.status || 'Published')}</small></span></div>
      <p class="ins-tip">${icon('info', 'sm')}<span>Click anything in the preview to edit it. When a section is selected you can type straight onto the page.</span></p>
      <div class="ins-g"><div class="ins-gh">Page</div>
        ${p.kind === 'Page' ? MK.field('Title', `<input class="in" data-pf="title" value="${esc(p.title)}">`) + MK.field('Address', `<input class="in" data-pf="path" value="${esc(p.path)}"${p.id === 'home' ? ' readonly' : ''}>`, p.id === 'home' ? 'The home page is always at /.' : 'Changing it adds a 301 redirect from the old address.') + MK.field('Visibility', `<div class="seg ed-seg">${['Published', 'Draft', 'Password'].map((o) => `<button type="button" class="${(p.status || 'Published') === o ? 'on' : ''}" data-act="ed-pstatus" data-v="${o}">${o}</button>`).join('')}</div>`) : ''}
        ${p.kind === 'Template' ? `<p class="notice">Tours use <b>tour.json</b> unless you pick another template on the tour’s Pages & SEO tab.</p>` : ''}</div>
      <div class="ins-g"><div class="ins-gh">Search engines</div>${MK.field('SEO title', `<input class="in" data-pf="seo" value="${esc(seo)}">`)}${MK.field('Meta description', `<textarea class="ta" data-pf="desc" style="min-height:70px">${esc(desc)}</textarea>`)}
        <div class="serp" id="serp"><cite>${esc(site().domain)}${esc(bind(p.path).replace(/\//g, ' › ').replace(/^ › $/, ''))}</cite><b>${esc(bind(seo))}</b><p>${esc(bind(desc) || 'Add a description so search results show something useful.')}</p></div></div>
      <div class="ins-g"><div class="ins-gh">Code</div><div class="ins-code"><div>${icon('code', 'sm')}<span><b>templates/${esc(p.tpl)}.json</b><small>The list of sections and their settings. The visual editor and the code stay in sync.</small></span></div><div class="row">${btn('Open in code', { size: 'sm', icon: 'code', act: 'ed-code-tpl' })}</div></div>
        ${p.kind === 'Template' ? `<div class="row">${btn('Create a template variant', { size: 'sm', icon: 'copy', act: 'ed-variant' })}</div>` : ''}</div>`;
  };
  const right = () => { const f = E.sel && find(E.sel); return `<aside class="ed-right"><div class="ed-scroll" id="ed-rs">${f ? inspector(f) : pageSet()}</div></aside>`; };

  /* ---------- code mode ---------- */
  const openFile = (p) => { E.file = p; if (!E.tabs.includes(p)) { E.tabs.push(p); if (E.tabs.length > 6) E.tabs.splice(E.tabs.findIndex((x) => x !== p), 1); } };
  const fileState = (p) => (W.fstate[p] === 'new' ? 'new' : W.fstate[p] === 'custom' ? 'custom' : generated(p) ? 'gen' : 'orig');
  const codeNote = (p) => {
    const s = fileState(p); const th = esc(theme().name);
    if (s === 'orig') return MK.callout(`<b>${th}’s original file.</b> Saving makes your own copy of just this file. Every other file keeps getting ${th} updates.`, 'info', 'info');
    if (s === 'custom') return MK.callout(`<b>Customized.</b> ${p === 'sections/faq.liquid' ? 'Harbor 2.5 also changes this file, so you’ll review both versions when you update.' : 'Harbor updates to this file wait for your review.'} ${btn('Compare with original', { size: 'sm', kind: 'ghost', act: 'cx-diff', data: { p } })}`, 'warn', 'code');
    if (s === 'gen') return MK.callout('<b>The visual editor saves to this file.</b> Edit either one and they stay in sync.', 'info', 'refresh');
    return MK.callout('<b>Your file.</b> It isn’t part of the theme, so theme updates never touch it.', 'ok', 'check');
  };
  const fileInfo = (p) => {
    const [dir, f] = p.split('/'); const tt = Object.entries(T).find(([, y]) => y.file === f);
    const used = tt ? W.pages.filter((x) => x.secs.some((y) => y.t === tt[0])).map((x) => x.title) : [];
    const s = fileState(p);
    return `<div class="ins-h"><span class="ico-tile">${icon('code')}</span><span><b>${esc(f)}</b><small>${esc(dir)} · ${LANGN[lang(p)]}</small></span></div>
      <div class="ins-g"><div class="ins-gh">File</div><dl class="fi-kv"><dt>Source</dt><dd>${{ orig: `${esc(theme().name)} ${theme().ver}`, custom: `Customized from ${esc(theme().name)} ${theme().ver}`, gen: 'Saved by the visual editor', new: 'Yours' }[s]}</dd>${used.length ? `<dt>Used on</dt><dd>${used.map(esc).join(', ')}</dd>` : ''}<dt>History</dt><dd>${s === 'custom' ? '3 saves · last by you, 12 min ago' : s === 'new' ? 'Created by Marcus Bell, Nov 18' : 'No changes'}</dd></dl>
        <div class="row">${s === 'custom' ? btn('Compare', { size: 'sm', act: 'cx-diff', data: { p } }) + btn('Revert to original', { size: 'sm', kind: 'ghost', act: 'cx-revert', data: { p } }) : ''}${s === 'new' ? btn('Delete file', { size: 'sm', kind: 'ghost danger', act: 'cx-del', data: { p } }) : ''}${btn('History', { size: 'sm', kind: 'ghost', icon: 'history', act: 'theme-history' })}</div></div>
      <div class="ins-g"><div class="ins-gh">Theme check<span>${PROB.length}</span></div>${PROB.map(([lv, fp, ln, msg]) => `<button type="button" class="prob ${lv}" data-act="cx-open" data-p="${fp}">${icon(lv === 'warn' ? 'alert' : 'info', 'sm')}<span>${esc(msg)}<code>${fp}:${ln}</code></span></button>`).join('')}</div>
      <div class="ins-g"><div class="ins-gh">Makana objects</div><div class="cheat">${[['tour', 'name, subtitle, url, cover, price_from, duration, rating, next_session'], ['category', 'name, url, image, tours'], ['site', 'name, phone, reviews, menus'], ['cart', 'items, total, item_count']].map(([o, k]) => `<div><code>${o}</code> <span class="muted">${k}</span></div>`).join('')}<p class="notice">Booking components: <code>&lt;makana-calendar&gt;</code>, <code>&lt;makana-book&gt;</code>, <code>&lt;makana-cart&gt;</code>. Server code isn’t allowed; Liquid renders when you publish.</p></div></div>`;
  };
  const codeView = () => {
    const p = E.file; const txt = fileText(p); const n = txt.split('\n').length;
    return `<div class="ed-body cx">
      <aside class="ed-left"><div class="cx-th"><b>Files</b><span class="spacer"></span><button type="button" class="tb" data-act="cx-new" title="New file" aria-label="New file">${icon('plus', 'sm')}</button></div>
        <div class="cx-legend"><span><i class="dot c"></i>Customized</span><span><i class="dot n"></i>Yours</span></div>
        <div class="ed-scroll" id="cx-tree">${W.files.map(([dir, fs]) => `<div class="cx-dir${E.fold[dir] ? ' fold' : ''}"><button type="button" class="cx-dn" data-act="cx-fold" data-d="${dir}">${icon('chevd', 'sm')}${icon('folder', 'sm')}${dir}<span class="muted" style="margin-left:auto;font-weight:500">${fs.length}</span></button>${E.fold[dir] ? '' : fs.map((f) => { const fp = `${dir}/${f}`; const s = W.fstate[fp]; return `<button type="button" class="cx-f${E.file === fp ? ' on' : ''}" data-act="cx-open" data-p="${fp}"><span>${f}</span>${W.drafts[fp] != null ? '<i class="dot d" title="Unsaved"></i>' : s === 'custom' ? '<i class="dot c" title="Customized"></i>' : s === 'new' ? '<i class="dot n" title="Yours"></i>' : ''}</button>`; }).join('')}</div>`).join('')}</div></aside>
      <main class="cx-main">
        <div class="cx-tabs">${E.tabs.map((t) => `<button type="button" class="cx-tab${t === p ? ' on' : ''}${W.drafts[t] != null ? ' dirty' : ''}" data-act="cx-open" data-p="${t}">${esc(t.split('/')[1])}<span class="x" data-act="cx-close" data-p="${t}" aria-label="Close ${esc(t)}">${icon('x', 'sm')}</span></button>`).join('')}</div>
        <div class="cx-mpick"><select class="sel" data-cx-pick aria-label="Open a file">${W.files.map(([dir, fs]) => `<optgroup label="${dir}">${fs.map((f) => `<option value="${dir}/${f}"${`${dir}/${f}` === p ? ' selected' : ''}>${dir}/${f}</option>`).join('')}</optgroup>`).join('')}</select></div>
        <div class="cx-note">${codeNote(p)}</div>
        <div class="cx-ed" id="cx-scroll"><div class="cx-gut" id="cx-gut" aria-hidden="true">${Array.from({ length: n }, (_, i) => i + 1).join('\n')}</div><pre class="cx-code" contenteditable="plaintext-only" spellcheck="false" data-p="${p}" aria-label="Code for ${esc(p)}">${hl(txt, lang(p))}</pre></div>
        <div class="cx-bar"><span>${esc(p)}</span><span>${LANGN[lang(p)]}</span><span id="cx-lines">${n} lines</span><span class="spacer"></span><span>⌘S saves</span>${btn('Save', { size: 'sm', kind: 'primary', act: 'cx-save', disabled: W.drafts[p] == null, cls: 'cx-save' })}</div>
      </main>
      <aside class="ed-right"><div class="ed-scroll" id="cx-info">${fileInfo(p)}</div></aside></div>`;
  };

  /* ---------- route ---------- */
  R.editor = {
    bare: true, param: true, title: 'Website editor',
    render(id) {
      if (id && D.site(id)) E.site = id;
      if (!D.themes.some((t) => t.id === E.theme && t.site === E.site)) E.theme = (D.themes.find((t) => t.site === E.site && t.role === 'live') || D.themes[0]).id;
      if (!W.pages.some((p) => p.id === E.page)) E.page = 'home';
      if (E.sel && !find(E.sel)) E.sel = null;
      const mt = E.mode === 'visual' ? `<nav class="ed-mtabs">${[['sections', 'Sections', 'layers'], ['preview', 'Preview', 'eye'], ['settings', E.sel ? 'Section' : 'Page', 'sliders']].map(([k, l, ic]) => `<button type="button" class="${E.mob === k ? 'on' : ''}" data-act="ed-mtab" data-v="${k}">${icon(ic)}<span>${l}</span></button>`).join('')}</nav>` : '';
      return `<div class="ed" data-mob="${E.mob}" data-mode="${E.mode}">${topBar()}${E.mode === 'code' ? codeView() : `<div class="ed-body">${left()}${canvas()}${right()}</div>`}${mt}</div>`;
    }
  };

  /* ---------- editor actions ---------- */
  const A = MK.A;
  A['ed-sel'] = (el) => {
    const id = el.dataset.id; const fromTree = !!el.closest('.ed-left'); const i = el.dataset.i ?? null;
    if (E.sel === id && !fromTree && i == null) return;
    E.sel = id; E.blk = i;
    if (matchMedia('(max-width: 960px)').matches && fromTree) E.mob = 'settings';
    redraw();
    if (fromTree) toSel();
    if (i != null) setTimeout(() => { const it = document.getElementById('it-' + i); if (it) it.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 40);
  };
  A['ed-desel'] = () => { if (!E.sel) return; E.sel = null; E.blk = null; redraw(); };
  A['ed-hide'] = (el) => { const f = find(el.dataset.id); if (!f) return; snap(`${pg().title} · ${f.x.hide ? 'showed' : 'hid'} ${sname(f.x)}`); f.x.hide = !f.x.hide; MK.closePop(); redraw(); };
  A['ed-move'] = (el) => {
    const f = find(el.dataset.id); if (!f || f.grp !== 'tpl') return; const j = f.i + Number(el.dataset.d);
    if (j < 0 || j >= f.arr.length) { MK.toast(`${sname(f.x)} is already at the ${j < 0 ? 'top' : 'bottom'}`, 'info'); return; }
    snap(`${pg().title} · moved ${sname(f.x)}`); [f.arr[f.i], f.arr[j]] = [f.arr[j], f.arr[f.i]]; E.sel = f.x.id; MK.closePop(); redraw(); toSel();
  };
  A['ed-dup'] = (el) => { const f = find(el.dataset.id); if (!f || f.grp !== 'tpl') return; snap(`${pg().title} · duplicated ${sname(f.x)}`); const c = { ...clone(f.x), id: 's' + (++uid) }; f.arr.splice(f.i + 1, 0, c); E.sel = c.id; MK.closePop(); redraw(); toSel(); MK.toast(`${sname(f.x)} duplicated`, 'copy'); };
  A['ed-del'] = (el) => { const f = find(el.dataset.id); if (!f || f.grp !== 'tpl') return; snap(`${pg().title} · removed ${sname(f.x)}`); f.arr.splice(f.i, 1); if (E.sel === f.x.id) E.sel = null; MK.closePop(); redraw(); MK.toast(`${sname(f.x)} removed · ⌘Z to undo`, 'trash'); };
  A['ed-more'] = (el) => {
    const f = find(el.dataset.id); if (!f) return; const id = f.x.id; const tpl = f.grp === 'tpl';
    const i = (act, ic, l, x = '') => `<button type="button" class="pop-i${x}" data-act="${act}" data-id="${id}"${act === 'ed-move' ? ` data-d="${ic === 'arrowup' ? -1 : 1}"` : ''}>${icon(ic, 'sm')}<span>${l}</span></button>`;
    MK.pop(el, `${tpl ? i('ed-move', 'arrowup', 'Move up') + i('ed-move', 'arrowdown', 'Move down') + i('ed-dup', 'copy', 'Duplicate') : ''}${i('ed-rename', 'edit', 'Rename')}${i('ed-hide', f.x.hide ? 'eye' : 'eyeoff', f.x.hide ? 'Show' : 'Hide')}<div class="pop-sep"></div>${i('ed-code-sec', 'code', custom(f.x) ? 'Edit code' : 'Customize code')}${i('ed-save-sec', 'archive', 'Save as reusable section')}${tpl ? '<div class="pop-sep"></div>' + i('ed-del', 'trash', 'Remove section', ' danger') : ''}`);
  };
  A['ed-rename'] = (el) => { const f = find(el.dataset.id); if (!f) return; MK.modal('Rename section', `${MK.field('Name in the editor', MK.input('rn-n', sname(f.x), { attrs: ' autofocus' }), 'Only your team sees this name.')}`, `${btn('Cancel', { act: 'close' })}${btn('Rename', { kind: 'primary', act: 'ed-rename-go', data: { id: f.x.id } })}`); };
  A['ed-rename-go'] = (el) => { const f = find(el.dataset.id); const v = (document.getElementById('rn-n') || {}).value; if (!f || !v) return; snap(`${pg().title} · renamed ${sname(f.x)}`); f.x.name = v.trim(); MK.closeLayer(); redraw(); };
  A['ed-lt'] = (el) => { E.lt = el.dataset.v; redraw(); };
  A['ed-mode'] = (el) => { E.mode = el.dataset.v; redraw(); };
  A['ed-dev'] = (el) => { E.dev = el.dataset.v; redraw(); };
  A['ed-mtab'] = (el) => { E.mob = el.dataset.v; redraw(); };
  A['ed-exit'] = (el) => { MK.ui['st_' + E.site] = el.dataset.tab || 'design'; location.hash = '#site-' + E.site; };
  A['ed-undo'] = () => { if (!E.undo.length) return; E.redo.push(state()); restore(E.undo.pop()); if (E.sel && !find(E.sel)) E.sel = null; dirty(); redraw(); };
  A['ed-redo'] = () => { if (!E.redo.length) return; E.undo.push(state()); restore(E.redo.pop()); if (E.sel && !find(E.sel)) E.sel = null; dirty(); redraw(); };
  A['ed-segf'] = (el) => { const g = el.closest('[data-f]'); const f = find(E.sel); if (!f || !g) return; snap(`${pg().title} · edited ${sname(f.x)}`); set(f.x.s, g.dataset.f, el.dataset.v); g.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === el)); if (g.dataset.f === 'src' && f.x.t === 'faq') redraw(); else paint(f.x); };
  A['ed-segs'] = (el) => { snap('Styles · ' + el.dataset.k); st()[el.dataset.k] = el.dataset.v; el.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === el)); applyStyles(); };
  A['ed-sch'] = (el) => { const f = find(E.sel); if (!f) return; snap(`${pg().title} · colours of ${sname(f.x)}`); f.x.s.sch = el.dataset.v; el.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === el)); paint(f.x); };
  A['ed-pstatus'] = (el) => { const p = pg(); p.status = el.dataset.v; el.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === el)); E.log.push(`${p.title} · ${el.dataset.v}`); dirty(); if (el.dataset.v === 'Password') MK.toast('Guests need the store password to see this page', 'lock'); };
  A['ed-item-add'] = () => { const f = find(E.sel); if (!f) return; snap(`${pg().title} · edited ${sname(f.x)}`); const t = T[f.x.t]; const it = Object.fromEntries(t.items.f.map(([k, l]) => [k, k === 'a' ? 'Write the answer here.' : k === 'd' ? 'A short detail' : `New ${l.toLowerCase()}`])); if (f.x.t === 'trust') it.ic = 'check'; f.x.s.items.push(it); E.blk = String(f.x.s.items.length - 1); redraw(); };
  A['ed-item-rm'] = (el) => { const f = find(E.sel); if (!f) return; snap(`${pg().title} · edited ${sname(f.x)}`); f.x.s.items.splice(+el.dataset.i, 1); E.blk = null; redraw(); };
  A['ed-item-up'] = (el) => { const f = find(E.sel); if (!f) return; const i = +el.dataset.i; snap(`${pg().title} · edited ${sname(f.x)}`); const a = f.x.s.items; [a[i - 1], a[i]] = [a[i], a[i - 1]]; E.blk = String(i - 1); redraw(); };
  A['ed-img'] = (el) => { E.imgK = el.dataset.k; const f = find(E.sel); const cur = f && f.x.s[E.imgK]; MK.modal('Choose a photo', `<div class="row" style="margin-bottom:12px">${btn('Upload photos', { icon: 'upload', act: 'toast', data: { msg: 'Opens the file picker · JPG, PNG, WebP or HEIC up to 40 MB' } })}${btn('Use the tour’s cover photo', { icon: 'zap', act: 'ed-img-pick', data: { v: sample().scene } })}<span class="muted" style="font-size:12.5px">Large photos are resized and served as WebP automatically.</span></div><div class="grid g4">${Object.entries(SCN).map(([k, l]) => `<button type="button" class="opt${k === cur ? ' on' : ''}" data-act="ed-img-pick" data-v="${k}" style="display:grid;gap:6px;padding:6px;text-align:left"><span class="thumb" style="aspect-ratio:4/3;width:100%">${MK.scene(k)}</span><span style="font-size:12.5px">${l}</span></button>`).join('')}</div>`, btn('Cancel', { act: 'close' }), { wide: true }); };
  A['ed-img-pick'] = (el) => { const f = find(E.sel); if (!f) return; snap(`${pg().title} · new photo in ${sname(f.x)}`); f.x.s[E.imgK || 'scene'] = el.dataset.v; if (!f.x.s.alt || /^(Catamaran|Crew)/.test(f.x.s.alt)) f.x.s.alt = SCN[el.dataset.v]; MK.closeLayer(); redraw(); MK.toast('Photo changed. Check the alt text.', 'image'); };
  A['ed-dyn'] = (el) => {
    E.dynK = el.dataset.k; const p = pg();
    const opts = DYN.filter(([k]) => p.id === 'category' ? !k.startsWith('tour.') : p.kind === 'Template' ? !k.startsWith('category.') : k.startsWith('site.'));
    MK.pop(el, `<div class="pop-sec">${p.kind === 'Template' ? 'Fill in from each page' : 'Insert a value'}</div>${opts.map(([k, g, l]) => `<button type="button" class="pop-i" data-act="ed-dyn-set" data-v="{{ ${k} }}">${icon('zap', 'sm')}<span><b>${g} › ${l}</b><small>${esc(bind(`{{ ${k} }}`)).slice(0, 48)}</small></span></button>`).join('')}${p.kind === 'Template' ? '' : '<p class="notice" style="padding:6px 10px">Tour and category values are available on tour and category templates.</p>'}`);
  };
  A['ed-dyn-set'] = (el) => { const f = find(E.sel); if (!f || !E.dynK) return; snap(`${pg().title} · edited ${sname(f.x)}`); const cur = get(f.x.s, E.dynK); set(f.x.s, E.dynK, pg().kind === 'Template' || !cur ? el.dataset.v : `${cur} ${el.dataset.v}`); redraw(); };
  A['ed-unlink'] = (el) => { const f = find(E.sel); if (!f) return; snap(`${pg().title} · edited ${sname(f.x)}`); set(f.x.s, el.dataset.k, bind(get(f.x.s, el.dataset.k))); redraw(); MK.toast('Disconnected. The text no longer changes per tour.', 'info'); };
  A['ed-theme'] = (el) => MK.pop(el, `<div class="pop-sec">Themes for ${esc(site().domain)}</div>${D.themes.filter((t) => t.site === E.site).map((t) => `<button type="button" class="pop-i" data-act="ed-theme-set" data-id="${t.id}"><span class="ed-sw" style="background:linear-gradient(135deg,${t.c[0]} 55%,${t.c[1]} 55%)"></span><span><b>${esc(t.name)}</b><small>${t.role === 'live' ? 'Live' : 'Draft'} · ${esc(t.from)}</small></span>${t.id === E.theme ? icon('check', 'sm') : ''}</button>`).join('')}<div class="pop-sep"></div><a class="pop-i" href="#site-${E.site}" data-act="ed-exit">${icon('palette', 'sm')}<span>Theme library</span></a>`);
  A['ed-theme-set'] = (el) => { E.theme = el.dataset.id; E.undo = []; E.redo = []; MK.closePop(); redraw(); MK.toast(`Editing ${esc(theme().name)}${theme().role === 'live' ? '' : ' · the live site doesn’t change until you publish it'}`, 'palette'); };
  A['ed-page'] = (el) => {
    const grp = (kind, label) => { const l = W.pages.filter((p) => p.kind === kind); return l.length ? `<div class="pop-sec">${label}</div>${l.map((p) => `<button type="button" class="pop-i" data-act="ed-page-set" data-id="${p.id}">${icon(kind === 'Template' ? 'layers' : kind === 'System' ? 'lock' : 'doc', 'sm')}<span><b>${esc(p.title)}</b><small>${esc(p.path.replace(/\{\{\s*\w+\.slug\s*\}\}/, '…'))}${p.status === 'Draft' ? ' · Draft' : ''}</small></span>${p.id === E.page ? icon('check', 'sm') : ''}</button>`).join('')}` : ''; };
    MK.pop(el, `${grp('Page', 'Pages')}${grp('Template', 'Templates')}${grp('System', 'System pages')}<div class="pop-sep"></div><button type="button" class="pop-i" data-act="page-new">${icon('plus', 'sm')}<span>New page</span></button><a class="pop-i" href="#site-${E.site}" data-act="ed-exit" data-tab="pages">${icon('list', 'sm')}<span>Manage pages and menus</span></a>`);
  };
  A['ed-page-set'] = (el) => { E.page = el.dataset.id; E.sel = null; E.blk = null; MK.closePop(); MK.render(); const cv = document.getElementById('ed-cv'); if (cv) cv.scrollTop = 0; };
  A['ed-add'] = () => {
    E.libQ = '';
    const cats = ['All', 'Banners', 'Tours', 'Tour pages', 'Social proof', 'Content', 'Forms', 'Your sections', 'Apps and code'];
    MK.modal('Add a section', `<div class="lib"><nav class="lib-nav">${cats.map((c) => `<button type="button" class="${E.libCat === c ? 'on' : ''}" data-act="ed-lib-cat" data-c="${c}">${c}<span>${libItems(c, '').length}</span></button>`).join('')}</nav>
      <div class="lib-main"><div class="search">${icon('search', 'sm')}<input class="in" id="lib-q" placeholder="Search sections" autocomplete="off"></div><div class="lib-grid" id="lib-grid">${libGrid()}</div></div></div>`,
    `<span class="notice" style="margin-right:auto">${E.sel && grpOf(E.sel) === 'tpl' ? `Adds below ${esc(sname(find(E.sel).x))}` : 'Adds at the end of the page'}</span>${btn('Upload a section file', { icon: 'upload', act: 'cx-new' })}${btn('Cancel', { act: 'close' })}`, { wide: true });
  };
  const libItems = (cat, q) => {
    const base = Object.entries(T).filter(([, t]) => t.cat).map(([k, t]) => ({ k, n: t.n, d: t.desc, c: t.cat, t: k, s: {} }));
    const mine = W.lib.map((l, i) => ({ k: 'lib' + i, n: l.n, d: `Saved by ${l.by} · used on ${l.used} page${l.used === 1 ? '' : 's'}`, c: 'Your sections', t: l.t, s: l.s, li: i }));
    return [...base, ...mine].filter((x) => (cat === 'All' || x.c === cat) && (!q || (x.n + ' ' + x.d).toLowerCase().includes(q.toLowerCase())));
  };
  const thumb = (t, s) => { const d = { pt: 48, pbm: 48, sch: 'light', ...T[t].d, ...s }; return `<div class="lib-th"><div class="${sbCls(st())}" style="${vars()}"><section class="sb-s" data-sch="${d.sch}" style="--pt:${d.pt}px;--pbm:${d.pbm}px"><div class="sb-in">${T[t].r(d)}</div></section></div></div>`; };
  const libGrid = () => { const l = libItems(E.libQ ? 'All' : E.libCat, E.libQ); return l.length ? l.map((x) => `<button type="button" class="lib-c" data-act="ed-lib-add" data-t="${x.t}"${x.li != null ? ` data-li="${x.li}"` : ''}>${thumb(x.t, x.s)}<b>${esc(x.n)}</b><span>${esc(x.d)}</span></button>`).join('') : `<p class="muted" style="grid-column:1/-1;padding:30px;text-align:center">No sections match “${esc(E.libQ)}”. Developers can add any section in Code.</p>`; };
  A['ed-lib-cat'] = (el) => { E.libCat = el.dataset.c; el.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === el)); const g = document.getElementById('lib-grid'); if (g) g.innerHTML = libGrid(); };
  A['ed-lib-add'] = (el) => {
    const L = el.dataset.li != null ? W.lib[+el.dataset.li] : null; const t = el.dataset.t;
    const x = S(t, L ? L.s : {}, L ? { name: L.n } : {});
    snap(`${pg().title} · added ${sname(x)}`);
    const arr = pg().secs; const at = E.sel ? arr.findIndex((y) => y.id === E.sel) : -1;
    arr.splice(at >= 0 ? at + 1 : arr.length, 0, x); E.sel = x.id; E.blk = null;
    MK.closeLayer(); redraw(); toSel(); MK.toast(`${esc(sname(x))} added`, 'plus');
  };
  A['ed-code-sec'] = (el) => { const f = find(el.dataset.id || E.sel); if (!f) return; MK.closePop(); E.mode = 'code'; openFile('sections/' + T[f.x.t].file); redraw(); };
  A['ed-code-tpl'] = () => { E.mode = 'code'; openFile(`templates/${pg().tpl}.json`); redraw(); };
  A['ed-reset'] = (el) => { const p = el.dataset.p; MK.confirm(`Reset ${esc(p.split('/')[1])}?`, `<p>Your changes to this file are removed and it goes back to ${esc(theme().name)} ${theme().ver}. Settings you picked in the visual editor stay.</p>`, 'Reset to original', () => { delete W.fsaved[p]; delete W.drafts[p]; delete W.fstate[p]; E.log.push(`Code · reset ${p}`); dirty(); redraw(); MK.toast(`${esc(p)} reset to the original`, 'undo'); }, { danger: true }); };
  A['ed-save-sec'] = (el) => { const f = find(el.dataset.id); if (!f) return; MK.closePop(); MK.modal('Save as a reusable section', `${MK.field('Name', MK.input('ss-n', sname(f.x) === T[f.x.t].n ? `${sname(f.x)} · ${pg().title}` : sname(f.x), { attrs: ' autofocus' }))}${MK.check('Available in every theme on this site', true)}<p class="notice">It appears under <b>Your sections</b> when you add a section. Later edits to the saved copy don’t change pages that already use it.</p>`, `${btn('Cancel', { act: 'close' })}${btn('Save section', { kind: 'primary', act: 'ed-save-sec-go', data: { id: f.x.id } })}`); };
  A['ed-save-sec-go'] = (el) => { const f = find(el.dataset.id); if (!f) return; const n = ((document.getElementById('ss-n') || {}).value || sname(f.x)).trim(); W.lib.push({ n, t: f.x.t, s: clone(f.x.s), used: 1, by: D.me.name }); MK.closeLayer(); MK.toast(`Saved “${esc(n)}” to Your sections`, 'archive'); };
  A['ed-variant'] = () => { const p = pg(); MK.modal('New template variant', `<p style="margin-bottom:12px">Starts as a copy of <b>${esc(p.title)}</b>. Change its layout, then pick it on the tours that should use it.</p>${MK.field('Name', MK.input('tv-n', '', { ph: 'e.g. Night tours', attrs: ' autofocus' }), `Saved as templates/${p.tpl.split('.')[0]}.<name>.json`)}`, `${btn('Cancel', { act: 'close' })}${btn('Create template', { kind: 'primary', act: 'ed-variant-go' })}`); };
  A['ed-variant-go'] = () => {
    const p = pg(); const n = ((document.getElementById('tv-n') || {}).value || 'Variant').trim(); const base = p.tpl.split('.')[0];
    const v = { id: 'v' + (++uid), title: `${p.title.split(' · ')[0]} · ${n}`, path: p.path, tpl: `${base}.${slugify(n)}`, kind: 'Template', n: 0, secs: p.secs.map((x) => ({ ...clone(x), id: 's' + (++uid) })) };
    W.pages.splice(W.pages.indexOf(p) + 1, 0, v); addFile('templates', `${v.tpl}.json`, 'new'); E.page = v.id; E.sel = null; E.log.push(`New template · ${v.title}`); dirty();
    MK.closeLayer(); redraw(); MK.toast('Template created. Assign it on each tour’s Pages & SEO tab.', 'layers');
  };
  A['ed-preview'] = () => {
    const th = theme(); const url = `https://preview.makana.marketing/${E.site === 'main' ? 'kai-ocean' : E.site}/${th.id}-${(E.undo.length + 4096).toString(16)}`;
    MK.modal(`Preview ${esc(th.name)}`, `<div class="row" style="gap:18px;align-items:flex-start;flex-wrap:nowrap"><div style="width:120px;flex:none">${MK.qr(url)}</div><div class="stack sm"><p>Anyone with this link sees the draft, including changes you haven’t published. It stops working after 7 days.</p><div class="copy-box" data-copy="${url}" style="display:flex;gap:6px;align-items:center"><code style="flex:1">${url}</code><button class="btn ghost sm" type="button" data-act="copy" aria-label="Copy link">${icon('copy', 'sm')}</button></div>${MK.check('Show a “Preview” bar on the page', true)}${MK.check('Ask for a password', false)}<p class="notice">Scan the code to check it on your phone.</p></div></div>`, `${btn('Close', { act: 'close' })}${btn('Open preview', { kind: 'primary', icon: 'out', act: 'done', data: { msg: 'Opens the draft in a new tab' } })}`);
  };
  A['ed-publish'] = () => {
    const th = theme(); const lv = D.themes.find((t) => t.site === E.site && t.role === 'live'); const ch = [...new Set(E.log)].reverse();
    const list = ch.length ? ch : ['Home · new hero photo', 'About us · edited Rich text', 'Styles · button corners'];
    MK.modal(th.role === 'live' ? `Publish to ${esc(site().domain)}` : `Publish ${esc(th.name)}`, `${th.role !== 'live' ? MK.callout(`<b>${esc(th.name)}</b> becomes the live theme. ${esc(lv ? lv.name : 'The current theme')} stays in your theme library, so you can switch back in one click.`, 'warn', 'alert') : ''}
      <div class="field"><label>${list.length} change${list.length === 1 ? '' : 's'} since the last publish</label><ul class="chg">${list.slice(0, 10).map((c) => `<li>${esc(c)}</li>`).join('')}${list.length > 10 ? `<li class="muted">and ${list.length - 10} more</li>` : ''}</ul></div>
      <div class="field"><label>When</label>${MK.mseg('pub-when', [['now', 'Now'], ['later', 'Schedule']], 'now')}</div>
      <div id="pub-at" class="fgrid" hidden>${MK.field('Date', MK.input('pa-d', MK.addDays(MK.today, 1).toISOString().slice(0, 10), { type: 'date' }))}${MK.field('Time', MK.input('pa-t', '06:00', { type: 'time' }))}</div>
      ${MK.field('Note for the deploy history', MK.input('pub-n', '', { ph: 'e.g. Holiday banner and new FAQ' }))}`,
    `${btn('Cancel', { act: 'close' })}${btn('Publish', { kind: 'primary', icon: 'rocket', act: 'ed-publish-go' })}`);
  };
  A['ed-publish-go'] = () => {
    const w = document.querySelector('[data-name="pub-when"]'); const later = w && w.dataset.v === 'later';
    MK.closeLayer();
    const th = theme();
    if (th.role !== 'live') { D.themes.forEach((t) => { if (t.site === E.site && t.role === 'live') { t.role = 'draft'; t.edited = 'Unpublished just now'; } }); th.role = 'live'; th.edited = 'Published just now'; }
    E.log = []; E.status = 'All changes published'; site().pending = 0;
    if (later) { MK.toast('Scheduled for tomorrow at 6:00 AM. You can keep editing.', 'clock'); return; }
    if (document.querySelector('.ed')) MK.render();
    MK.A.deploy();
  };

  /* ---------- code actions ---------- */
  A['cx-open'] = (el) => { if (E.mode !== 'code') E.mode = 'code'; openFile(el.dataset.p); redraw(); };
  A['cx-close'] = (el, e) => {
    e && e.stopPropagation(); const p = el.dataset.p;
    const go = () => { delete W.drafts[p]; E.tabs = E.tabs.filter((t) => t !== p); if (E.file === p) E.file = E.tabs[E.tabs.length - 1] || 'layout/theme.liquid'; if (!E.tabs.length) E.tabs = [E.file]; redraw(); };
    if (W.drafts[p] != null) MK.confirm(`Close ${esc(p.split('/')[1])}?`, '<p>You have changes that aren’t saved. Closing the tab throws them away.</p>', 'Discard changes', go, { danger: true }); else go();
  };
  A['cx-fold'] = (el) => { E.fold[el.dataset.d] = !E.fold[el.dataset.d]; redraw(); };
  A['cx-save'] = () => {
    const p = E.file; const d = W.drafts[p];
    if (d == null) { MK.toast('Nothing new to save', 'check'); return; }
    const tp = /^templates\/(.+)\.json$/.exec(p);
    if (tp || p === 'config/settings_data.json') {
      let o; try { o = JSON.parse(d); } catch (err) { MK.toast(`Not saved. ${esc(err.message)}`, 'alert'); return; }
      snap(`Code · ${p}`);
      if (tp) {
        const page = W.pages.find((x) => x.tpl === tp[1]);
        if (page && o && o.sections && Array.isArray(o.order)) {
          page.secs = o.order.map((key) => {
            const def = o.sections[key]; if (!def) return null;
            const t = Object.keys(T).find((k) => T[k].file === `${def.type}.liquid`); if (!t) return null;
            const old = page.secs.find((x) => tplKey(x) === key);
            const x = old ? { ...old, t } : S(t);
            x.s = { ...x.s, ...(def.settings || {}) }; if (def.blocks) x.s.items = def.blocks.map((b) => b.settings || {});
            x.hide = !!def.disabled; return x;
          }).filter(Boolean);
        }
      } else { const c = o.current || {}; SMAP.forEach(([k, path]) => { const v = get(c, path); if (v != null) st()[k] = v; }); }
    } else if (p === 'assets/custom.css') { snap('Code · assets/custom.css'); st().css = d; }
    else { const first = !W.fstate[p]; W.fsaved[p] = d; if (first && d !== orig(p)) W.fstate[p] = 'custom'; E.log.push(`Code · ${p}`); dirty(); delete W.drafts[p]; redraw(); MK.toast(first ? `Saved. ${esc(p.split('/')[1])} is now customized in ${esc(theme().name)}.` : `Saved ${esc(p)}`, 'check'); return; }
    delete W.drafts[p]; redraw(); MK.toast(`Saved ${esc(p)} · the visual editor is up to date`, 'check');
  };
  const diff = (a, b) => {
    const A1 = a.split('\n'); const B1 = b.split('\n'); const n = A1.length; const m = B1.length;
    const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A1[i] === B1[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const out = []; let i = 0; let j = 0;
    while (i < n && j < m) { if (A1[i] === B1[j]) { out.push([' ', A1[i]]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) out.push(['-', A1[i++]]); else out.push(['+', B1[j++]]); }
    while (i < n) out.push(['-', A1[i++]]); while (j < m) out.push(['+', B1[j++]]);
    return out;
  };
  A['cx-diff'] = (el) => {
    const p = el.dataset.p || E.file; const d = diff(orig(p), fileText(p));
    const add = d.filter((x) => x[0] === '+').length; const del = d.filter((x) => x[0] === '-').length;
    const rows = []; let run = [];
    const flush = () => { if (run.length > 6) { rows.push(...run.slice(0, 2), ['s', `${run.length - 4} unchanged lines`], ...run.slice(-2)); } else rows.push(...run); run = []; };
    d.forEach((x) => { if (x[0] === ' ') run.push(x); else { flush(); rows.push(x); } }); flush();
    MK.modal(`${esc(p.split('/')[1])} · your changes`, `<p class="muted" style="margin-bottom:10px">Compared with ${esc(theme().name)} ${theme().ver} · <b style="color:var(--ok)">+${add}</b> <b style="color:var(--danger)">−${del}</b></p>${add + del ? `<div class="diff">${rows.map(([k, l]) => (k === 's' ? `<div class="s">${l}</div>` : `<div class="${k === '+' ? 'a' : k === '-' ? 'd' : ''}">${k} ${esc(l)}</div>`)).join('')}</div>` : '<p>No differences. This file is the original.</p>'}`, `${btn('Close', { act: 'close' })}${add + del && fileState(p) === 'custom' ? btn('Revert to original', { kind: 'ghost danger', act: 'cx-revert', data: { p } }) : ''}`, { wide: true });
  };
  A['cx-revert'] = (el) => A['ed-reset'](el);
  A['cx-del'] = (el) => { const p = el.dataset.p; MK.confirm(`Delete ${esc(p)}?`, '<p>Sections that use this file stop showing on your pages. You can restore it from the theme history for 90 days.</p>', 'Delete file', () => { const [dir, f] = p.split('/'); const g = W.files.find((x) => x[0] === dir); if (g) g[1] = g[1].filter((y) => y !== f); delete W.fstate[p]; delete W.fsaved[p]; E.tabs = E.tabs.filter((t) => t !== p); E.file = E.tabs[0] || 'layout/theme.liquid'; if (!E.tabs.length) E.tabs = [E.file]; redraw(); MK.toast(`${esc(p)} deleted`, 'trash'); }, { danger: true }); };
  const NEWT = [['section', 'Section', 'sections', '.liquid', 'Can be added from the visual editor', 'layout'], ['block', 'Block', 'blocks', '.liquid', 'A piece used inside sections', 'grid'], ['snippet', 'Snippet', 'snippets', '.liquid', 'Reusable markup you render anywhere', 'code'], ['template', 'Template', 'templates', '.json', 'A layout for a page or tour', 'layers'], ['asset', 'Asset', 'assets', '.css', 'CSS, JavaScript or images', 'image'], ['locale', 'Translation', 'locales', '.json', 'Text in another language', 'globe']];
  A['cx-new'] = () => MK.modal('New theme file', `<div class="field"><label>Type</label><div class="grid g3" id="nf-types">${NEWT.map(([k, l, , , d, ic], i) => `<label class="opt${i ? '' : ' on'}"><input type="radio" name="nf" value="${k}"${i ? '' : ' checked'} hidden>${icon(ic)}<div><b>${l}</b><span>${d}</span></div></label>`).join('')}</div></div>
    ${MK.field('Name', `<div class="affix"><span id="nf-dir">sections/</span><input class="in" id="nf-n" placeholder="tide-chart" autocomplete="off"><span class="after" id="nf-ext">.liquid</span></div>`, 'Lowercase letters, numbers and dashes.')}
    <p class="notice">Or upload files: drag a folder onto the file list, or push with <code>makana theme push</code>.</p>`, `${btn('Cancel', { act: 'close' })}${btn('Create file', { kind: 'primary', act: 'cx-new-go' })}`, { wide: true });
  A['cx-new-go'] = () => {
    const k = (document.querySelector('input[name=nf]:checked') || {}).value || 'section'; const t = NEWT.find((x) => x[0] === k);
    const nm = slugify((document.getElementById('nf-n') || {}).value || '') || 'untitled'; const f = nm + t[3]; const p = `${t[2]}/${f}`;
    if (W.files.some(([dir, fs]) => dir === t[2] && fs.includes(f))) { MK.toast(`${esc(p)} already exists`, 'alert'); return; }
    const title = nm.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
    addFile(t[2], f, 'new');
    W.fsaved[p] = k === 'section' ? `{%- comment -%} ${title} · your section {%- endcomment -%}
<section class="${nm} color-{{ section.settings.color_scheme }}">
  <div class="page-width">
    <h2>{{ section.settings.heading | escape }}</h2>
  </div>
</section>

{% schema %}
{
  "name": "${title}",
  "settings": [
    { "type": "text", "id": "heading", "label": "Heading", "default": "${title}" },
    { "type": "color_scheme", "id": "color_scheme", "label": "Colour scheme", "default": "light" }
  ],
  "presets": [{ "name": "${title}" }]
}
{% endschema %}` : k === 'template' ? '{\n  "sections": {},\n  "order": []\n}' : t[3] === '.json' ? '{\n}' : t[3] === '.css' ? `/* ${f} */\n` : `{%- comment -%} ${title} {%- endcomment -%}\n`;
    if (k === 'section') W.lib.push({ n: title, t: 'code', s: { code: `<div style="padding:28px;border:1px dashed #9bb;border-radius:12px;text-align:center"><b>${title}</b><br>Your new section. Edit sections/${f} to build it.</div>` }, used: 0, by: D.me.name });
    MK.closeLayer(); E.mode = 'code'; openFile(p); if (location.hash.startsWith('#editor-')) redraw(); else MK.go('#editor-' + E.site);
    MK.toast(`Created ${esc(p)}${k === 'section' ? ' · it shows under Your sections' : ''}`, 'plus');
  };

  /* ---------- menus ---------- */
  const menuRows = () => E.menuDraft.map((m, i) => `<div class="menu-r${m.sub ? ' sub' : ''}">${icon(m.sub ? 'chevr' : 'grip', 'sm')}<input class="in" data-mi="${i}" data-mk="l" value="${esc(m.l)}" aria-label="Label"><input class="in" data-mi="${i}" data-mk="u" value="${esc(m.u)}" aria-label="Link" style="flex:1.3"><button type="button" class="tb" data-act="menu-ind" data-i="${i}" title="${m.sub ? 'Move out of the dropdown' : 'Put in the dropdown above'}" aria-label="${m.sub ? 'Outdent' : 'Indent'}"${i ? '' : ' disabled'}>${icon(m.sub ? 'chevl' : 'chevr', 'sm')}</button><button type="button" class="tb" data-act="menu-up" data-i="${i}" title="Move up" aria-label="Move up"${i ? '' : ' disabled'}>${icon('arrowup', 'sm')}</button><button type="button" class="tb" data-act="menu-rm" data-i="${i}" title="Remove" aria-label="Remove">${icon('trash', 'sm')}</button></div>`).join('');
  const menuPaint = () => { const el = document.getElementById('menu-list'); if (el) el.innerHTML = menuRows(); };
  A['menu-edit'] = (el) => { E.menuW = (el && el.dataset.m) || 'main'; E.menuDraft = clone(E.menuW === 'footer' ? W.fmenu : W.menu); MK.modal(E.menuW === 'footer' ? 'Footer menu' : 'Main menu', `<div class="row" style="margin-bottom:10px">${MK.mseg('menu-w', [['main', 'Main menu'], ['footer', 'Footer menu']], E.menuW)}</div><div id="menu-list">${menuRows()}</div><div class="row" style="margin-top:8px">${btn('Add link', { size: 'sm', icon: 'plus', act: 'menu-add' })}${btn('Add a tour or category', { size: 'sm', kind: 'ghost', icon: 'compass', act: 'menu-add', data: { u: '/tours/turtle-canyon-snorkel', l: 'Turtle Canyon Snorkel' } })}</div><p class="notice" style="margin-top:10px">Indented links show in a dropdown under the link above. Tour and category links update when their address changes.</p>`, `${btn('Cancel', { act: 'close' })}${btn('Save menu', { kind: 'primary', act: 'menu-save' })}`, { wide: true }); };
  A['menu-add'] = (el) => { E.menuDraft.push({ l: (el && el.dataset.l) || 'New link', u: (el && el.dataset.u) || '/' }); menuPaint(); };
  A['menu-rm'] = (el) => { E.menuDraft.splice(+el.dataset.i, 1); if (E.menuDraft[0]) E.menuDraft[0].sub = false; menuPaint(); };
  A['menu-ind'] = (el) => { const m = E.menuDraft[+el.dataset.i]; if (m) m.sub = !m.sub; menuPaint(); };
  A['menu-up'] = (el) => { const i = +el.dataset.i; const a = E.menuDraft; if (i > 0) { [a[i - 1], a[i]] = [a[i], a[i - 1]]; if (a[0]) a[0].sub = false; } menuPaint(); };
  A['menu-save'] = () => { snap(`Menus · ${E.menuW === 'footer' ? 'footer' : 'main'} menu`); if (E.menuW === 'footer') W.fmenu = clone(E.menuDraft); else W.menu = clone(E.menuDraft); MK.closeLayer(); if (document.querySelector('.ed')) redraw(); else MK.render(); MK.toast('Menu saved · publish to update the live site', 'check'); };

  /* ---------- pages (used by the site's Pages tab and the editor) ---------- */
  const curSite = () => { const m = /^#(?:site|editor)-(\w+)/.exec(location.hash); if (m && D.site(m[1])) E.site = m[1]; return E.site; };
  A['page-new'] = () => {
    curSite(); MK.closePop();
    MK.modal('New page', `<div class="fgrid">${MK.field('Page title', MK.input('pg-t', '', { ph: 'e.g. Private events', attrs: ' autofocus' }), '', 'full')}${MK.field('Address', `<div class="affix"><span>${esc(site().domain)}/</span>${MK.input('pg-u', '', { ph: 'private-events' })}</div>`, '', 'full')}</div>
      <div class="field"><label>Start from</label><div class="grid g3" id="pg-types">${Object.entries(PRE).map(([k, [l, ic, d]], i) => `<label class="opt${i === 1 ? ' on' : ''}" style="display:grid;gap:4px"><input type="radio" name="pgt" value="${k}"${i === 1 ? ' checked' : ''} hidden>${icon(ic)}<b>${l}</b><span>${d}</span></label>`).join('')}</div></div>
      ${MK.toggleRow('pg-n', 'Add to the main menu', 'At the end, after Gift cards', true)}`, `${btn('Cancel', { act: 'close' })}${btn('Create and edit', { kind: 'primary', act: 'page-create' })}`, { wide: true });
  };
  A['page-create'] = () => {
    const t = ((document.getElementById('pg-t') || {}).value || '').trim() || 'Untitled page';
    let slug = slugify((document.getElementById('pg-u') || {}).value || '') || slugify(t) || 'page';
    while (W.pages.some((p) => p.path === '/' + slug)) slug += '-2';
    const k = (document.querySelector('input[name=pgt]:checked') || {}).value || 'landing';
    const p = { id: 'p' + (++uid), title: t, path: '/' + slug, tpl: 'page.' + slug, kind: 'Page', status: 'Draft', secs: PRE[k][3](t) };
    W.pages.splice(W.pages.findIndex((x) => x.kind !== 'Page' && x.id !== 'home' && x.kind !== 'Template') , 0, p);
    addFile('templates', `page.${slug}.json`, 'new');
    if ((document.getElementById('pg-n') || {}).checked) W.menu.push({ l: t, u: '/' + slug });
    MK.closeLayer(); E.page = p.id; E.sel = null; E.mode = 'visual'; E.log.push(`New page · ${t}`); dirty();
    const h = '#editor-' + E.site; if (location.hash === h) redraw(); else location.hash = h;
    MK.toast(`Draft page “${esc(t)}” created. Guests can’t see it until you publish it.`, 'check');
  };
  A['page-design'] = (el) => { curSite(); E.page = el.dataset.id; E.sel = null; E.mode = 'visual'; MK.closeLayer(); MK.go('#editor-' + E.site); };
  const policy = { 'policy-c': ['Cancellation policy', '/policies/cancellation'], 'policy-p': ['Privacy policy', '/policies/privacy'], checkout: ['Checkout', '/checkout'] };
  A['page-edit'] = (el) => {
    const id = el.dataset.id; const p = W.pages.find((x) => x.id === id);
    if (!p) { const [n, u] = policy[id] || ['Page', '/']; MK.drawer(esc(n), `${MK.callout(id === 'checkout' ? 'Checkout is Makana’s secure payment page. It uses your theme’s colours, fonts and logo, and can’t be edited in code so payments stay PCI compliant.' : `The wording comes from <a href="#policies" style="text-decoration:underline">Settings → Policies</a>, and each tour can override it. The page layout uses <b>templates/policy.json</b>.`, 'info', id === 'checkout' ? 'lock' : 'doc')}<div class="fgrid" style="margin-top:14px">${MK.field('Address', MK.input('', u, { ro: true }), '', 'full')}${MK.field('SEO title', MK.input('', `${n} | Kai Ocean Adventures`), '', 'full')}</div>`, `<span class="spacer"></span>${btn('Close', { act: 'close' })}`); return; }
    const dyn = p.kind === 'Template';
    MK.drawer(esc(p.title), `${dyn ? MK.callout(`One layout for ${p.n} ${p.id === 'category' ? 'categories' : p.n === 1 ? 'tour' : 'tours'}. Names, photos, prices and FAQs come from each ${p.id === 'category' ? 'category' : 'tour'}.`, 'info', 'refresh') : ''}
      <div class="fgrid" style="margin-top:${dyn ? 14 : 0}px">${p.kind === 'Page' ? MK.field('Title', MK.input('pe-t', p.title), '', 'full') + MK.field('Address', `<div class="affix"><span>${esc(D.site(E.site).domain)}</span>${MK.input('pe-u', p.path)}</div>`, 'Changing it adds a 301 redirect from the old address.', 'full') : MK.field('Address', MK.input('', p.path, { ro: true }), '', 'full')}
        ${MK.field('SEO title', MK.input('pe-s', p.seo || `${dyn ? '{{ tour.name }}' : p.title} | Kai Ocean Adventures`), '', 'full')}${MK.field('Meta description', MK.ta('pe-d', p.desc || '', { h: 70, ph: 'One or two sentences for search results' }), '', 'full')}
        ${p.kind === 'Page' ? MK.field('Visibility', MK.select('pe-v', ['Published', 'Draft', 'Password'], p.status || 'Published')) : ''}${MK.field('Social image', MK.select('pe-i', ['First photo on the page', 'Upload…'], 'First photo on the page'))}</div>
      <div class="field" style="margin-top:14px"><label>Sections · templates/${esc(p.tpl)}.json</label><div class="pe-secs">${p.secs.map((x) => `<span>${icon(T[x.t].ic, 'sm')}${esc(sname(x))}${x.hide ? ' <i class="muted">hidden</i>' : ''}</span>`).join('')}</div></div>`,
    `${p.kind === 'Page' && p.id !== 'home' ? btn('Delete', { kind: 'ghost danger', act: 'page-del', data: { id } }) : ''}<span class="spacer"></span>${btn('Edit design', { icon: 'palette', act: 'page-design', data: { id } })}${btn('Save', { kind: 'primary', act: 'page-save', data: { id } })}`);
  };
  A['page-save'] = (el) => {
    const p = W.pages.find((x) => x.id === el.dataset.id); if (!p) return; const v = (i) => (document.getElementById(i) || {}).value;
    if (v('pe-t')) p.title = v('pe-t'); if (v('pe-u')) p.path = v('pe-u').startsWith('/') ? v('pe-u') : '/' + v('pe-u'); if (v('pe-s')) p.seo = v('pe-s'); if (v('pe-d') != null) p.desc = v('pe-d'); if (v('pe-v')) p.status = v('pe-v');
    MK.closeLayer(); MK.render(); MK.toast('Page saved · publish to update the live site', 'check');
  };
  A['page-del'] = (el) => { const p = W.pages.find((x) => x.id === el.dataset.id); if (!p) return; MK.confirm(`Delete “${esc(p.title)}”?`, `<p>The page and its sections are removed. Visitors to <b>${esc(p.path)}</b> are redirected to your home page.</p>`, 'Delete page', () => { W.pages = W.pages.filter((x) => x !== p); W.menu = W.menu.filter((m) => m.u !== p.path); if (E.page === p.id) E.page = 'home'; MK.render(); MK.toast(`Deleted · ${esc(p.path)} now redirects to /`, 'trash'); }, { danger: true }); };
  A['redirect-add'] = () => MK.modal('Add a redirect', `<div class="fgrid">${MK.field('Old address', MK.input('rd-a', '', { ph: '/old-page' }))}${MK.field('Send visitors to', MK.input('rd-b', '', { ph: '/tours/turtle-canyon-snorkel' }))}</div><p class="notice">Permanent (301), so search engines move the old page’s ranking to the new one.</p>`, `${btn('Cancel', { act: 'close' })}${btn('Add redirect', { kind: 'primary', act: 'done', data: { msg: 'Redirect added · live on the next publish' } })}`);

  MK.sitePages = (s) => {
    curSite();
    const rows = [...W.pages.map((p) => [p.id, p.path.replace(/\{\{\s*\w+\.slug\s*\}\}/, '{slug}'), p.kind === 'Template' ? `${p.title}${p.n ? ` (${p.n})` : ''}` : p.title, p.kind, `templates/${p.tpl}.json`, p.status || 'Published']), ['policy-c', '/policies/cancellation', 'Cancellation policy', 'Policy', 'templates/policy.json', 'Changed'], ['policy-p', '/policies/privacy', 'Privacy policy', 'Policy', 'templates/policy.json', 'Published'], ['checkout', '/checkout', 'Checkout', 'System', 'Makana checkout', 'Published']];
    const mcount = (l) => `${l.filter((m) => !m.sub).length} links · ${l.filter((m) => m.sub).length} in dropdowns`;
    return `<div class="grid g-main"><section class="card"><div class="card-h"><h2>Pages</h2><span class="spacer"></span>${btn('New page', { size: 'sm', kind: 'primary', icon: 'plus', act: 'page-new' })}</div><div class="card-b flush">${MK.table([
      { l: 'Page', f: (r) => `<b>${esc(r[2])}</b><span class="sub"><code>${esc(r[1])}</code></span>`, s: (r) => r[2] },
      { l: 'Type', f: (r) => (r[3] === 'Template' ? `<span class="tag">${icon('refresh', 'sm')} Template</span>` : r[3]), s: (r) => r[3] },
      { l: 'Layout file', f: (r) => `<code>${esc(r[4])}</code>`, s: (r) => r[4] },
      { l: 'Status', f: (r) => pill(r[5], { Published: 'ok', Changed: 'warn', Draft: 'mute', Password: 'mute' }[r[5]]), s: (r) => r[5] },
      { l: '', r: 1, ns: 1, f: (r) => (r[3] === 'Policy' || r[0] === 'checkout' ? '' : btn('Edit design', { size: 'sm', act: 'page-design', data: { id: r[0] } })) }], rows, { id: 'site-pages', act: (r) => ['page-edit', r[0]] })}</div></section>
      <div class="stack">
        ${MK.card('Menus', `${[['main', 'Main menu', W.menu], ['footer', 'Footer menu', W.fmenu]].map(([k, l, list]) => `<div class="list-row">${icon('menu')}<span class="grow"><b>${l}</b><span class="sub" style="display:block">${mcount(list)}</span></span>${btn('Edit', { size: 'sm', act: 'menu-edit', data: { m: k } })}</div>`).join('')}`, { flush: true })}
        ${MK.card('URL structure', `<div class="stack sm">${MK.field('Tour pages', `<div class="affix"><span>/</span>${MK.input('u1', 'tours')}<span class="after">/{tour-slug}</span></div>`)}${MK.field('Category pages', `<div class="affix"><span>/</span>${MK.input('u2', 'activities')}<span class="after">/{category-slug}</span></div>`)}${MK.field('Other languages', MK.select('u3', ['Prefix: /ja/tours/…', 'Subdomain: ja.example.com'], 'Prefix: /ja/tours/…'))}</div>`, { foot: '<span class="muted" style="font-size:12.5px">Changes add 301 redirects for every old address.</span>' })}
        ${MK.card('Redirects', `${[['/sunset-cruise', '/tours/sunset-sail-mai-tai-cruise'], ['/whales', '/activities/whale-watching'], ['/book', '/tours']].map(([a, b]) => `<div class="row" style="flex-wrap:nowrap;font-size:13px;padding:4px 0"><code>${a}</code>${icon('chevr', 'sm')}<code style="overflow:hidden;text-overflow:ellipsis">${b}</code></div>`).join('')}<div style="margin-top:8px">${btn('Add redirect', { size: 'sm', icon: 'plus', act: 'redirect-add' })}</div>`)}
        ${MK.callout('<b>Tour and category pages build themselves</b> from the tour and category templates. Publish a tour or change its price and its page updates on the next deploy, usually within a minute.', 'info', 'refresh')}</div></div>`;
  };

  /* ---------- theme library (the site's Design tab) ---------- */
  const mini = (t) => `<div class="mini-site" style="--sb:${t.c[0]};--sa:${t.c[1]}"><div class="mn"><i></i><i></i><i></i><i></i><b></b></div><div class="hero">${MK.scene(t.scene)}<div class="cap"><i></i><i></i><b></b></div></div></div>`;
  const shot = (t) => { const p = W.pages[0]; const sv = stOf(t.id); return `<div class="${sbCls(sv)}" style="${varsOf(sv)}">${[...W.header, ...p.secs.slice(0, 3)].map((x) => { const s = t.id === 'harbor' || x.t !== 'hero' ? x.s : { ...x.s, scene: t.scene }; return `<section class="sb-s" data-sch="${s.sch || 'light'}" style="--pt:${s.pt}px;--pbm:${s.pbm}px"><div class="sb-in">${T[x.t].r(s, x)}</div></section>`; }).join('')}</div>`; };
  MK.themeLib = (s) => {
    E.site = s.id;
    const mine = D.themes.filter((t) => t.site === s.id); const lv = mine.find((t) => t.role === 'live') || mine[0]; const drafts = mine.filter((t) => t !== lv);
    const nCustom = Object.values(W.fstate).filter((v) => v === 'custom').length; const nNew = Object.values(W.fstate).filter((v) => v === 'new').length;
    const row = (t) => `<div class="th-row"><div class="th-mini">${mini(t)}</div><div class="grow"><b>${esc(t.name)}</b> ${t.git ? pill('GitHub', 'mute') : pill('Draft', 'mute')}<span class="sub">${esc(t.from)} · ${esc(t.ver)}</span><span class="sub">${esc(t.edited)}</span></div><div class="row">${btn('Customize', { size: 'sm', act: 'theme-customize', data: { id: t.id } })}${btn('Publish', { size: 'sm', act: 'theme-publish', data: { id: t.id } })}${btn('', { size: 'sm', kind: 'ghost', icon: 'more', act: 'theme-more', data: { id: t.id }, title: 'More' })}</div></div>`;
    return `<div class="grid g-main"><div class="stack">
      <section class="card"><div class="th-live"><div class="th-shot">${shot(lv)}</div>
        <div class="th-info"><div class="row tight">${pill('Live', 'ok')}<span class="muted" style="font-size:13px">${esc(lv.from)} · version ${esc(lv.ver)}</span></div>
          <h2 style="font-size:24px">${esc(lv.name)}</h2>
          <p class="muted" style="font-size:13.5px">${esc(lv.edited)}${s.pending ? ` · <b style="color:var(--ink)">${s.pending} unpublished change${s.pending === 1 ? '' : 's'}</b>` : ''}</p>
          ${lv.id === 'harbor' ? `<div class="th-stats"><span><b>${nCustom}</b> customized files</span><span><b>${nNew}</b> files of your own</span><span><b>${W.pages.filter((p) => p.kind === 'Page').length}</b> pages · <b>${W.pages.filter((p) => p.kind === 'Template').length}</b> templates</span></div>` : ''}
          <div class="row">${btn('Customize', { kind: 'primary', icon: 'palette', act: 'theme-customize', data: { id: lv.id } })}${btn('Edit code', { icon: 'code', act: 'theme-code', data: { id: lv.id } })}${btn('', { icon: 'more', act: 'theme-more', data: { id: lv.id }, title: 'More theme options' })}</div></div></div>
        ${lv.id === 'harbor' ? `<div class="card-f th-upd">${icon('rocket')}<span><b>Harbor 2.5 is available.</b> Faster photo loading and a new Video hero section. Your ${nCustom} customized files are kept.</span>${btn('Review update', { size: 'sm', act: 'theme-update' })}</div>` : ''}</section>
      <section class="card"><div class="card-h"><h2>Theme library</h2><span class="spacer"></span>${btn('Add theme', { size: 'sm', icon: 'plus', act: 'theme-add' })}</div><p class="muted" style="font-size:13px;padding:2px 16px 10px">Drafts you can edit and preview without changing the live site.</p><div class="card-b flush" style="border-top:1px solid var(--line)">${drafts.length ? drafts.map(row).join('') : `<p class="muted" style="padding:18px 16px">No draft themes. Duplicate the live theme to try bigger changes safely.</p>`}</div></section>
      <section class="card"><div class="card-h"><h2>Saved sections and page templates</h2></div><div class="card-b flush">${[...W.lib.map((l) => [T[l.t].ic, l.n, `Section · used on ${l.used} page${l.used === 1 ? '' : 's'} · saved by ${l.by}`]), ...W.pages.filter((p) => p.kind === 'Template').map((p) => ['layers', p.title, `Template · templates/${p.tpl}.json · ${p.n} ${p.id === 'category' ? 'categories' : p.n === 1 ? 'tour' : 'tours'}`]), ['star', 'Private events', 'Page starter · used when you create a page']].map(([ic, n, d]) => `<div class="list-row">${icon(ic)}<span class="grow"><b>${esc(n)}</b><span class="sub" style="display:block">${esc(d)}</span></span></div>`).join('')}</div></section>
    </div><div class="stack">
      ${MK.card('Three ways to edit', `<div class="steps">${[['Customize', 'Click any part of a page to change text, photos, colours and layout. Drag sections to reorder.', 'palette'], ['Customize one section’s code', 'Edit the Liquid for just that section. Theme updates keep applying to everything else.', 'code'], ['Edit every file', 'For developers: the full code editor, a .zip upload, GitHub sync or the Makana CLI.', 'server']].map(([a, b, ic]) => `<div class="step done"><span class="b">${icon(ic, 'sm')}</span><span class="x"><b>${a}</b><span>${b}</span></span></div>`).join('')}</div>`)}
      ${MK.card('For developers', `<p class="muted" style="font-size:13px;margin-bottom:10px">Build locally with hot reload, then push to a draft theme.</p>${MK.code(`npm i -g @makana/cli\nmakana login\nmakana theme dev --site ${esc(s.domain)}\nmakana theme push --unpublished`)}<div class="row" style="margin-top:10px">${btn('Theme docs', { size: 'sm', icon: 'doc', act: 'toast', data: { msg: 'Opens docs.makanamarketing.com/themes' } })}${btn('Download Harbor', { size: 'sm', icon: 'download', act: 'theme-dl', data: { id: 'harbor' } })}</div>`)}
      ${MK.callout('Give a designer the <b>Designer</b> role so they can edit themes, pages and menus without seeing orders or customers.', 'info', 'users')}
    </div></div>`;
  };
  A['theme-customize'] = (el) => { const t = D.themes.find((x) => x.id === el.dataset.id); if (!t) return; E.theme = t.id; E.site = t.site; E.mode = 'visual'; E.undo = []; E.redo = []; MK.closePop(); MK.go('#editor-' + t.site); };
  A['theme-code'] = (el) => { const t = D.themes.find((x) => x.id === el.dataset.id); if (!t) return; E.theme = t.id; E.site = t.site; E.mode = 'code'; MK.closePop(); MK.go('#editor-' + t.site); };
  A['theme-more'] = (el) => {
    const t = D.themes.find((x) => x.id === el.dataset.id); if (!t) return; const id = t.id;
    const i = (act, ic, l, x = '') => `<button type="button" class="pop-i${x}" data-act="${act}" data-id="${id}">${icon(ic, 'sm')}<span>${l}</span></button>`;
    MK.pop(el, `${i('theme-preview', 'eye', 'Preview')}${i('theme-rename', 'edit', 'Rename')}${i('theme-dup', 'copy', 'Duplicate')}${i('theme-dl', 'download', 'Download theme file')}<div class="pop-sep"></div>${i('theme-history', 'history', 'Version history')}${i('theme-check', 'listcheck', 'Run theme check')}${t.git ? i('theme-git', 'refresh', 'GitHub settings') : i('theme-git', 'share', 'Connect to GitHub')}${t.role === 'live' ? '' : '<div class="pop-sep"></div>' + i('theme-del', 'trash', 'Delete', ' danger')}`);
  };
  A['theme-preview'] = (el) => { const prev = E.theme; E.theme = el.dataset.id; MK.closePop(); A['ed-preview'](); E.theme = prev; };
  A['theme-rename'] = (el) => { const t = D.themes.find((x) => x.id === el.dataset.id); MK.closePop(); MK.modal('Rename theme', MK.field('Name', MK.input('tr-n', t.name, { attrs: ' autofocus' }), 'Only your team sees theme names.'), `${btn('Cancel', { act: 'close' })}${btn('Rename', { kind: 'primary', act: 'theme-rename-go', data: { id: t.id } })}`); };
  A['theme-rename-go'] = (el) => { const t = D.themes.find((x) => x.id === el.dataset.id); const v = (document.getElementById('tr-n') || {}).value; if (t && v) t.name = v.trim(); MK.closeLayer(); MK.render(); };
  const addTheme = (o) => { const t = { id: 't' + (++uid), role: 'draft', site: E.site, ver: '1.0', edited: 'Added just now', ...o }; D.themes.push(t); W.sts[t.id] = { ...stOf(o.copyOf || 'harbor'), pb: t.c[0], pa: t.c[1] }; return t; };
  A['theme-dup'] = (el) => { const s = D.themes.find((x) => x.id === (el && el.dataset.id)) || D.themes.find((x) => x.site === E.site && x.role === 'live'); MK.closePop(); MK.closeLayer(); addTheme({ name: `Copy of ${s.name}`, from: `Copy of ${s.name}`, ver: s.ver, c: s.c, scene: s.scene, copyOf: s.id }); MK.render(); MK.toast(`Copy of ${esc(s.name)} added to your theme library`, 'copy'); };
  A['theme-dl'] = (el) => { const t = D.themes.find((x) => x.id === el.dataset.id) || D.themes[0]; MK.closePop(); MK.toast(`${slugify(t.name)}-${String(t.ver).replace(/\s/g, '')}.zip is downloading · 64 files, 2.1 MB`, 'download'); };
  A['theme-del'] = (el) => { const t = D.themes.find((x) => x.id === el.dataset.id); MK.closePop(); MK.confirm(`Delete ${esc(t.name)}?`, '<p>The draft and its files are removed. The live site isn’t affected.</p>', 'Delete theme', () => { D.themes = D.themes.filter((x) => x !== t); MK.render(); MK.toast(`${esc(t.name)} deleted`, 'trash'); }, { danger: true }); };
  A['theme-publish'] = (el) => { const t = D.themes.find((x) => x.id === el.dataset.id); const lv = D.themes.find((x) => x.site === t.site && x.role === 'live'); MK.confirm(`Publish ${esc(t.name)}?`, `<p>It replaces <b>${esc(lv ? lv.name : 'the current theme')}</b> on ${esc(D.site(t.site).domain)}. ${esc(lv ? lv.name : 'The old theme')} stays in your library, so you can switch back in one click.</p><p class="notice">Tours, prices and availability don’t change, only the design.</p>`, 'Publish theme', () => { if (lv) { lv.role = 'draft'; lv.edited = 'Unpublished just now'; } t.role = 'live'; t.edited = 'Published just now'; MK.render(); MK.A.deploy(); }); };
  A['theme-add'] = (el) => MK.pop(el, [['theme-store', 'palette', 'Browse Makana themes', 'Free themes made for tour businesses'], ['theme-upload', 'upload', 'Upload a theme file', 'A .zip from your developer'], ['theme-git', 'share', 'Connect a GitHub repository', 'Sync a branch to a draft theme'], ['theme-dup', 'copy', 'Duplicate the live theme', 'Safest way to try big changes'], ['theme-blank', 'code', 'Start from a blank theme', 'Every required file, no styling']].map(([a, ic, l, d]) => `<button type="button" class="pop-i" data-act="${a}">${icon(ic, 'sm')}<span><b>${l}</b><small>${d}</small></span></button>`).join(''));
  A['theme-store'] = () => { MK.closePop(); MK.modal('Makana themes', `<div class="row" style="margin-bottom:14px">${MK.mseg('ts-f', [['All', 'All'], ['Water', 'Water'], ['Land', 'Land'], ['Events', 'Events'], ['One tour', 'One tour']], 'All')}<span class="muted" style="font-size:12.5px">All free. Every theme works with your tours, booking calendar and checkout.</span></div><div class="ts-grid" id="ts-grid">${STORE.map(([n, d, sc, a, b, tag], i) => `<div class="ts-card" data-tag="${tag}">${mini({ c: [a, b], scene: sc })}<div class="ts-b"><div class="row between"><b>${n}</b>${D.themes.some((t) => t.name === n && t.site === E.site) ? pill('In library', 'ok') : `<span class="muted" style="font-size:12px">${tag}</span>`}</div><p>${d}</p><div class="row">${btn('Preview', { size: 'sm', act: 'toast', data: { msg: `Opens a demo of ${n} with your tours` } })}${btn('Add to library', { size: 'sm', kind: 'primary', act: 'theme-store-add', data: { i } })}</div></div></div>`).join('')}</div>`, btn('Close', { act: 'close' }), { wide: true }); };
  A['theme-store-add'] = (el) => { const [n, , sc, a, b] = STORE[+el.dataset.i]; addTheme({ name: n, from: 'Makana theme', ver: '1.0', c: [a, b], scene: sc }); MK.closeLayer(); MK.render(); MK.toast(`${n} added to your library · customize it before publishing`, 'palette'); };
  A['theme-upload'] = () => { MK.closePop(); MK.modal('Upload a theme', `<label class="drop" for="th-file">${icon('upload', 'lg')}<b>Drop a .zip here or choose a file</b><span class="muted" style="font-size:12.5px">Up to 50 MB</span><input type="file" id="th-file" accept=".zip" hidden></label><div style="margin-top:10px">${btn('Use a sample file', { size: 'sm', kind: 'ghost', act: 'theme-upload-run', data: { f: 'kai-ocean-2027.zip' } })}</div>
      <div id="th-steps" class="steps" style="margin-top:14px" hidden></div>
      <div class="field" style="margin-top:14px"><label>What we check</label><ul class="chg"><li>layout/theme.liquid and at least an index template</li><li>Liquid that renders without errors (no server code runs)</li><li>Section schemas, so the visual editor can edit them</li><li>Image and script sizes against the speed budget</li></ul></div>`, `${btn('Cancel', { act: 'close' })}${btn('Add to library', { kind: 'primary', act: 'theme-upload-go', disabled: true, cls: 'th-up-go' })}`, { wide: true }); };
  A['theme-upload-run'] = (el) => {
    const box = document.getElementById('th-steps'); if (!box) return; const f = (el && el.dataset.f) || 'theme.zip'; box.hidden = false;
    const steps = [`Unpacking ${f} · 71 files`, 'Found layout, 11 templates, 24 sections, 6 snippets', 'Rendering every template with your tours', 'Theme check: 0 errors, 2 warnings', 'Assets: 1.8 MB · within the speed budget'];
    box.innerHTML = steps.map((a, i) => `<div class="step${i ? '' : ' doing'}"><span class="b">${i + 1}</span><span class="x"><b>${a}</b></span></div>`).join('');
    let i = 0; const iv = setInterval(() => { const st0 = box.querySelectorAll('.step'); if (!box.isConnected) { clearInterval(iv); return; } st0[i].className = 'step done'; st0[i].querySelector('.b').innerHTML = icon('check', 'sm'); i++; if (i < st0.length) st0[i].className = 'step doing'; else { clearInterval(iv); const b = document.querySelector('.th-up-go'); if (b) b.disabled = false; E.upName = f.replace(/\.zip$/, ''); } }, 450);
  };
  A['theme-upload-go'] = () => { const n = (E.upName || 'uploaded-theme').replace(/[-_]/g, ' ').replace(/^./, (c) => c.toUpperCase()); addTheme({ name: n, from: 'Uploaded .zip', ver: '1.0.0', c: ['#12343b', '#e0a25a'], scene: 'island' }); MK.closeLayer(); MK.render(); MK.toast(`${esc(n)} added to your theme library`, 'upload'); };
  A['theme-git'] = () => { MK.closePop(); MK.modal('Connect a GitHub repository', `<div class="list-row" style="padding:0 0 12px">${icon('share')}<span class="grow"><b>Connected as kai-ocean</b><span class="sub" style="display:block">GitHub organization · 6 repositories</span></span>${btn('Change', { size: 'sm', kind: 'ghost', act: 'toast', data: { msg: 'Opens GitHub to pick an account' } })}</div>
      <div class="fgrid">${MK.field('Repository', MK.select('gh-r', ['kai-ocean/site-theme', 'kai-ocean/website-2027', 'kai-ocean/landing-pages'], 'kai-ocean/website-2027'))}${MK.field('Branch', MK.select('gh-b', ['main', 'staging', 'holiday-2026'], 'main'))}${MK.field('Folder', MK.input('gh-f', '/', { ph: '/' }), 'Where the theme lives in the repo', 'full')}</div>
      ${MK.toggleRow('gh-2', 'Two-way sync', 'Saves in Makana’s code editor commit back to this branch', true)}${MK.toggleRow('gh-3', 'Run theme check on every push', 'Failed checks show on the pull request', true)}
      <p class="notice" style="margin-top:8px">Pushes update a draft theme within a minute. Publishing stays a separate step, so a bad push never reaches guests.</p>`, `${btn('Cancel', { act: 'close' })}${btn('Connect', { kind: 'primary', act: 'theme-git-go' })}`, { wide: true }); };
  A['theme-git-go'] = () => { const r = (document.getElementById('gh-r') || {}).value || 'kai-ocean/website-2027'; const b = (document.getElementById('gh-b') || {}).value || 'main'; addTheme({ name: r.split('/')[1].replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()), from: `GitHub · ${r} · ${b}`, ver: 'commit 91c03fe', git: true, c: ['#10302a', '#00a888'], scene: 'reef', edited: 'Synced just now' }); MK.closeLayer(); MK.render(); MK.toast(`Connected to ${esc(r)} · ${esc(b)}`, 'refresh'); };
  A['theme-blank'] = () => { MK.closePop(); MK.modal('Start from a blank theme', `<p>Makana Base has every required file (layout, templates for each page type, the cart and the booking components) and almost no styling. It’s meant for developers building a theme from scratch.</p>${MK.code('makana theme init my-theme --base\ncd my-theme && makana theme dev')}<p class="notice" style="margin-top:10px">Or create it here and edit it in the code editor.</p>`, `${btn('Cancel', { act: 'close' })}${btn('Create blank theme', { kind: 'primary', act: 'theme-blank-go' })}`); };
  A['theme-blank-go'] = () => { const t = addTheme({ name: 'Untitled theme', from: 'Makana Base', ver: '1.0', c: ['#27272a', '#71717a'], scene: 'island' }); W.sts[t.id] = { ...W.sts[t.id], hf: 'system-ui', bf: 'system-ui', rad: 4, css: '' }; MK.closeLayer(); MK.render(); MK.toast('Untitled theme added · open it in Code to start building', 'code'); };
  A['theme-history'] = () => { MK.closePop(); MK.modal('Version history · Harbor', `<div class="tw">${MK.table([{ l: 'When', k: 0 }, { l: 'Who', k: 1 }, { l: 'Change', k: 2 }, { l: '', r: 1, ns: 1, f: (r) => (r[3] ? pill('Live', 'ok') : btn('Restore', { size: 'sm', act: 'confirm-toast', data: { t: 'Restore this version?', b: 'Your current draft is saved in history first, so you can come back to it.', l: 'Restore', msg: 'Restored · publish to make it live' } })) }], [['12 min ago', 'You', 'Home · new hero photo, Styles · button corners', false], ['5 hr ago', 'You', 'Published v128', true], ['Yesterday', 'Marcus Bell', 'snippets/tour-card.liquid · kamaʻāina label', false], ['Nov 28', 'Marcus Bell', 'sections/faq.liquid · FAQ structured data', false], ['Nov 18', 'Leilani Kahale', 'Added Whale season banner', false], ['Oct 30', 'Makana', 'Updated to Harbor 2.4', false]], { sortable: false })}</div><p class="notice" style="margin-top:10px">Every save is kept for 90 days. Published versions are kept forever.</p>`, btn('Close', { act: 'close' }), { wide: true }); };
  A['theme-check'] = () => { MK.closePop(); MK.modal('Theme check · Harbor', `<div class="kpis" style="margin-bottom:14px">${MK.kpi('Errors', '0')}${MK.kpi('Warnings', '2')}${MK.kpi('Home page weight', '182 KB')}${MK.kpi('Largest paint', '1.1 s')}</div>${PROB.map(([lv, fp, ln, msg]) => `<div class="list-row">${icon(lv === 'warn' ? 'alert' : 'info')}<span class="grow"><b>${esc(msg)}</b><span class="sub" style="display:block"><code>${fp}:${ln}</code></span></span>${btn('Open', { size: 'sm', act: 'cx-open', data: { p: fp } })}</div>`).join('')}<p class="notice" style="margin-top:10px">Checks Liquid errors, accessibility (alt text, headings, contrast) and speed budgets. Errors block publishing; warnings don’t.</p>`, btn('Close', { act: 'close' }), { wide: true }); };
  A['theme-update'] = () => MK.modal('Update Harbor to 2.5', `<div class="field"><label>What’s new</label><ul class="chg"><li>Photos load about 30% faster on phones</li><li>New Video hero section</li><li>Tour cards can show the next open date</li><li>Fixes the header jumping on iOS Safari</li></ul></div>
    <div class="field"><label>Your customized files</label>${[['sections/hero.liquid', 'Harbor didn’t change this file. Your version is kept as is.', 'ok'], ['snippets/tour-card.liquid', 'Harbor didn’t change this file. Your version is kept as is.', 'ok'], ['sections/faq.liquid', 'Harbor changed this file too. Review both versions before publishing.', 'warn']].map(([f, d, tone]) => `<div class="list-row" style="padding:8px 0">${icon(tone === 'ok' ? 'okc' : 'alert')}<span class="grow"><code>${f}</code><span class="sub" style="display:block">${d}</span></span>${tone === 'warn' ? btn('Review', { size: 'sm', act: 'cx-diff', data: { p: f } }) : ''}</div>`).join('')}</div>
    <div class="field"><label>How to update</label><label class="opt on" style="margin-bottom:8px"><input type="radio" name="tu" checked><div><b>Update a copy first</b><span>Creates “Harbor 2.5” as a draft. Check it, then publish. Recommended.</span></div></label><label class="opt"><input type="radio" name="tu"><div><b>Update the live theme</b><span>Applies now. Your 3 customized files are kept.</span></div></label></div>`, `${btn('Not now', { act: 'close' })}${btn('Start update', { kind: 'primary', act: 'theme-update-go' })}`, { wide: true });
  A['theme-update-go'] = () => { addTheme({ name: 'Harbor 2.5', from: 'Update of Harbor', ver: '2.5', c: ['#0f3b4c', '#ff7a59'], scene: 'sunset', copyOf: 'harbor', edited: 'Updated just now · 1 file to review' }); MK.closeLayer(); MK.render(); MK.toast('Harbor 2.5 is ready as a draft · review sections/faq.liquid before publishing', 'rocket'); };

  /* ---------- live inputs ---------- */
  document.addEventListener('input', (e) => {
    const t = e.target; if (!(t instanceof Element)) return;
    if (t.id === 'lib-q') { E.libQ = t.value; const g = document.getElementById('lib-grid'); if (g) g.innerHTML = libGrid(); return; }
    if (t.dataset.mi != null && E.menuDraft) { const m = E.menuDraft[+t.dataset.mi]; if (m) m[t.dataset.mk] = t.value; return; }
    if (t.id === 'pg-t') return;
    if (!t.closest('.ed')) return;
    if (t.isContentEditable && t.dataset.k) {
      const sec = t.closest('[data-id]'); const f = sec && find(sec.dataset.id); if (!f) return;
      once(t, `${pg().title} · edited ${sname(f.x)}`); set(f.x.s, t.dataset.k, t.textContent);
      const inp = document.getElementById('fi-' + t.dataset.k.replace(/\./g, '_')); if (inp) inp.value = t.textContent;
      return;
    }
    if (t.classList.contains('cx-code')) {
      const p = t.dataset.p; W.drafts[p] = t.innerText.replace(/\n$/, '');
      const n = W.drafts[p].split('\n').length; const g = document.getElementById('cx-gut'); if (g && g.childNodes.length !== n) g.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n');
      const ln = document.getElementById('cx-lines'); if (ln) ln.textContent = `${n} lines`;
      const tab = document.querySelector('.cx-tab.on'); if (tab) tab.classList.add('dirty');
      const sv = document.querySelector('.cx-save'); if (sv) sv.disabled = false;
      return;
    }
    if (t.dataset.f) {
      const f = find(E.sel); if (!f) return;
      once(t, `${pg().title} · edited ${sname(f.x)}`);
      const v = t.type === 'checkbox' ? t.checked : t.type === 'range' ? +t.value : t.value;
      set(f.x.s, t.dataset.f, v);
      if (t.type === 'range' && t.nextElementSibling) t.nextElementSibling.textContent = v + (t.dataset.u || '');
      paint(f.x);
      if (/^items\.\d+\.(t|q)$/.test(t.dataset.f)) { const i = t.dataset.f.split('.')[1]; const n = document.querySelector(`.tr.sub[data-i="${i}"] .nm`); if (n) n.textContent = t.value; }
      return;
    }
    if (t.dataset.sv) {
      const k = t.dataset.sv;
      if (t.value === '__upload') { MK.toast('Opens the font uploader · WOFF2 files you have a license for', 'upload'); t.value = st()[k]; return; }
      once(t, `Styles · ${k === 'css' ? 'custom CSS' : k}`);
      st()[k] = t.type === 'range' ? +t.value : t.value;
      if (t.type === 'range' && t.nextElementSibling) t.nextElementSibling.textContent = t.value + (t.dataset.u || '');
      const code = t.closest('.ins-col') && t.closest('.ins-col').querySelector('code'); if (code) code.textContent = t.value;
      applyStyles(); return;
    }
    if (t.dataset.pf) {
      const p = pg(); p[t.dataset.pf] = t.value; dirty();
      if (t.dataset.pf === 'title') { const b = document.querySelector('.ed-top [data-act="ed-page"] b'); if (b) b.textContent = t.value; }
      const serp = document.getElementById('serp');
      if (serp && (t.dataset.pf === 'seo' || t.dataset.pf === 'desc')) { serp.querySelector(t.dataset.pf === 'seo' ? 'b' : 'p').textContent = bind(t.value); }
    }
  });
  document.addEventListener('change', (e) => {
    const t = e.target; if (!(t instanceof Element)) return;
    if (t.matches('[data-ed-sample]')) { E.sample = t.value; redraw(); return; }
    if (t.matches('[data-cx-pick]')) { openFile(t.value); redraw(); return; }
    if (t.id === 'th-file' && t.files && t.files[0]) { A['theme-upload-run']({ dataset: { f: t.files[0].name } }); return; }
    if (t.matches('[data-name="pub-when"]')) { const at = document.getElementById('pub-at'); if (at) at.hidden = t.dataset.v !== 'later'; const b = document.querySelector('[data-act="ed-publish-go"] span'); if (b) b.textContent = t.dataset.v === 'later' ? 'Schedule' : 'Publish'; return; }
    if (t.matches('[data-name="ts-f"]')) { document.querySelectorAll('#ts-grid .ts-card').forEach((c) => { c.hidden = t.dataset.v !== 'All' && c.dataset.tag !== t.dataset.v; }); return; }
    if (t.matches('[data-name="menu-w"]')) { E.menuW = t.dataset.v; E.menuDraft = clone(E.menuW === 'footer' ? W.fmenu : W.menu); menuPaint(); const h = t.closest('.modal') && t.closest('.modal').querySelector('.modal-h h2'); if (h) h.textContent = E.menuW === 'footer' ? 'Footer menu' : 'Main menu'; return; }
    /* radio cards: keep the highlighted card in step with the checked radio */
    if (t.matches('.opt input[type=radio]')) {
      const scope = t.closest('.modal, .drawer, form, .card') || document;
      scope.querySelectorAll(`input[type=radio][name="${t.name}"]`).forEach((r) => { const o = r.closest('.opt'); if (o) o.classList.toggle('on', r.checked); });
      if (t.name === 'nf') { const x = NEWT.find((y) => y[0] === t.value); const d = document.getElementById('nf-dir'); const ex = document.getElementById('nf-ext'); if (x && d && ex) { d.textContent = x[2] + '/'; ex.textContent = x[3]; } }
    }
  });
  document.addEventListener('keydown', (e) => {
    if (!document.querySelector('.ed')) return;
    const a = document.activeElement; const typing = /INPUT|TEXTAREA|SELECT/.test(a.tagName) || a.isContentEditable; const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); if (E.mode === 'code') A['cx-save'](); else MK.toast('Changes save automatically as a draft', 'check'); return; }
    if (E.mode === 'code' && a.classList.contains('cx-code') && e.key === 'Tab') { e.preventDefault(); document.execCommand('insertText', false, '  '); return; }
    if (typing || document.getElementById('layer').firstElementChild) return;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); A[e.shiftKey ? 'ed-redo' : 'ed-undo'](); }
    else if (e.key === 'Escape' && E.sel && !document.querySelector('.pop')) { E.sel = null; redraw(); }
  });
  /* drag sections in the tree to reorder them */
  document.addEventListener('dragstart', (e) => { const r = e.target.closest && e.target.closest('.tr[draggable]'); if (!r) return; E.drag = r.dataset.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', r.dataset.id); r.classList.add('dragging'); });
  document.addEventListener('dragover', (e) => {
    const r = e.target.closest && e.target.closest('.tr[draggable]'); if (!r || !E.drag) return; e.preventDefault();
    const b = r.getBoundingClientRect(); const after = e.clientY > b.top + b.height / 2;
    document.querySelectorAll('.tr.drop-a, .tr.drop-b').forEach((x) => x.classList.remove('drop-a', 'drop-b')); r.classList.add(after ? 'drop-a' : 'drop-b');
  });
  document.addEventListener('drop', (e) => {
    const r = e.target.closest && e.target.closest('.tr[draggable]'); if (!r || !E.drag) return; e.preventDefault();
    const after = r.classList.contains('drop-a'); const arr = pg().secs; const from = arr.findIndex((x) => x.id === E.drag); const id = E.drag; E.drag = null;
    if (from < 0 || r.dataset.id === id) { redraw(); return; }
    snap(`${pg().title} · moved ${sname(arr[from])}`); const [m] = arr.splice(from, 1); const to = arr.findIndex((x) => x.id === r.dataset.id); arr.splice(after ? to + 1 : to, 0, m); E.sel = id; redraw(); toSel();
  });
  document.addEventListener('dragend', () => { E.drag = null; document.querySelectorAll('.tr.drop-a, .tr.drop-b, .tr.dragging').forEach((x) => x.classList.remove('drop-a', 'drop-b', 'dragging')); });
}
