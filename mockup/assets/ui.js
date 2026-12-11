/* Makana dashboard mockup: shared UI helpers, icons and scene art.
   Everything hangs off window.MK so pages can be split into files without a build step. */
window.MK = window.MK || {};
{
  const MK = window.MK;

  /* ---------- icons (24px stroke set, Lucide-style) ---------- */
  const P = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/>',
    headset: '<path d="M3 14v-2a9 9 0 0 1 18 0v2"/><path d="M21 14a2 2 0 0 1-2 2h-1v-5h1a2 2 0 0 1 2 2zM3 14a2 2 0 0 0 2 2h1v-5H5a2 2 0 0 0-2 2z"/><path d="M19 16v1a4 4 0 0 1-4 4h-3"/>',
    receipt: '<path d="M5 3h14v18l-2.5-1.5L14 21l-2-1.5L10 21l-2.5-1.5L5 21z"/><path d="M9 8h6M9 12h6M9 16h4"/>',
    calcheck: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="m9 15 2 2 4-4"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.2a6.5 6.5 0 0 1 3.5 5.8"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    userplus: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M19 8v6M16 11h6"/>',
    usercheck: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M16 11l2 2 4-4"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
    tag: '<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
    box: '<path d="m21 8-9-5-9 5v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    share: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="m8.2 10.8 7.6-3.6M8.2 13.2l7.6 3.6"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18z"/>',
    bell: '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    bars: '<path d="M3 20h18"/><rect x="5" y="11" width="3" height="6" rx="1"/><rect x="10.5" y="6" width="3" height="11" rx="1"/><rect x="16" y="9" width="3" height="8" rx="1"/>',
    sliders: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    chevr: '<path d="m9 6 6 6-6 6"/>',
    chevl: '<path d="m15 6-6 6 6 6"/>',
    chevd: '<path d="m6 9 6 6 6-6"/>',
    updown: '<path d="m7 9 5-5 5 5M7 15l5 5 5-5"/>',
    out: '<path d="M7 17 17 7M8 7h9v9"/>',
    check: '<path d="m5 12 5 5 9-10"/>',
    filter: '<path d="M3 5h18l-7 8v6l-4 2v-8z"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5M4 20h16"/>',
    upload: '<path d="M12 20V9M7 14l5-5 5 5M4 4h16"/>',
    more: '<circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
    sms: '<path d="M21 12a8 8 0 0 1-11.5 7.2L4 21l1.8-5.5A8 8 0 1 1 21 12z"/>',
    link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1"/><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>',
    copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
    card: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M2.5 10h19M6 15h4"/>',
    dollar: '<path d="M12 2v20M17 6.5C17 4.6 14.8 4 12 4S7 5 7 7.5 9.5 10.5 12 11s5 1.5 5 4-2.2 3.5-5 3.5-5-.8-5-3"/>',
    shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
    lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M15 8l2 2"/>',
    code: '<path d="m8 7-5 5 5 5M16 7l5 5-5 5"/>',
    percent: '<path d="M19 5 5 19"/><circle cx="7" cy="7" r="2.5"/><circle cx="17" cy="17" r="2.5"/>',
    building: '<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M9 7h1M14 7h1M9 11h1M14 11h1M9 15h1M14 15h1M10 21v-3h4v3"/>',
    layout: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 9v12"/>',
    server: '<rect x="3" y="4" width="18" height="7" rx="1.5"/><rect x="3" y="13" width="18" height="7" rx="1.5"/><path d="M7 7.5h.01M7 16.5h.01"/>',
    inbox: '<path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5.5 5h13L21 13v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6z"/>',
    buoy: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="m5.6 5.6 3.6 3.6M14.8 14.8l3.6 3.6M18.4 5.6l-3.6 3.6M9.2 14.8l-3.6 3.6"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m14 6 4 4"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 17-5-5L5 20"/>',
    pin: '<path d="M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4"/>',
    rocket: '<path d="M5 15c-1.5 1.5-2 5-2 5s3.5-.5 5-2"/><path d="M9 15 6 12c1-4 4-8 9-9 2-.4 4-.2 6 0 .2 2 .4 4 0 6-1 5-5 8-9 9z"/><circle cx="15" cy="9" r="2"/>',
    send: '<path d="M21 3 10 14M21 3l-7 18-4-7-7-4z"/>',
    grip: '<circle cx="9" cy="6" r="1" fill="currentColor"/><circle cx="15" cy="6" r="1" fill="currentColor"/><circle cx="9" cy="12" r="1" fill="currentColor"/><circle cx="15" cy="12" r="1" fill="currentColor"/><circle cx="9" cy="18" r="1" fill="currentColor"/><circle cx="15" cy="18" r="1" fill="currentColor"/>',
    logout: '<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H3"/>',
    swap: '<path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>',
    alert: '<path d="M12 3 2 21h20z"/><path d="M12 10v5M12 18h.01"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
    okc: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
    xc: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>',
    ticket: '<path d="M3 7a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v3a2 2 0 0 0 0 4v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-3a2 2 0 0 0 0-4z"/><path d="M14 6v2M14 11v2M14 16v2"/>',
    gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v9h14v-9M12 8v13M12 8S10.5 3.5 8 4.5 9.5 8 12 8zM12 8s1.5-4.5 4-3.5S14.5 8 12 8z"/>',
    zap: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    activity: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
    history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
    wallet: '<path d="M19 7V5a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2V6"/><path d="M16 14h.01"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
    printer: '<path d="M6 9V3h12v6M6 18H4a1 1 0 0 1-1-1v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6a1 1 0 0 1-1 1h-2"/><rect x="6" y="14" width="12" height="7" rx="1"/>',
    desktop: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
    mobile: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
    qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/>',
    star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
    palette: '<circle cx="12" cy="12" r="9"/><circle cx="8" cy="10" r="1.2"/><circle cx="12" cy="7.5" r="1.2"/><circle cx="16" cy="10" r="1.2"/><path d="M12 21a2 2 0 0 1 0-4h2a3 3 0 0 0 3-3"/>',
    doc: '<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
    cloud: '<path d="M7 18a5 5 0 1 1 1-9.9A6 6 0 0 1 19.5 10 4 4 0 0 1 18 18z"/>',
    boat: '<path d="M3 17h18l-2.5 4h-13z"/><path d="M12 3v12M12 4l7 10h-7M12 7 6 14h6"/>',
    hash: '<path d="M5 9h15M4 15h15M10 3 8 21M16 3l-2 18"/>',
    arrowup: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    arrowdown: '<path d="M12 5v14M6 13l6 6 6-6"/>',
    sidebar: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
    collapse: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M16 10l-2 2 2 2"/>',
    pin: '<path d="M9 4h6l-1 5 3 3v2H7v-2l3-3z"/><path d="M12 14v6"/>',
    text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
    para: '<path d="M4 6h16M4 10h16M4 14h16M4 18h10"/>',
    listcheck: '<path d="m3 7 2 2 3-3M3 15l2 2 3-3M11 8h10M11 16h10"/>',
    radio: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5" fill="currentColor"/>',
    toggle: '<rect x="2" y="7" width="20" height="10" rx="5"/><circle cx="16" cy="12" r="3"/>',
    weight: '<path d="M6 8h12l2 12H4z"/><circle cx="12" cy="5" r="2.5"/>',
    ruler: '<path d="M3 17 17 3l4 4L7 21z"/><path d="m7 13 2 2M10 10l2 2M13 7l2 2"/>',
    paperclip: '<path d="M20 11.5 12 19.5a5 5 0 0 1-7-7l8.5-8.5a3.5 3.5 0 0 1 5 5L10 17.5a2 2 0 0 1-3-3l7.5-7.5"/>',
    at: '<circle cx="12" cy="12" r="4"/><path d="M16 12v1.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-3.5 7.1"/>',
    keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4"/>',
    bus: '<rect x="4" y="3" width="16" height="15" rx="2"/><path d="M4 11h16M8 18v3M16 18v3M8 14.5h.01M16 14.5h.01"/>',
    calplus: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5"/>',
    repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>',
    ban: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
    cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.7 12.4a1 1 0 0 0 1 .8h9.6a1 1 0 0 0 1-.8L21 7H6"/>',
    plusc: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
    move: '<path d="M5 9 2 12l3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20"/>',
    tablet: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M11 18h2"/>',
    eyeoff: '<path d="m3 3 18 18"/><path d="M10.6 5.1A9.9 9.9 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6C3.9 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'
  };
  MK.icon = (n, c = '') => `<svg class="i ${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  MK.injectIcons = () => {
    const s = Object.entries(P).map(([k, v]) => `<symbol id="i-${k}" viewBox="0 0 24 24">${v}</symbol>`).join('');
    document.body.insertAdjacentHTML('afterbegin', `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${s}</svg>`);
  };
  // brand files: assets/brand, cut from docs/brand/makana-logo-source.png by scripts/make-logo-assets.py
  MK.logo = () => `<span class="logo" aria-hidden="true"><img src="assets/brand/makana-mark.png" alt=""></span>`;
  MK.logoFull = (reversed, cls = '') => `<img class="logo-full ${cls}" src="assets/brand/makana-logo${reversed ? '-reversed' : ''}.png" alt="Makana Marketing">`;

  /* ---------- scene art for tours (the islands' own colours) ---------- */
  let sceneN = 0;
  const S = {
    sunset: (id) => `<defs><linearGradient id="k${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e2553f"/><stop offset=".55" stop-color="#f59a5a"/><stop offset="1" stop-color="#ffd38a"/></linearGradient><linearGradient id="w${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#20607a"/><stop offset="1" stop-color="#0e2f42"/></linearGradient></defs>
      <rect width="160" height="100" fill="url(#k${id})"/><circle cx="96" cy="64" r="17" fill="#fff0c4"/><path d="M0 52c20-6 34-14 52-12s26 10 46 8 30-6 62-2v20H0z" fill="#9b3b3b" opacity=".45"/>
      <rect y="64" width="160" height="36" fill="url(#w${id})"/><path d="M80 66h32M86 71h20M90 76h12" stroke="#ffd38a" stroke-width="1.4" opacity=".7"/>
      <path d="M40 74h30l-4 5H44z" fill="#14202b"/><path d="M55 73V44l13 29zM54 72V50l-9 22z" fill="#f7efe3"/><path d="M55 44v30" stroke="#14202b" stroke-width="1"/>`,
    reef: (id) => `<defs><linearGradient id="k${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#36c2c9"/><stop offset="1" stop-color="#0b5876"/></linearGradient></defs>
      <rect width="160" height="100" fill="url(#k${id})"/><path d="M30 0h14L70 100H40zM90 0h10l22 100h-18z" fill="#fff" opacity=".08"/>
      <path d="M0 88c18-8 30-2 44-8s22 4 40-2 30 2 44-4 22 2 32 0v26H0z" fill="#0a3f55"/>
      <g transform="translate(86 46) rotate(-14)"><ellipse cx="0" cy="0" rx="22" ry="15" fill="#2f6d50"/><path d="M-12-6 0-12l12 6-2 12-10 5-10-5z" fill="#4c8a63" stroke="#244f3b" stroke-width="1.2"/><ellipse cx="26" cy="-2" rx="7" ry="5.5" fill="#6f9c78"/><path d="M-8 12-22 22M10 12l8 14M-8-12-20-24M10-13l12-12" stroke="#6f9c78" stroke-width="6" stroke-linecap="round"/></g>
      <circle cx="122" cy="28" r="2.4" fill="none" stroke="#e6fbff" opacity=".7"/><circle cx="127" cy="18" r="1.6" fill="none" stroke="#e6fbff" opacity=".7"/><circle cx="120" cy="10" r="1.1" fill="none" stroke="#e6fbff" opacity=".7"/>`,
    ridge: (id) => `<defs><linearGradient id="k${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7b98a"/><stop offset="1" stop-color="#ffe2b8"/></linearGradient></defs>
      <rect width="160" height="100" fill="url(#k${id})"/><circle cx="112" cy="46" r="11" fill="#fff4dc"/>
      <path d="M0 64 30 40l18 12 22-26 26 30 14-8 20 16 30-14v50H0z" fill="#8a8a6e"/><path d="M0 76 26 60l22 10 28-22 34 24 18-6 32 14v20H0z" fill="#5d6b50"/><path d="M0 88l40-10 30 6 34-10 56 10v16H0z" fill="#3b4a36"/>
      <path d="M56 79l2-6 2 6" stroke="#2a2a22" stroke-width="1.4" fill="none"/>`,
    whale: (id) => `<defs><linearGradient id="k${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfe8f1"/><stop offset="1" stop-color="#9bcde0"/></linearGradient><linearGradient id="w${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2d7aa0"/><stop offset="1" stop-color="#173f5c"/></linearGradient></defs>
      <rect width="160" height="100" fill="url(#k${id})"/><path d="M0 54c30-4 50-10 70-8s30 6 50 4 30-2 40 0v10H0z" fill="#6aa7b8" opacity=".6"/><rect y="58" width="160" height="42" fill="url(#w${id})"/>
      <path d="M78 62c-2-10-8-16-20-20 8 0 16 2 20 8 4-6 12-8 20-8-12 4-18 10-20 20z" fill="#1d3346"/><path d="M60 64c10 3 26 3 36 0" stroke="#e8f6fb" stroke-width="2" fill="none" opacity=".8"/>
      <path d="M20 74h18M110 80h26M40 88h20" stroke="#9fd0e2" stroke-width="1.2" opacity=".5"/>`,
    island: (id) => `<defs><linearGradient id="k${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a9dcea"/><stop offset="1" stop-color="#e4f5f6"/></linearGradient></defs>
      <rect width="160" height="100" fill="url(#k${id})"/><rect y="62" width="160" height="38" fill="#1f8db3"/><path d="M0 72h160v28H0z" fill="#17739a"/>
      <path d="M20 64c14-30 40-40 60-36s34 18 46 36z" fill="#3e7c4f"/><path d="M50 64c10-16 22-22 34-20s22 10 28 20z" fill="#2f6340"/>
      <path d="M120 66c-1-14 1-22 6-30" stroke="#5b4630" stroke-width="2.4" fill="none"/><path d="M126 36c-8-2-14 2-16 6 6-4 12-4 16-6zm0 0c6-6 14-6 18-2-6-2-12 0-18 2zm0 0c2 6 0 12-4 16 2-6 2-12 4-16zm0 0c8 2 12 8 12 12-4-6-8-10-12-12z" fill="#2f6340"/>`,
    night: (id) => `<defs><linearGradient id="k${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#14305a"/><stop offset="1" stop-color="#050f22"/></linearGradient></defs>
      <rect width="160" height="100" fill="url(#k${id})"/><path d="M60 0h40l30 100H30z" fill="#9fd7ff" opacity=".1"/><circle cx="130" cy="16" r="6" fill="#f3f0d8" opacity=".85"/>
      <path d="M80 50c-20-4-34 4-44 14 12-4 22-4 30 0l14 18 14-18c8-4 18-4 30 0-10-10-24-18-44-14z" fill="#a9c6e6" opacity=".85"/><path d="M80 82l2 14" stroke="#a9c6e6" stroke-width="1.4" opacity=".8"/>
      <g fill="#cfe9ff" opacity=".6"><circle cx="30" cy="30" r=".9"/><circle cx="50" cy="20" r=".7"/><circle cx="110" cy="34" r=".8"/><circle cx="20" cy="70" r=".7"/><circle cx="140" cy="60" r=".9"/></g>`,
    fire: (id) => `<defs><linearGradient id="k${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a2250"/><stop offset=".6" stop-color="#b0473a"/><stop offset="1" stop-color="#f08a4b"/></linearGradient><radialGradient id="g${id}"><stop offset="0" stop-color="#ffe08a"/><stop offset="1" stop-color="#ff7a3a" stop-opacity="0"/></radialGradient></defs>
      <rect width="160" height="100" fill="url(#k${id})"/><rect y="78" width="160" height="22" fill="#1d1420"/>
      <circle cx="80" cy="66" r="26" fill="url(#g${id})"/><path d="M80 44c6 10 10 14 8 22-1 6-6 10-8 10s-7-4-8-10c-2-8 2-12 8-22z" fill="#ffb347"/><path d="M80 56c3 5 5 8 4 12-1 3-3 4-4 4s-3-1-4-4c-1-4 1-7 4-12z" fill="#fff0b0"/>
      <path d="M30 80V56M130 80V52" stroke="#1d1420" stroke-width="2.4"/><path d="M30 56c-6-6-14-6-18-2 6-2 12-2 18 2zm0 0c4-8 12-10 16-8-6 0-12 4-16 8zm100-4c-6-6-14-6-18-2 6-2 12-2 18 2zm0 0c4-8 12-10 16-8-6 0-12 4-16 8z" fill="#1d1420"/>`,
    kayak: (id) => `<defs><linearGradient id="k${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#bfe6ee"/><stop offset="1" stop-color="#f1f8f4"/></linearGradient></defs>
      <rect width="160" height="100" fill="url(#k${id})"/><rect y="56" width="160" height="44" fill="#22a3b8"/><path d="M0 70h160v30H0z" fill="#1a8aa3"/>
      <path d="M86 58c4-14 14-20 24-18s16 10 18 18z" fill="#5b8a5f"/><path d="M118 58c2-8 8-12 14-11s10 6 11 11z" fill="#4c7a52"/>
      <path d="M30 80c14 4 40 4 54 0-14-3-40-3-54 0z" fill="#f2b632"/><path d="M50 66l18 20" stroke="#2a2a2a" stroke-width="1.6"/><circle cx="58" cy="74" r="3" fill="#d23f22"/>`
  };
  MK.scene = (kind) => {
    const id = 'sc' + (++sceneN);
    return `<svg class="scene" viewBox="0 0 160 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${(S[kind] || S.island)(id)}</svg>`;
  };

  /* ---------- formatting ---------- */
  MK.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  MK.money = (n, cents) => (n < 0 ? '−' : '') + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });
  MK.compact = (n) => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + 'M' : n >= 1e4 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K' : n.toLocaleString('en-US');
  MK.n = (n) => Number(n).toLocaleString('en-US');
  MK.pct = (n, d = 1) => (n * 100).toFixed(d) + '%';

  /* ---------- dates (always local) ---------- */
  const T0 = new Date(); T0.setHours(0, 0, 0, 0);
  MK.today = T0;
  MK.addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  MK.dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  MK.sameDay = (a, b) => MK.dayKey(a) === MK.dayKey(b);
  MK.fmtDate = (d, o = { month: 'short', day: 'numeric' }) => d.toLocaleDateString('en-US', o);
  MK.fmtDay = (d) => d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  MK.rel = (mins) => mins < 1 ? 'just now' : mins < 60 ? `${Math.round(mins)} min ago` : mins < 1440 ? `${Math.round(mins / 60)} hr ago` : `${Math.round(mins / 1440)} d ago`;
  MK.time12 = (t) => { const [h, m] = t.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };

  /* ---------- seeded random ---------- */
  MK.rng = (seed) => { let s = (Math.abs(seed) % 2147483646) + 1; return () => (s = s * 16807 % 2147483647) / 2147483647; };
  MK.hash = (str) => { let h = 7; for (const c of String(str)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };

  /* ---------- components ---------- */
  const AVC = ['#b8452e', '#2c6e8f', '#6a5a9a', '#2f7a5a', '#a2632a', '#55606e', '#9a3f6a', '#3f6f2f'];
  MK.initials = (n) => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  MK.av = (name, cls = '') => `<span class="av ${cls}" style="--avc:${AVC[MK.hash(name) % AVC.length]}">${MK.esc(MK.initials(name))}</span>`;
  MK.pill = (text, tone = 'mute', plain) => `<span class="pill t-${tone}${plain ? ' plain' : ''}">${MK.esc(text)}</span>`;
  MK.btn = (label, o = {}) => {
    const attrs = Object.entries(o.data || {}).map(([k, v]) => ` data-${k}="${MK.esc(v)}"`).join('');
    const inner = `${o.icon ? MK.icon(o.icon) : ''}${label ? `<span>${label}</span>` : ''}`;
    const cls = `btn ${o.kind || ''} ${o.size || ''} ${o.cls || ''}`.trim();
    return o.href ? `<a class="${cls}" href="${o.href}"${o.title ? ` title="${o.title}"` : ''}>${inner}</a>`
      : `<button class="${cls}" type="button"${o.act ? ` data-act="${o.act}"` : ''}${attrs}${o.title ? ` title="${o.title}" aria-label="${o.title}"` : ''}${o.disabled ? ' disabled' : ''}>${inner}</button>`;
  };
  MK.ph = (title, sub, actions = '') => `<div class="ph"><div class="t"><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>${actions ? `<div class="row">${actions}</div>` : ''}</div>`;
  MK.card = (title, body, o = {}) => `<section class="card ${o.cls || ''}"${o.id ? ` id="${o.id}"` : ''}>${title ? `<div class="card-h"><h2>${title}</h2>${o.actions || ''}</div>` : ''}<div class="card-b ${o.flush ? 'flush' : ''}">${body}</div>${o.foot ? `<div class="card-f">${o.foot}</div>` : ''}</section>`;
  const strip = (h) => String(h ?? '').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();
  MK.strip = strip;
  const sortKey = (v) => {
    if (v == null) return '';
    if (typeof v === 'number') return v;
    if (v instanceof Date) return v.getTime();
    const t = String(v).trim();
    if (/^[−-]?\$?[\d,]+(\.\d+)?%?$/.test(t)) return parseFloat(t.replace(/[$,%]/g, '').replace('−', '-'));
    return t.toLowerCase();
  };
  const cmp = (a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'en', { numeric: true }));
  /* Tables sort by any column: click a header (or use the Sort menu on phones). Columns can give a sort value with s(row),
     d:1 to sort high-to-low first, dt:1 for dates, ns:1 to opt out. The choice is kept per table for the session. */
  MK.table = (cols, rows, o = {}) => {
    const tid = o.id || 't' + MK.hash(cols.map((c) => c.l).join('|'));
    const can = (c) => o.sortable !== false && c.l && !c.ns;
    const st = ((MK.ui && MK.ui.sort) || {})[tid] || o.sort || null;
    let list = rows.map((r, i) => ({ r, i }));
    if (st && cols[st[0]] && can(cols[st[0]])) {
      const c = cols[st[0]];
      const keyed = list.map((x) => [sortKey(c.s ? c.s(x.r) : c.k != null ? x.r[c.k] : strip(c.f ? c.f(x.r, x.i) : '')), x]);
      keyed.sort((a, b) => (st[1] === 'desc' ? -1 : 1) * cmp(a[0], b[0]) || a[1].i - b[1].i);
      list = keyed.map((k) => k[1]);
    }
    if (o.limit) list = list.slice(0, o.limit);
    const first = (c) => (c.d || c.dt || c.r ? 'desc' : 'asc');
    const head = cols.map((c, j) => {
      const on = st && st[0] === j;
      return `<th class="${c.r ? 'r' : ''}"${on ? ` aria-sort="${st[1] === 'asc' ? 'ascending' : 'descending'}"` : ''}>${can(c) ? `<button type="button" class="th-b" data-act="sort" data-tid="${tid}" data-i="${j}" data-d="${first(c)}">${c.l}${MK.icon(on ? (st[1] === 'asc' ? 'arrowup' : 'arrowdown') : 'updown')}</button>` : c.l}</th>`;
    }).join('');
    const body = list.map(({ r, i }) => {
      const href = o.href ? o.href(r) : null; const act = o.act ? o.act(r) : null;
      return `<tr class="${href || act ? 'link' : ''}"${href ? ` data-href="${href}"` : ''}${act ? ` data-act="${act[0]}" data-id="${MK.esc(act[1])}"` : ''}>${cols.map((c, j) => `<td class="${c.r ? 'r' : ''} ${j === 0 && o.stack !== false ? 'lead' : ''}" data-l="${MK.esc(strip(c.l))}"><div class="cv">${c.f ? c.f(r, i) : MK.esc(r[c.k])}</div></td>`).join('')}</tr>`;
    }).join('');
    const words = (c) => (c.dt ? ['newest first', 'oldest first'] : c.d || c.r ? ['high to low', 'low to high'] : ['Z to A', 'A to Z']);
    const msort = o.stack !== false && o.sortable !== false && rows.length > 4
      ? `<label class="msort">Sort by<select class="sel" data-sort-tid="${tid}">${st ? '' : '<option value="">Default</option>'}${cols.map((c, j) => can(c) ? ['desc', 'asc'].map((d, k) => `<option value="${j}:${d}"${st && st[0] === j && st[1] === d ? ' selected' : ''}>${MK.esc(strip(c.l))}, ${words(c)[k]}</option>`).join('') : '').join('')}</select></label>` : '';
    return `${msort}<div class="tw"><table class="tbl ${o.stack === false ? '' : 'stk'}" data-tid="${tid}"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>${o.empty && !rows.length ? o.empty : ''}`;
  };
  MK.seg = (group, items, on) => `<div class="seg" role="tablist">${items.map(([k, l]) => `<button type="button" class="${k === on ? 'on' : ''}" data-act="seg" data-group="${group}" data-v="${k}">${l}</button>`).join('')}</div>`;
  MK.tabs = (group, items, on) => `<div class="tabs" role="tablist">${items.map(([k, l, n]) => `<button type="button" class="${k === on ? 'on' : ''}" data-act="seg" data-group="${group}" data-v="${k}">${l}${n != null ? `<span class="n">${n}</span>` : ''}</button>`).join('')}</div>`;
  MK.field = (label, control, hint, cls = '') => `<div class="field ${cls}">${label ? `<label>${label}</label>` : ''}${control}${hint ? `<span class="hint">${hint}</span>` : ''}</div>`;
  MK.input = (id, v = '', o = {}) => `<input class="in" ${id ? `id="${id}" ` : ''}value="${MK.esc(v)}"${o.type ? ` type="${o.type}"` : ''}${o.ph ? ` placeholder="${MK.esc(o.ph)}"` : ''}${o.ro ? ' readonly' : ''}${o.tb ? ` data-tb="${o.tb}"` : ''}${o.attrs || ''}${o.style ? ` style="${o.style}"` : ''}>`;
  MK.ta = (id, v = '', o = {}) => `<textarea class="ta" ${id ? `id="${id}" ` : ''}${o.ph ? `placeholder="${MK.esc(o.ph)}" ` : ''}${o.tb ? `data-tb="${o.tb}" ` : ''}style="min-height:${o.h || 96}px">${MK.esc(v)}</textarea>`;
  MK.check = (label, on, o = {}) => `<label class="row tight" style="font-weight:500;flex-wrap:nowrap;cursor:pointer"><input type="checkbox" class="cb"${on ? ' checked' : ''}${o.attrs || ''}>${label}</label>`;
  MK.rte = (html, o = {}) => `<div class="rte"><div class="rte-bar">${['B', 'I', 'H2', 'H3'].map((b) => `<button type="button" tabindex="-1">${b}</button>`).join('')}<button type="button" tabindex="-1" aria-label="List">${MK.icon('list', 'sm')}</button><button type="button" tabindex="-1" aria-label="Link">${MK.icon('link', 'sm')}</button></div><div class="rte-body" contenteditable="true"${o.h ? ` style="min-height:${o.h}px"` : ''}${o.label ? ` aria-label="${MK.esc(o.label)}"` : ''}>${html}</div></div>`;
  /* QR-style ticket code: a seeded pattern, not a real QR encoding */
  MK.qr = (seed) => {
    const n = 25, r = MK.rng(MK.hash(seed)); let p = '';
    const inF = (x, y) => (x < 8 && y < 8) || (x > 16 && y < 8) || (x < 8 && y > 16);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!inF(x, y) && r() > 0.52) p += `M${x} ${y}h1v1h-1z`;
    const f = (x, y) => `<rect x="${x}" y="${y}" width="7" height="7" fill="#18181b"/><rect x="${x + 1}" y="${y + 1}" width="5" height="5" fill="#fff"/><rect x="${x + 2}" y="${y + 2}" width="3" height="3" fill="#18181b"/>`;
    return `<svg viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="Ticket code"><path d="${p}" fill="#18181b"/>${f(0, 0)}${f(18, 0)}${f(0, 18)}</svg>`;
  };
  MK.select = (id, opts, v) => `<select class="sel" id="${id}">${opts.map((o) => `<option${o === v ? ' selected' : ''}>${MK.esc(o)}</option>`).join('')}</select>`;
  MK.sw = (id, on, label = '') => `<input type="checkbox" role="switch" class="sw" id="${id}"${on ? ' checked' : ''}${label ? ` aria-label="${MK.esc(label)}"` : ''}>`;
  MK.toggleRow = (id, title, sub, on) => `<div class="toggle-row"><div class="tx"><b>${title}</b>${sub ? `<span>${sub}</span>` : ''}</div>${MK.sw(id, on, title)}</div>`;
  MK.meter = (v, cls = '') => `<div class="meter ${cls}${v >= 1 ? ' full' : ''}"><i style="width:${Math.min(100, Math.round(v * 100))}%"></i></div>`;
  MK.callout = (html, tone = 'info', ic = 'info') => `<div class="callout t-${tone}">${MK.icon(ic)}<div>${html}</div></div>`;
  MK.code = (txt) => `<div class="code">${MK.btnCopy()}${txt}</div>`;
  MK.btnCopy = () => `<button class="copy" type="button" data-act="copy">Copy</button>`;
  MK.spark = (vals, tone = 'var(--accent)') => {
    const W = 160, H = 26, max = Math.max(...vals), min = Math.min(...vals);
    const pts = vals.map((v, i) => `${(i / (vals.length - 1)) * W},${H - 2 - ((v - min) / (max - min || 1)) * (H - 4)}`).join(' ');
    return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${tone}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>`;
  };
  MK.kpi = (l, v, d, up, spark) => `<div class="kpi"><span class="l">${l}</span><span class="v">${v}</span>${d ? `<span class="d ${up ? 'up' : 'down'}">${d}</span>` : ''}${spark ? MK.spark(spark) : ''}</div>`;
  MK.empty = (ic, title, sub, action = '') => `<div style="display:grid;justify-items:center;text-align:center;gap:8px;padding:40px 16px"><span class="ico-tile" style="width:48px;height:48px">${MK.icon(ic, 'lg')}</span><h3>${title}</h3><p class="muted" style="max-width:46ch">${sub}</p>${action}</div>`;
}
