/**
 * Placeholder art for themes, the same island scenes as the mockup. Themes print them with
 * {{ 'sunset' | placeholder_svg_tag: 'class-name' }} when a section has no image yet.
 */
const SCENES: Record<string, (id: string) => string> = {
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

export const PLACEHOLDERS = Object.keys(SCENES);

let n = 0;
export function placeholderSvg(kind: string, cls = ''): string {
  const id = 'ph' + (++n).toString(36);
  const art = (SCENES[kind] ?? SCENES.island)(id);
  return `<svg class="placeholder-svg${cls ? ' ' + cls : ''}" viewBox="0 0 160 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">${art}</svg>`;
}

/** A standalone SVG file of a scene, for seeding sample tour photos. */
export function placeholderFile(kind: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 100" width="1600" height="1000" preserveAspectRatio="xMidYMid slice">${(SCENES[kind] ?? SCENES.island)('a')}</svg>`;
}
