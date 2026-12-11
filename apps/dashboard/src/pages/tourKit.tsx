/** Pieces the tours list and the tour editor share: status labels, readiness checks, the rich text box and date helpers. */
import { useEffect, useRef } from 'react';
import type { Category, Tour } from '@makana/core';
import { Icon } from '../ui.tsx';

export const STATUS_LABEL: Record<Tour['status'], string> = { active: 'Active', draft: 'Draft', archived: 'Archived' };
export const STATUS_TONE: Record<Tour['status'], string> = { active: 'ok', draft: 'mute', archived: 'mute' };
export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "2 hr", "2.5 hr", "45 min". */
export const dur = (m: number) => (m < 60 ? `${m} min` : `${Math.round((m / 60) * 100) / 100} hr`);
/** Reads "2 hr", "2.5 hours", "90 min", "1 hr 30 min" back into minutes. */
export function parseDur(s: string): number | null {
  const t = s.toLowerCase().trim();
  const hm = /^(\d+(?:\.\d+)?)\s*h(?:ou)?r?s?\s*(?:(\d+)\s*m(?:in)?s?)?$/.exec(t);
  if (hm) return Math.round(Number(hm[1]) * 60 + Number(hm[2] ?? 0));
  const m = /^(\d+)\s*m(?:in(?:ute)?s?)?$/.exec(t);
  if (m) return Number(m[1]);
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 60) : null;
}
export const priceUnitLabel = (t: Pick<Tour, 'priceUnit'>) => (t.priceUnit === 'group' ? 'per boat' : 'from');
export const timesOf = (t: Tour) => (t.times.length ? t.times : [...new Set(t.schedules.flatMap((s) => s.times))]);
export const cover = (t: Pick<Tour, 'images'>) => t.images[0]?.src ?? '';

/** The six things a draft needs before it can go on sale. */
export function readiness(t: Tour, cats: Category[]) {
  const cat = cats.find((c) => c.id === t.categoryIds[0]);
  const checks: { key: string; label: string; ok: boolean; detail: string }[] = [
    { key: 'content', label: 'Content', ok: !!t.description.replace(/<[^>]+>/g, '').trim() && !!t.subtitle, detail: t.description ? `Name, subtitle, description, ${t.images.length} photos` : 'Add a description' },
    { key: 'photos', label: 'Photos', ok: t.images.length >= 3 && t.images.every((i) => !!i.alt), detail: t.images.length < 3 ? 'Add at least 3 photos' : t.images.some((i) => !i.alt) ? `${t.images.filter((i) => !i.alt).length} photo${t.images.filter((i) => !i.alt).length === 1 ? '' : 's'} missing alt text` : `${t.images.length} photos, all with alt text` },
    { key: 'availability', label: 'Availability', ok: t.priceUnit === 'group' || t.schedules.length > 0, detail: t.schedules[0] ? `${t.schedules[0].dows.length === 7 ? 'Daily' : 'Some days'} at ${t.schedules[0].times.map(time12).join(', ')} · ${t.schedules[0].cap} seats` : 'Add a schedule' },
    { key: 'pricing', label: 'Pricing', ok: t.priceUnit === 'group' ? t.priceFrom > 0 : t.tickets.some((k) => k.on && k.price > 0), detail: t.priceUnit === 'group' ? `${money(t.priceFrom)} per boat` : t.tickets.filter((k) => k.on && k.price > 0).slice(0, 2).map((k) => `${k.name} ${money(k.price)}`).join(' · ') || 'Add a ticket type' },
    { key: 'category', label: 'Category', ok: !!cat && cat.status === 'published', detail: !cat ? 'Pick a category' : cat.status === 'published' ? cat.name : `${cat.name} is hidden` },
    { key: 'pages', label: 'Pages', ok: !!t.slug && !!t.seo.title, detail: `/tours/${t.slug}` }
  ];
  return { checks, done: checks.filter((c) => c.ok).length };
}

/* ---------- dates as "YYYY-MM-DD" strings ---------- */

const D = (k: string) => {
  const [y, m, d] = k.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d));
};
const K = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (k: string, n: number) => {
  const d = D(k);
  d.setUTCDate(d.getUTCDate() + n);
  return K(d);
};
export const dowOf = (k: string) => D(k).getUTCDay();
export const daysBetween = (a: string, b: string) => Math.round((D(b).getTime() - D(a).getTime()) / 864e5);
export const monthStart = (k: string, offset = 0) => {
  const d = D(k);
  return K(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1)));
};
export const fmtK = (k: string, o: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' }) => D(k).toLocaleDateString('en-US', { ...o, timeZone: 'UTC' });
/** "12-25" closures read as "Dec 25"; full dates as "Dec 25, 2026". */
export const fmtClosure = (s: string) => (s.length === 5 ? fmtK(`2000-${s}`, { month: 'short', day: 'numeric' }) : fmtK(s));
export const time12 = (t: string) => {
  const [h, m] = t.split(':').map(Number) as [number, number];
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
export const money = (cents: number, withCents = false) => {
  const v = cents / 100;
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: withCents || cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
};

/* ---------- rich text ---------- */

/** The mockup's rich text box: bold, italic, two heading sizes, lists and links. The API sanitizes what's saved. */
export function RichText({ value, onChange, minHeight = 140, label, disabled }: { value: string; onChange: (v: string) => void; minHeight?: number; label?: string; disabled?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.innerHTML !== value && document.activeElement !== ref.current) ref.current.innerHTML = value;
  }, [value]);
  const cmd = (c: string, arg?: string) => {
    ref.current?.focus();
    document.execCommand(c, false, arg);
    onChange(ref.current?.innerHTML ?? '');
  };
  const b = (label: string, run: () => void, aria?: string, icon?: string) => (
    <button type="button" tabIndex={-1} aria-label={aria} disabled={disabled} onMouseDown={(e) => (e.preventDefault(), run())}>
      {icon ? <Icon n={icon} cls="sm" /> : label}
    </button>
  );
  return (
    <div className="rte" style={disabled ? { opacity: 0.75 } : undefined}>
      {!disabled && (
        <div className="rte-bar">
          {b('B', () => cmd('bold'))}
          {b('I', () => cmd('italic'))}
          {b('H2', () => cmd('formatBlock', 'h2'))}
          {b('H3', () => cmd('formatBlock', 'h3'))}
          {b('', () => cmd('insertUnorderedList'), 'List', 'list')}
          {b('', () => {
            const url = prompt('Link address (https://… or /page)');
            if (url) cmd('createLink', url);
          }, 'Link', 'link')}
        </div>
      )}
      <div className="rte-body" ref={ref} contentEditable={!disabled} suppressContentEditableWarning aria-label={label} style={{ minHeight }} onInput={(e) => onChange((e.target as HTMLDivElement).innerHTML)} />
    </div>
  );
}

/** A tour or media image filling its box, like the mockup's scene illustrations. */
export const Scene = ({ src, alt = '' }: { src?: string; alt?: string }) => (src ? <img className="scene" src={src} alt={alt} loading="lazy" style={{ objectFit: 'cover' }} /> : <span className="scene" style={{ background: 'var(--panel-2)' }} />);

/** Today as "YYYY-MM-DD" in a time zone. */
export const todayIn = (tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
/** The small × button on list rows. */
export const XBtn = ({ onClick, label = 'Remove' }: { onClick: () => void; label?: string }) => (
  <button type="button" className="x-btn" aria-label={label} onClick={onClick}>
    <Icon n="x" cls="sm" />
  </button>
);
/** "+15%" / "−10%". */
export const signed = (pct: number) => `${pct >= 0 ? '+' : '−'}${Math.abs(pct)}%`;
export const LANGS: Record<string, string> = { en: 'English', ja: '日本語', es: 'Español', fr: 'Français', de: 'Deutsch', ko: '한국어', zh: '中文', pt: 'Português' };
