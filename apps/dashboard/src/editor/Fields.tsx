/** Inputs for every theme setting type, driven by the section's {% schema %}. */
import { useState } from 'react';
import type { Category, Menu, Page, Tour } from '../api.ts';
import { Btn, Field, Icon, IconBtn, PopMenu, Seg, Thumb } from '../ui.tsx';
import { MediaPicker } from '../pages/Media.tsx';
import { RichText } from '../pages/Tours.tsx';
import type { SettingDef } from './model.ts';

export interface FieldCtx {
  tours: Tour[];
  categories: Category[];
  pages: Page[];
  menus: Menu[];
  links: { title: string; url: string; kind: string }[];
  schemes: { id: string; name: string; settings: Record<string, string> }[];
  fonts: string[];
  /** "tour", "category" or other: decides which dynamic values can be inserted. */
  kind: string;
}

const DYNAMIC: Record<string, [string, string][]> = {
  tour: [
    ['{{ tour.name }}', 'Tour name'],
    ['{{ tour.subtitle }}', 'Subtitle'],
    ['{{ tour.duration }}', 'Duration'],
    ['{{ tour.price | money }}', 'Price from'],
    ['{{ tour.location.name }}', 'Meeting point'],
    ['{{ site.name }}', 'Business name']
  ],
  category: [
    ['{{ category.name }}', 'Category name'],
    ['{{ category.description }}', 'Description'],
    ['{{ category.tours.size }}', 'Number of tours'],
    ['{{ site.name }}', 'Business name']
  ],
  other: [
    ['{{ site.name }}', 'Business name'],
    ['{{ site.phone }}', 'Phone'],
    ['{{ site.email }}', 'Email'],
    ['{{ tours.size }}', 'Number of tours']
  ]
};

const isDynamic = (v: unknown) => typeof v === 'string' && /^\s*\{\{[^}]+\}\}\s*$/.test(v);

export function SettingField({ def, value, onChange, ctx }: { def: SettingDef; value: unknown; onChange: (v: unknown) => void; ctx: FieldCtx }) {
  const [pick, setPick] = useState(false);
  const label = def.label ?? def.id;
  const hint = def.info;
  const str = value == null ? '' : String(value);
  const dyn = (DYNAMIC[ctx.kind] ?? DYNAMIC.other).filter(Boolean);
  const insert = (
    <PopMenu
      align="right"
      items={[{ heading: 'Insert a dynamic value' }, ...dyn.map(([v, l]) => ({ label: l, sub: v, onClick: () => onChange(str && !isDynamic(str) ? `${str} ${v}` : v) }))]}
      trigger={({ toggle, ref, open }) => (
        <button type="button" className="dyn-b" onClick={toggle} ref={ref} aria-expanded={open || undefined} title="Insert a dynamic value" aria-label={`Insert a dynamic value for ${label}`}>
          <Icon n="zap" cls="sm" />
        </button>
      )}
    />
  );
  switch (def.type) {
    case 'header':
      return <div className="ins-gh" style={{ marginTop: 6 }}>{def.content}</div>;
    case 'paragraph':
      return <p className="notice">{def.content}</p>;
    case 'text':
    case 'inline_richtext':
      if (isDynamic(value)) {
        const found = dyn.find(([v]) => v.replace(/\s/g, '') === str.replace(/\s/g, ''));
        return (
          <Field label={label} hint={hint}>
            <div className="dyn">
              <Icon n="zap" cls="sm" />
              <span>
                <b>{found?.[1] ?? 'Dynamic value'}</b>
                <small>{str}</small>
              </span>
              <IconBtn cls="tb" n="x" title="Disconnect" onClick={() => onChange('')} />
            </div>
          </Field>
        );
      }
      return (
        <Field label={label} hint={hint}>
          <div className="dyn-w">
            <input className="in" value={str} placeholder={def.placeholder} onChange={(e) => onChange(e.target.value)} />
            {insert}
          </div>
        </Field>
      );
    case 'textarea':
      return (
        <Field label={label} hint={hint}>
          <div className="dyn-w">
            <textarea className="ta" value={str} placeholder={def.placeholder} onChange={(e) => onChange(e.target.value)} style={{ minHeight: 84 }} />
            {insert}
          </div>
        </Field>
      );
    case 'richtext':
      return (
        <Field label={label} hint={hint}>
          <RichText value={str} onChange={onChange} minHeight={90} />
        </Field>
      );
    case 'html':
    case 'liquid':
      return (
        <Field label={label} hint={hint ?? (def.type === 'liquid' ? 'Liquid works here, for example {{ site.name }}. Scripts are removed; put them in assets/theme.js in Code.' : 'Scripts are removed.')}>
          <textarea className="ta mono" value={str} spellCheck={false} onChange={(e) => onChange(e.target.value)} style={{ minHeight: 160 }} />
        </Field>
      );
    case 'url':
    case 'video_url':
      return (
        <Field label={label} hint={hint}>
          <div className="affix">
            <span><Icon n="link" cls="sm" /></span>
            <input className="in" value={str} placeholder={def.placeholder ?? '/page or https://'} list={def.type === 'url' ? 'ed-links' : undefined} onChange={(e) => onChange(e.target.value)} />
          </div>
        </Field>
      );
    case 'checkbox':
      return (
        <label className="ins-ck">
          <input type="checkbox" className="cb" checked={value === true || value === 'true'} onChange={(e) => onChange(e.target.checked)} />
          <span>{label}</span>
        </label>
      );
    case 'range': {
      const n = Number(value ?? def.min ?? 0);
      return (
        <Field label={label} hint={hint}>
          <div className="ins-rng">
            <input type="range" min={def.min} max={def.max} step={def.step ?? 1} value={n} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} />
            <output>
              {n}
              {def.unit ?? ''}
            </output>
          </div>
        </Field>
      );
    }
    case 'number':
      return (
        <Field label={label} hint={hint}>
          <input className="in" type="number" value={str} placeholder={def.placeholder} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} />
        </Field>
      );
    case 'select':
    case 'radio': {
      const opts = def.options ?? [];
      if (opts.length <= 3 && opts.every((o) => o.label.length < 14))
        return (
          <Field label={label} hint={hint}>
            <Seg value={str} onChange={onChange} options={opts.map((o) => [o.value, o.label])} cls="ed-seg" />
          </Field>
        );
      return (
        <Field label={label} hint={hint}>
          <select className="sel" value={str} onChange={(e) => onChange(e.target.value)}>
            {opts.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
      );
    }
    case 'text_alignment':
      return (
        <Field label={label} hint={hint}>
          <Seg value={str || 'left'} onChange={onChange} options={[['left', 'Left'], ['center', 'Centre'], ['right', 'Right']]} cls="ed-seg" />
        </Field>
      );
    case 'color':
    case 'color_background':
      return (
        <label className="ins-col">
          <input type="color" value={/^#[0-9a-f]{6}$/i.test(str) ? str : '#000000'} onChange={(e) => onChange(e.target.value)} aria-label={label} />
          <span>
            <b>{label}</b>
            {hint && <small>{hint}</small>}
          </span>
          <code>{str || 'none'}</code>
        </label>
      );
    case 'color_scheme':
      return (
        <Field label={label} hint={hint}>
          <div className="sch-pick">
            {ctx.schemes.map((s) => (
              <button key={s.id} type="button" className={str === s.id ? 'on' : ''} onClick={() => onChange(s.id)} title={s.name}>
                <span style={{ background: s.settings.background, color: s.settings.text }}>Aa</span>
                {s.name}
              </button>
            ))}
          </div>
        </Field>
      );
    case 'font_picker':
      return (
        <Field label={label} hint={hint}>
          <select className="sel" value={str} onChange={(e) => onChange(e.target.value)} style={{ fontFamily: str }}>
            {ctx.fonts.map((f) => (
              <option key={f} value={f} style={{ fontFamily: f }}>
                {f}
              </option>
            ))}
          </select>
        </Field>
      );
    case 'image_picker':
      return (
        <Field label={label} hint={hint}>
          <div className="ins-img">
            <Thumb src={str || null} />
            <span>
              <b>{str ? decodeURIComponent(str.split('/').pop() ?? '') : 'No image'}</b>
              <small>{str ? 'From your photos' : 'The theme shows a placeholder'}</small>
            </span>
            {str && <IconBtn cls="tb" n="x" title="Remove image" onClick={() => onChange('')} />}
            <Btn size="sm" onClick={() => setPick(true)}>
              {str ? 'Change' : 'Choose'}
            </Btn>
          </div>
          {pick && (
            <MediaPicker
              onClose={() => setPick(false)}
              onPick={([m]) => {
                onChange(m.url);
                setPick(false);
              }}
            />
          )}
        </Field>
      );
    case 'tour':
      return (
        <Field label={label} hint={hint}>
          <select className="sel" value={str} onChange={(e) => onChange(e.target.value)}>
            <option value="">Choose a tour</option>
            {ctx.tours.map((t) => (
              <option key={t.id} value={t.slug}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
      );
    case 'category':
      return (
        <Field label={label} hint={hint}>
          <select className="sel" value={str} onChange={(e) => onChange(e.target.value)}>
            <option value="">Choose a category</option>
            {ctx.categories.map((c) => (
              <option key={c.id} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
      );
    case 'tour_list':
    case 'category_list': {
      const list = Array.isArray(value) ? (value as string[]) : [];
      const all = def.type === 'tour_list' ? ctx.tours.map((t) => [t.slug, t.name, t.id] as const) : ctx.categories.map((c) => [c.slug, c.name, c.id] as const);
      const name = (k: string) => all.find((x) => x[0] === k || x[2] === k)?.[1] ?? k;
      return (
        <Field label={label} hint={hint ?? (list.length ? undefined : 'None chosen. The section decides what to show.')}>
          <div className="stack sm">
            {list.map((k, i) => (
              <div className="menu-r" key={k}>
                <Icon n={def.type === 'tour_list' ? 'compass' : 'layers'} cls="sm" />
                <span style={{ flex: 1, fontSize: 13.5 }}>{name(k)}</span>
                {i > 0 && <IconBtn cls="tb" n="arrowup" title="Move up" onClick={() => onChange(list.map((x, j) => (j === i - 1 ? k : j === i ? list[i - 1] : x)))} />}
                <IconBtn cls="tb" n="x" title="Remove" onClick={() => onChange(list.filter((x) => x !== k))} />
              </div>
            ))}
            <select className="sel" value="" onChange={(e) => e.target.value && onChange([...list, e.target.value])} aria-label={`Add to ${label}`}>
              <option value="">Add {def.type === 'tour_list' ? 'a tour' : 'a category'}…</option>
              {all
                .filter((x) => !list.includes(x[0]))
                .map((x) => (
                  <option key={x[0]} value={x[0]}>
                    {x[1]}
                  </option>
                ))}
            </select>
          </div>
        </Field>
      );
    }
    case 'link_list':
      return (
        <Field label={label} hint={hint ?? 'Edit menus on the website’s Menus tab.'}>
          <select className="sel" value={str} onChange={(e) => onChange(e.target.value)}>
            <option value="">No menu</option>
            {ctx.menus.map((m) => (
              <option key={m.handle} value={m.handle}>
                {m.title}
              </option>
            ))}
          </select>
        </Field>
      );
    case 'page':
      return (
        <Field label={label} hint={hint}>
          <select className="sel" value={str} onChange={(e) => onChange(e.target.value)}>
            <option value="">Choose a page</option>
            {ctx.pages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </Field>
      );
    default:
      return (
        <Field label={label} hint={`Unknown setting type “${def.type}”. Edit it in Code.`}>
          <input className="in" value={str} readOnly />
        </Field>
      );
  }
}
