/**
 * Sample catalog for local development, tests and demo accounts. Every business, place and number
 * here is invented (the same sample business as the mockup).
 */
import type { Category, Tour } from './schemas.ts';
import type { Addon, Question } from './booking.ts';

const NOW = '2026-01-05T08:00:00.000Z';
const WATER_KBB = [
  'Not wheelchair accessible',
  'Not recommended for pregnant travelers or guests with back problems',
  'Children under 13 must be with an adult',
  'We sail rain or shine and cancel only for unsafe ocean conditions, with a full refund',
  'Bring a towel, sunscreen and a light jacket for the ride back'
];
const LAND_KBB = ['Moderate fitness needed; the trail climbs 560 ft', 'Wear closed-toe shoes with grip', 'Hotel pickup is included from the listed Waikiki stops', 'Bring water; we provide snacks'];
const WATER_FAQ = [
  { q: 'Is parking available?', a: 'Yes. Park in the Kewalo Basin lot and bring your ticket to check-in for validation.' },
  { q: 'What if I get seasick?', a: 'The catamaran is very stable, but if you are prone to seasickness take medication an hour before boarding.' },
  { q: 'Can I bring my own food and drinks?', a: 'Snacks and water are fine. Outside alcohol is not allowed on board.' }
];
const LAND_FAQ = [
  { q: 'How hard is the hike?', a: 'It is short but steep, with stairs near the top. Most guests aged 8 to 70 finish comfortably.' },
  { q: 'What happens if it rains?', a: 'We go in light rain. If the park closes the trail we offer a new date or a full refund.' }
];
const HARBOR = { name: 'Kewalo Basin Harbor, Pier 2', address: '1125 Ala Moana Blvd, Honolulu, HI 96814', notes: 'Park in the Kewalo Basin lot (validated). Walk to Pier 2 and look for the coral flag at the blue check-in tent.', pin: '21.2931, −157.8577' };
const PICKUP = { name: 'Waikiki hotel pickup', address: 'Waikiki, Honolulu, HI', notes: 'Pickup from the listed Waikiki stops. Be at your stop 5 minutes early.', pin: '21.2793, −157.8292' };
const SUMMARY: Record<string, string> = {
  sunset: 'Two hours on the water at golden hour, with live music, mai tais and Diamond Head at sunset.',
  turtle: 'Snorkel with green sea turtles at a reef just off Waikiki. Gear, instruction and snacks included.',
  diamond: 'A guided sunrise climb of Diamond Head with hotel pickup and coffee at the summit.',
  whale: 'See humpback whales up close from December to April, with a naturalist on board.',
  circle: 'A full day around Oʻahu: the Pali lookout, North Shore beaches, lunch and a turtle beach.',
  charter: 'Your own catamaran and crew for up to 12 guests, on a route we plan with you.',
  manta: 'Float above manta rays feeding at night off Kona. Gear and wetsuits included.',
  luau: 'A beachfront imu feast with Polynesian dance and a fire knife finale at Ko Olina.',
  kayak: 'Paddle to the twin Mokulua islands from Kailua Beach with a guide.'
};
const INCLUDED: Record<string, [string[], string[]]> = {
  sunset: [['Drinks (2)', 'Pupus', 'Live music', 'Harbor parking validation'], ['Hotel pickup (add-on)', 'Gratuity']],
  turtle: [['Snorkel gear', 'Flotation vest', 'Snacks and water', 'Harbor parking validation'], ['Hotel pickup (add-on)', 'Gratuity']],
  diamond: [['Hotel pickup', 'Park entry', 'Coffee and pastries'], ['Gratuity']],
  whale: [['Naturalist guide', 'Hydrophone', 'Juice and water'], ['Hotel pickup (add-on)', 'Gratuity']],
  circle: [['Hotel pickup', 'Lunch', 'Bottled water'], ['Gratuity']],
  charter: [['Captain and crew', 'Snorkel gear', 'Soft drinks'], ['Catering (add-on)', 'Gratuity']],
  manta: [['Wetsuit', 'Snorkel gear', 'Hot drinks after'], ['Gratuity']],
  luau: [['Buffet dinner', 'Two drinks', 'Show seating'], ['Hotel transport (add-on)']],
  kayak: [['Kayak and paddle', 'Dry bag', 'Snacks'], ['Gratuity']]
};
const BRING: Record<string, string> = {
  sunset: 'Light jacket for the ride back, sunglasses, camera. Closed-toe shoes not required.',
  diamond: 'Closed-toe shoes with grip, water, a light layer for the summit.',
  circle: 'Swimsuit and towel for the beach stop, sunscreen, camera.'
};

/* ---------- booking details for the sample tours (the mockup's per-tour content) ---------- */

const CHILD: Record<string, number> = { sunset: 8900, turtle: 6900, diamond: 4500, whale: 5900, circle: 11900, manta: 11900, luau: 9500, kayak: 10900 };
const RESOURCE: Record<string, string> = { sunset: 'Catamaran Nalu', turtle: 'Catamaran Honu', diamond: 'Van 2 + guide', whale: 'Catamaran Nalu', circle: 'Coach 1', charter: 'Catamaran Honu', manta: 'Supplier inventory', luau: 'Supplier inventory', kayak: 'Kayak fleet (12)' };
const GUIDES: Record<string, string> = { sunset: 'Captain Ana L.', turtle: 'Ikaika N.', diamond: 'Keoni P.', whale: 'Malia K.', circle: 'Keoni P.', charter: 'Captain Ana L.', kayak: 'Malia K.' };
const ADDONS: Record<string, string[]> = { sunset: ['pickup', 'photo', 'maitai'], turtle: ['pickup', 'photo', 'gopro', 'wetsuit'], diamond: ['photo'], whale: ['pickup', 'photo'], circle: ['photo'], charter: ['catering', 'photographer'], manta: ['wetsuit'], luau: ['pickup'], kayak: ['gopro', 'photo'] };
const WATER = new Set(['sunset', 'turtle', 'whale', 'charter', 'manta', 'kayak']);
const ALL_CH = { web: true, pos: true, resale: true };
const SUPPLIER: Record<string, [string, number]> = { manta: ['Kona Reef Co.', 20], luau: ['Ohana Luau Partners', 15] };

let qn = 0;
const Q = (label: string, type: Question['type'], per: Question['per'], req: boolean, extra: Partial<Question> = {}): Question => ({
  id: `q${++qn}`, label, type, per, req, help: '', options: [], unit: '', min: '', max: '', manifest: true, tickets: 'all', ...extra
});
function questionsFor(id: string): Question[] {
  const q = [Q('Hotel or vacation rental', 'short', 'booking', true, { help: 'So we can reach you if plans change' })];
  if (['turtle', 'manta', 'charter'].includes(id)) q.push(Q('Swimming ability', 'select', 'guest', true, { options: ['Strong swimmer', 'Comfortable with a flotation vest', 'Non-swimmer'] }));
  if (id === 'turtle') q.push(Q('Fin size', 'select', 'guest', false, { options: ['Kids XS', 'S', 'M', 'L', 'XL'] }));
  if (id === 'kayak') q.push(Q('Weight', 'weight', 'guest', true, { unit: 'lb', min: '40', max: '275', help: 'Tandem kayaks hold up to 450 lb. We use this to pair paddlers safely.' }), Q('Paddling experience', 'radio', 'guest', true, { options: ['First time', 'A few times', 'Confident'] }), Q('Emergency contact phone', 'phone', 'booking', true));
  if (id === 'sunset' || id === 'luau') q.push(Q('Is this guest 21 or older?', 'yesno', 'guest', true, { tickets: 'Adult', help: 'Needed to serve alcohol' }));
  if (['sunset', 'luau', 'circle'].includes(id)) q.push(Q('Dietary needs', 'checks', 'guest', false, { options: ['Vegetarian', 'Vegan', 'Gluten-free', 'Shellfish allergy', 'Nut allergy'] }));
  if (id === 'diamond') q.push(Q('I understand the hike includes 175 stairs and a steep trail', 'consent', 'booking', true, { manifest: false }));
  q.push(Q('Celebrating anything?', 'short', 'booking', false));
  return q.map((x, i) => ({ ...x, id: `${id}-q${i + 1}` }));
}

const PICKUPS = [
  { name: 'Hilton Hawaiian Village', addr: 'Rainbow Tower bus stop, 2005 Kālia Rd', minutes: 45, fee: 0 },
  { name: 'Waikiki Beach Marriott', addr: 'Kalākaua Ave entrance', minutes: 40, fee: 0 },
  { name: 'Hyatt Regency Waikiki', addr: 'Uluniu Ave side, by the taxi stand', minutes: 35, fee: 0 },
  { name: 'Royal Hawaiian Center', addr: 'Bus stop on Kalākaua Ave, Building B', minutes: 30, fee: 0 }
];

function bookingFields(id: string, price: number, times: string[], cap: number, source: 'own' | 'resale') {
  const water = WATER.has(id);
  const land = !water && id !== 'luau';
  const unit = id === 'charter';
  const y = new Date().getFullYear();
  const pct = (n: number) => Math.round((price * n) / 10000) * 100; // whole dollars, like the mockup
  const schedules = id === 'whale'
    ? [
        { id: 's1', name: 'Whale season', from: `${y - 1}-12-01`, to: `${y}-04-15`, dows: [0, 1, 2, 3, 4, 5, 6], times, cap, resource: RESOURCE[id], guide: GUIDES[id] ?? '' },
        { id: 's2', name: 'Whale season (next)', from: `${y}-12-01`, to: `${y + 1}-04-15`, dows: [0, 1, 2, 3, 4, 5, 6], times, cap, resource: RESOURCE[id], guide: GUIDES[id] ?? '' }
      ]
    : [{ id: 's1', name: unit ? 'Charter slots' : id === 'turtle' ? 'Daily snorkel trips' : source === 'resale' ? `${SUPPLIER[id]?.[0] ?? 'Supplier'} schedule` : 'Daily departures', from: `${y - 1}-01-01`, to: '', dows: id === 'manta' ? [0, 1, 3, 4, 5, 6] : [0, 1, 2, 3, 4, 5, 6], times, cap: unit ? 1 : cap, resource: RESOURCE[id] ?? '', guide: GUIDES[id] ?? '' }];
  return {
    tickets: unit
      ? []
      : [
          { id: 'adult', name: 'Adult', desc: 'Age 13+', price, on: true, seat: true, idCheck: false, min: null, max: null, ageFrom: 13, ageTo: null, needsAdult: false, channels: ALL_CH },
          { id: 'kamaaina', name: 'Kamaʻāina adult', desc: 'Hawaii ID at check-in', price: pct(85), on: true, seat: true, idCheck: true, min: null, max: null, ageFrom: 13, ageTo: null, needsAdult: false, channels: { web: true, pos: true, resale: false } },
          { id: 'child', name: 'Child', desc: 'Age 3–12', price: CHILD[id] ?? pct(70), on: true, seat: true, idCheck: false, min: null, max: null, ageFrom: 3, ageTo: 12, needsAdult: true, channels: ALL_CH },
          { id: 'infant', name: 'Infant', desc: 'Under 3, on a lap', price: 0, on: true, seat: false, idCheck: false, min: null, max: null, ageFrom: 0, ageTo: 2, needsAdult: true, channels: ALL_CH },
          { id: 'military', name: 'Military', desc: 'ID at check-in', price: pct(90), on: false, seat: true, idCheck: true, min: null, max: null, ageFrom: 13, ageTo: null, needsAdult: false, channels: ALL_CH }
        ],
    groupSize: 6,
    groupMax: 12,
    extraGuest: unit ? 9500 : 0,
    structured: true,
    summary: SUMMARY[id] ?? '',
    included: INCLUDED[id]?.[0] ?? [],
    excluded: INCLUDED[id]?.[1] ?? [],
    bring: BRING[id] ?? (water ? 'Swimsuit, towel, reef-safe sunscreen and a light jacket for the ride back.' : 'Comfortable shoes, water and sunscreen.'),
    languages: id === 'sunset' || id === 'turtle' ? ['en', 'ja'] : ['en'],
    resource: RESOURCE[id] ?? '',
    schedules,
    closures: [{ name: 'Christmas Day', date: '12-25' }, { name: 'New Year’s Day', date: '01-01' }],
    rules: [
      { id: 'r1', name: 'Holiday peak', on: true, kind: 'dates' as const, pct: 15, from: '12-20', to: '01-03' },
      { id: 'r2', name: 'Early bird', on: true, kind: 'lead' as const, pct: -10, n: 30 },
      { id: 'r3', name: 'Groups of 8+', on: true, kind: 'group' as const, pct: -12, n: 8 },
      { id: 'r4', name: 'Last-minute fill', on: false, kind: 'fill' as const, pct: -15, n: 50 }
    ],
    addons: (ADDONS[id] ?? []).map((a) => ({ id: a, on: true })),
    questions: questionsFor(id),
    policies: {
      disclaimer: water
        ? { useDefault: false, title: 'Ocean safety disclaimer', html: '<p>Ocean activities carry risks, including changing conditions, marine life and slippery decks. Guests take part at their own risk and must follow crew instructions at all times.</p><p>Guests with heart conditions, recent surgery or who are pregnant should check with a doctor before booking.</p>' }
        : { useDefault: false, title: 'Hiking disclaimer', html: '<p>Hiking on uneven ground carries a risk of falls and heat illness. Guests take part at their own risk and should bring water and wear proper shoes.</p>' },
      cancel: { useDefault: true, title: '', html: '' },
      privacy: { useDefault: true, title: '', html: '' },
      requireAgree: true,
      cancelPolicy: unit ? 'charter' : '',
      show: {},
      waiver: water ? 'ocean' : id === 'diamond' || id === 'circle' ? 'hiking' : ''
    },
    offerPickup: land || id === 'sunset' || id === 'luau',
    pickups: land || id === 'sunset' || id === 'luau' ? PICKUPS : [],
    special: water ? 'Check-in closes 10 minutes before departure. Late arrivals can’t be refunded. Look for the coral flag at the blue tent.' : 'Be at your pickup stop 5 minutes early. The van waits 3 minutes, then moves on.',
    custom: { difficulty: water ? 'Easy' : 'Moderate', vessel: RESOURCE[id] ?? '', min_age: id === 'diamond' ? '8' : id === 'luau' ? '0' : '3', wheelchair: id === 'luau' ? 'Yes' : 'No', internal_code: `REV-${id.toUpperCase()}` },
    bookingRules: {
      cutoffMinutes: 120, horizonDays: 180, minGuests: 1, maxGuests: unit ? 1 : 15, adultWithChild: true, checkinMinutes: 30, waitlist: !unit, instant: true, freeChanges: 1, deposit: unit ? 25 : 0,
      payment: unit ? ('deposit' as const) : ('full' as const), hold: true, minRun: { on: id === 'manta', guests: 4, hours: 24 }, weatherGuarantee: true, minAge: id === 'diamond' ? 8 : id === 'luau' ? 0 : 3, children: 'adult' as const
    },
    resale: source === 'resale'
      ? { offered: false, commission: 0, supplier: SUPPLIER[id]?.[0] ?? '', supplierRef: id === 'manta' ? 'KRC' : 'OLP', earn: SUPPLIER[id]?.[1] ?? 15, approval: 'auto' as const, pricing: 'retail' as const, blocked: [], allotments: {}, useSupplierContent: true, pos: true }
      : { offered: id !== 'kayak' && !unit, commission: 20, supplier: '', supplierRef: '', earn: 0, approval: 'manual' as const, pricing: 'retail' as const, blocked: [], allotments: {}, useSupplierContent: true, pos: true },
    season: id === 'whale' ? 'Dec 15 – Apr 15' : ''
  };
}


export const SAMPLE_CATEGORIES: (Omit<Category, 'createdAt' | 'updatedAt' | 'position' | 'gallery'> & { art: string })[] = [
  { id: 'sailing', name: 'Sailing & sunset', slug: 'sailing-tours', status: 'published', description: 'Catamaran sails off Waikiki, from morning cruises to sunset with mai tais.', sort: 'manual', tourOrder: ['sunset', 'charter'], template: '', seo: { title: '', description: '', noindex: false }, art: 'sunset' },
  { id: 'snorkel', name: 'Snorkel & dive', slug: 'snorkel-tours', status: 'published', description: 'Every snorkel and dive trip we run, from turtle reefs to night dives with manta rays.', sort: 'manual', tourOrder: ['turtle', 'manta'], template: '', seo: { title: '', description: '', noindex: false }, art: 'reef' },
  { id: 'land', name: 'Land & hiking', slug: 'hiking-and-island-tours', status: 'published', description: 'Sunrise hikes and island drives with local guides.', sort: 'manual', tourOrder: [], template: '', seo: { title: '', description: '', noindex: false }, art: 'ridge' },
  { id: 'seasonal', name: 'Whale season', slug: 'whale-watching', status: 'published', description: 'Humpbacks visit from December to April.', sort: 'manual', tourOrder: [], template: '', seo: { title: '', description: '', noindex: false }, art: 'whale' },
  { id: 'private', name: 'Private charters', slug: 'private-charters', status: 'published', description: 'Your own boat and crew.', sort: 'price-desc', tourOrder: [], template: '', seo: { title: '', description: '', noindex: false }, art: 'island' },
  { id: 'culture', name: 'Luau & culture', slug: 'luau-and-culture', status: 'published', description: 'Feasts, music and fire dancing.', sort: 'manual', tourOrder: [], template: '', seo: { title: '', description: '', noindex: false }, art: 'fire' },
  { id: 'paddle', name: 'Paddle & kayak', slug: 'kayak-tours', status: 'hidden', description: 'Kayak and paddleboard trips on the windward side.', sort: 'manual', tourOrder: [], template: '', seo: { title: '', description: '', noindex: false }, art: 'kayak' }
];

type T = Omit<Tour, 'createdAt' | 'updatedAt' | 'images'> & { art: string[] };
const tour = (x: Partial<T> & Pick<T, 'id' | 'name' | 'slug' | 'art'>): T => ({
  ...bookingFields(x.id, x.priceFrom ?? 0, x.times ?? [], x.capacity ?? 49, x.source ?? 'own'),
  status: 'active',
  source: 'own',
  subtitle: '',
  description: '',
  highlights: [],
  knowBefore: WATER_KBB,
  faq: WATER_FAQ,
  durationMinutes: 120,
  priceFrom: 0,
  priceUnit: 'person',
  times: [],
  capacity: 49,
  categoryIds: [],
  location: HARBOR,
  template: '',
  seo: { title: '', description: '', noindex: false },
  ...x
});

export const SAMPLE_TOURS: T[] = [
  tour({
    id: 'sunset', name: 'Sunset Sail & Mai Tai Cruise', slug: 'sunset-sail-mai-tai-cruise', art: ['sunset', 'island', 'whale'],
    subtitle: 'Two hours under sail off Waikiki with live music and two drinks',
    description: '<p>Board our 49-passenger catamaran at Kewalo Basin and sail east along Waikiki as the sun drops behind the Waiʻanae range. Our crew pours island cocktails, local beer and juice while a live ukulele player sets the mood.</p><p>Look for honu (green sea turtles), spinner dolphins and, from December to April, humpback whales. The trip returns to the harbor about 30 minutes after sunset.</p>',
    highlights: ['Golden-hour views of Diamond Head', 'Two drinks included, more for purchase', 'Live Hawaiian music', 'Shaded seating and restrooms on board'], durationMinutes: 120, priceFrom: 12900, times: ['17:15'], categoryIds: ['sailing'],
    rating: { score: 4.9, count: 1240 }
  }),
  tour({
    id: 'turtle', name: 'Turtle Canyon Snorkel', slug: 'turtle-canyon-snorkel', art: ['reef', 'island', 'sunset'],
    subtitle: 'Swim with green sea turtles a mile off Waikiki',
    description: '<p>A short ride to Turtle Canyon, where green sea turtles feed on the reef. Gear, flotation and a guide in the water are included.</p>',
    highlights: ['Snorkel gear in every size', 'Guide in the water', 'Freshwater shower after'], durationMinutes: 150, priceFrom: 8900, times: ['08:00', '11:00', '14:00'], categoryIds: ['snorkel'], capacity: 40,
    location: { ...HARBOR, name: 'Kewalo Basin Harbor, Pier 4', notes: 'Park in the Kewalo Basin lot (validated). Walk to Pier 4 and look for the coral flag at the blue check-in tent.' }, rating: { score: 4.8, count: 2216 }
  }),
  tour({
    id: 'diamond', name: 'Diamond Head Sunrise Hike', slug: 'diamond-head-sunrise-hike', art: ['ridge', 'island', 'sunset'],
    subtitle: 'Watch the sun come up from the summit of Lēʻahi',
    description: '<p>Meet before dawn and climb the crater trail with a guide who knows its history. Coffee and pastries at the top.</p>',
    highlights: ['Hotel pickup', 'Coffee at the summit', 'Small groups of 14'], knowBefore: LAND_KBB, faq: LAND_FAQ, durationMinutes: 180, priceFrom: 6500, times: ['05:30'], categoryIds: ['land'], capacity: 14, location: PICKUP
  }),
  tour({
    id: 'whale', name: 'Whale Watch Cruise', slug: 'whale-watch-cruise', art: ['whale', 'reef', 'island'],
    subtitle: 'Humpback season on a 49-passenger catamaran',
    description: '<p>From December to April, humpback whales come to Hawaii to breed. See them up close with a naturalist on board. See a whale or your next trip is free.</p>',
    highlights: ['Whale sighting guarantee', 'Naturalist on board', 'Hydrophone to hear whale song'], durationMinutes: 120, priceFrom: 7900, times: ['09:00', '13:00'], categoryIds: ['seasonal', 'sailing']
  }),
  tour({
    id: 'circle', name: 'North Shore Circle Island Tour', slug: 'north-shore-circle-island-tour', art: ['island', 'ridge', 'reef'],
    subtitle: 'A full day on the North Shore, with lunch and a turtle beach stop',
    description: '<p>A full day around the island: the Pali lookout, the North Shore surf beaches, a shrimp truck lunch and a turtle beach stop.</p>',
    knowBefore: LAND_KBB, faq: LAND_FAQ, durationMinutes: 480, priceFrom: 15900, times: ['07:30'], categoryIds: ['land'], capacity: 24, location: PICKUP
  }),
  tour({
    id: 'charter', name: 'Private Catamaran Charter', slug: 'private-catamaran-charter', art: ['sunset', 'island', 'reef'],
    subtitle: 'Your own catamaran and crew for up to 12 guests',
    description: '<p>The whole boat, a private crew, and a route we plan with you: sunset, snorkel, whales or all three.</p>',
    durationMinutes: 180, priceFrom: 145000, priceUnit: 'group', times: ['10:00', '14:30'], categoryIds: ['private', 'sailing'], capacity: 1
  }),
  tour({
    id: 'manta', name: 'Manta Ray Night Snorkel', slug: 'manta-ray-night-snorkel-kona', art: ['night', 'reef', 'island'], source: 'resale',
    subtitle: 'Float above manta rays feeding at night off Kona',
    description: '<p>Lights on the sea floor draw plankton, and the manta rays follow. Hold a light board and watch them glide below.</p>',
    durationMinutes: 150, priceFrom: 13900, times: ['18:30'], categoryIds: ['snorkel'], capacity: 30,
    location: { name: 'Honokōhau Harbor, Kona', address: '74-380 Kealakehe Pkwy, Kailua-Kona, HI', notes: 'Check in at the Kona Reef Co. booth by the fuel dock.', pin: '19.6736, −156.0256' }
  }),
  tour({
    id: 'luau', name: 'Oceanfront Luau & Fire Show', slug: 'oceanfront-luau-fire-show', art: ['fire', 'sunset', 'island'], source: 'resale',
    subtitle: 'A beachfront feast, Polynesian dance and a fire knife show',
    description: '<p>An evening on the beach at Ko Olina: an imu feast, music from across Polynesia and a fire knife finale.</p>',
    knowBefore: ['Shows go on in light rain', 'Seating is assigned at check-in'], durationMinutes: 210, priceFrom: 17500, times: ['17:00'], categoryIds: ['culture'], capacity: 300,
    location: { name: 'Ko Olina, Oʻahu', address: 'Ko Olina Resort, Kapolei, HI', notes: 'Check in at the luau gate by Lagoon 4.', pin: '21.3390, −158.1237' }
  }),
  tour({
    id: 'kayak', name: 'Mokulua Islands Kayak Tour', slug: 'mokulua-islands-kayak-tour', art: ['kayak', 'island', 'reef'], status: 'draft',
    subtitle: 'Paddle to the twin Mokulua islands from Kailua Beach',
    durationMinutes: 240, priceFrom: 14900, times: ['08:30'], categoryIds: ['paddle'], capacity: 12,
    location: { name: 'Kailua Beach Park', address: '526 Kawailoa Rd, Kailua, HI', notes: 'Meet at the kayak trailer in the north parking lot.', pin: '21.3972, −157.7270' }
  })
];

export const SAMPLE_MENUS = {
  main: [
    { title: 'Tours', url: '/tours', items: [
      { title: 'Sailing & sunset', url: '/activities/sailing-tours' },
      { title: 'Snorkel & dive', url: '/activities/snorkel-tours' },
      { title: 'Land & hiking', url: '/activities/hiking-and-island-tours' }
    ] },
    { title: 'Whale season', url: '/activities/whale-watching' },
    { title: 'Private charters', url: '/tours/private-catamaran-charter' },
    { title: 'About', url: '/about' },
    { title: 'FAQ', url: '/faq' }
  ],
  footer: [
    { title: 'Tours', url: '/tours', items: [
      { title: 'Sailing & sunset', url: '/activities/sailing-tours' },
      { title: 'Snorkel & dive', url: '/activities/snorkel-tours' },
      { title: 'Whale season', url: '/activities/whale-watching' }
    ] },
    { title: 'Company', url: '/about', items: [
      { title: 'About us', url: '/about' },
      { title: 'FAQ', url: '/faq' },
      { title: 'Contact', url: '/contact' }
    ] }
  ]
};

const REGION: Record<string, string> = { manta: 'Kona', luau: 'Ko Olina', kayak: 'Kailua' };
const SEO_DESC: Record<string, string> = { sunset: 'Sail Waikiki at sunset on a 49-passenger catamaran with live music and two drinks included. Book online, free cancellation up to 24 hours.' };
/** The mockup's five photos per tour: [art, title, alt text]. The second one is missing its alt text on purpose. */
function galleryFor(id: string, name: string, cover: string): [string, string, string][] {
  const w = WATER.has(id);
  return [
    [cover, name, id === 'sunset' ? 'Catamaran under sail at sunset with Diamond Head behind' : `${name} with guests on board`],
    [w ? 'reef' : 'island', w ? 'Snorkel stop' : 'Lookout', ''],
    [w ? 'whale' : 'ridge', w ? 'Humpback breach' : 'Trail at dawn', w ? 'Humpback whale tail above the water' : 'Hiking trail at sunrise'],
    ['island', 'Coastline', 'Green island coastline from the water'],
    ['sunset', 'Golden hour', 'Sun low over the ocean']
  ];
}

/** Sample tours with image URLs built from a base, e.g. "/content/accounts/x/media" -> ".../sunset.svg". */
export function sampleTours(imageBase: string, now = NOW): Tour[] {
  return SAMPLE_TOURS.map(({ art, ...t }) => ({
    ...t,
    seo: { ...t.seo, title: `${t.name} | ${REGION[t.id] ?? 'Honolulu'} | Kai Ocean Adventures`, description: SEO_DESC[t.id] ?? `${t.summary} Book online, free cancellation up to 24 hours.` },
    images: galleryFor(t.id, t.name, art[0]!).map(([a, title, alt]) => ({ src: `${imageBase}/${a}.svg`, alt, title, width: 1600, height: 1000 })),
    createdAt: now,
    updatedAt: now
  }));
}
/** The mockup's category galleries (#22): [art, alt text]. The other categories have none. */
const CATEGORY_GALLERY: Record<string, [string, string][]> = {
  snorkel: [['reef', 'Green sea turtle over the reef'], ['night', 'Manta ray under the lights at night'], ['island', 'Snorkelers off the coast']],
  sailing: [['sunset', 'Catamaran sails at sunset'], ['whale', 'Humpback whale tail beside the boat']]
};
/** Sample categories in the mockup's order (`position` 0, 1, 2 …), with image URLs built from a base. */
export function sampleCategories(imageBase: string, now = NOW): Category[] {
  const img = (art: string, alt: string) => ({ src: `${imageBase}/${art}.svg`, alt, width: 1600, height: 1000 });
  return SAMPLE_CATEGORIES.map(({ art, ...c }, position) => ({ ...c, image: img(art, c.name), gallery: (CATEGORY_GALLERY[c.id] ?? []).map(([a, alt]) => img(a, alt)), position, createdAt: now, updatedAt: now }));
}

/** The add-on library. Prices in cents; image is a placeholder art name. */
export const SAMPLE_ADDONS: (Omit<Addon, 'createdAt' | 'updatedAt' | 'image'> & { art: string })[] = [
  { id: 'pickup', name: 'Waikiki hotel pickup', desc: 'Air-conditioned van from 6 Waikiki stops. Pickup 45 minutes before departure.', price: 2000, per: 'guest', max: null, stock: null, art: 'island', channels: { web: true, pos: true, resale: false }, question: 'Which pickup stop?' },
  { id: 'photo', name: 'Photo package', desc: 'Every photo our crew takes, delivered by email the next morning.', price: 3500, per: 'booking', max: 1, stock: null, art: 'sunset', channels: { web: true, pos: true, resale: true }, question: '' },
  { id: 'maitai', name: 'Mai Tai upgrade', desc: 'Two extra premium cocktails. Guests must be 21 or older.', price: 1800, per: 'guest', max: null, stock: null, art: 'fire', channels: { web: true, pos: true, resale: false }, question: '' },
  { id: 'gopro', name: 'GoPro rental', desc: 'Waterproof camera with a 64 GB card you keep.', price: 2900, per: 'item', max: 4, stock: 8, art: 'reef', channels: { web: true, pos: true, resale: false }, question: '' },
  { id: 'wetsuit', name: 'Wetsuit top', desc: 'Warmer in the water. Sizes XS to XXL.', price: 1000, per: 'item', max: null, stock: 30, art: 'reef', channels: { web: true, pos: true, resale: true }, question: 'Size for each wetsuit' },
  { id: 'catering', name: 'Catering platter', desc: 'Poke, sushi rolls and fruit for up to 12 guests.', price: 24000, per: 'booking', max: 2, stock: null, art: 'island', channels: { web: true, pos: true, resale: false }, question: '' },
  { id: 'photographer', name: 'Photographer', desc: 'A pro photographer on board for the whole charter.', price: 30000, per: 'booking', max: 1, stock: 1, art: 'sunset', channels: { web: false, pos: true, resale: false }, question: '' }
];
