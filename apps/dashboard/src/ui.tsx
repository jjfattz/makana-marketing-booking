/** Shared UI: icons, buttons, fields, overlays, toasts, a tiny router and data hooks. Classes come from app.css. */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ICONS } from './icon-paths.ts';

/* ---------- icons ---------- */

export function Icon({ n, cls = '' }: { n: string; cls?: string }) {
  return <svg className={`i ${cls}`} viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[n] ?? ICONS.dot ?? '' }} />;
}
/* Brand files live in public/brand and are cut from docs/brand/makana-logo-source.png by scripts/make-logo-assets.py. */
/** The crown mark on its own: the sidebar, the workspace switcher and other small spots next to the word "Makana". */
export const Logo = () => (
  <span className="logo" aria-hidden="true">
    <img src="/brand/makana-mark.png" alt="" draggable={false} />
  </span>
);
/** The full lockup (crown + MAKANA MARKETING). `reversed` has white lettering, for dark backgrounds and photos. */
export const LogoFull = ({ reversed = false, cls = '' }: { reversed?: boolean; cls?: string }) => (
  <img className={`logo-full ${cls}`} src={reversed ? '/brand/makana-logo-reversed.png' : '/brand/makana-logo.png'} alt="Makana Marketing" draggable={false} />
);

/* ---------- small pieces ---------- */

type BtnProps = {
  children?: ReactNode;
  icon?: string;
  kind?: '' | 'primary' | 'ghost' | 'danger' | 'ghost danger';
  size?: '' | 'sm' | 'lg';
  cls?: string;
  onClick?: (e: React.MouseEvent) => void;
  disabled?: boolean;
  title?: string;
  type?: 'button' | 'submit';
  busy?: boolean;
};
export function Btn({ children, icon, kind = '', size = '', cls = '', onClick, disabled, title, type = 'button', busy }: BtnProps) {
  return (
    <button className={`btn ${kind} ${size} ${cls}`.trim()} type={type} onClick={onClick} disabled={disabled || busy} title={title} aria-label={!children ? title : undefined} aria-busy={busy || undefined}>
      {icon && <Icon n={busy ? 'refresh' : icon} cls={busy ? 'spin' : ''} />}
      {children != null && <span>{children}</span>}
    </button>
  );
}
export const IconBtn = ({ n, title, onClick, disabled, cls = 'icon-btn' }: { n: string; title: string; onClick?: (e: React.MouseEvent) => void; disabled?: boolean; cls?: string }) => (
  <button type="button" className={cls} title={title} aria-label={title} onClick={onClick} disabled={disabled}>
    <Icon n={n} cls={cls === 'tb' ? 'sm' : ''} />
  </button>
);
export const Pill = ({ tone = 'mute', children }: { tone?: string; children: ReactNode }) => <span className={`pill t-${tone}`}>{children}</span>;
export const Field = ({ label, hint, children, cls = '' }: { label?: ReactNode; hint?: ReactNode; children: ReactNode; cls?: string }) => (
  <div className={`field ${cls}`}>
    {label != null && <label>{label}</label>}
    {children}
    {hint != null && <span className="hint">{hint}</span>}
  </div>
);
export const Callout = ({ tone = 'info', icon = 'info', children }: { tone?: string; icon?: string; children: ReactNode }) => (
  <div className={`callout t-${tone}`}>
    <Icon n={icon} />
    <div>{children}</div>
  </div>
);
export const Empty = ({ icon, title, children, action }: { icon: string; title: ReactNode; children?: ReactNode; action?: ReactNode }) => (
  <div style={{ display: 'grid', justifyItems: 'center', textAlign: 'center', gap: 8, padding: '40px 16px' }}>
    <span className="ico-tile" style={{ width: 48, height: 48 }}>
      <Icon n={icon} cls="lg" />
    </span>
    <h3>{title}</h3>
    {children && <p className="muted" style={{ maxWidth: '46ch' }}>{children}</p>}
    {action}
  </div>
);
export const PageHead = ({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) => (
  <div className="ph">
    <div className="t">
      <h1>{title}</h1>
      {sub && <p>{sub}</p>}
    </div>
    {children && <div className="row">{children}</div>}
  </div>
);
export const Card = ({ title, actions, children, foot, flush, cls = '' }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; foot?: ReactNode; flush?: boolean; cls?: string }) => (
  <section className={`card ${cls}`}>
    {title != null && (
      <div className="card-h">
        <h2>{title}</h2>
        {actions}
      </div>
    )}
    <div className={`card-b ${flush ? 'flush' : ''}`}>{children}</div>
    {foot && <div className="card-f">{foot}</div>}
  </section>
);
const AVC = ['#b8452e', '#2c6e8f', '#6a5a9a', '#2f7a5a', '#a2632a', '#55606e', '#9a3f6a', '#3f6f2f'];
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);
export const initials = (n: string) => n.split(/[\s@.]+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
export const Avatar = ({ name, cls = '' }: { name: string; cls?: string }) => (
  <span className={`av ${cls}`} style={{ ['--avc' as string]: AVC[Math.abs(hash(name)) % AVC.length] }}>
    {initials(name)}
  </span>
);
export const Switch = ({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) => (
  <input type="checkbox" role="switch" className="sw" checked={on} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
);
export const Seg = <T extends string>({ value, options, onChange, cls = '' }: { value: T; options: [T, ReactNode][]; onChange: (v: T) => void; cls?: string }) => (
  <div className={`seg ${cls}`} role="tablist">
    {options.map(([k, l]) => (
      <button key={k} type="button" role="tab" aria-selected={k === value} className={k === value ? 'on' : ''} onClick={() => onChange(k)}>
        {l}
      </button>
    ))}
  </div>
);
export const Tabs = <T extends string>({ value, options, onChange, style }: { value: T; options: [T, ReactNode, number?][]; onChange: (v: T) => void; style?: React.CSSProperties }) => (
  <div className="tabs" role="tablist" style={style}>
    {options.map(([k, l, n]) => (
      <button key={k} type="button" role="tab" aria-selected={k === value} className={k === value ? 'on' : ''} onClick={() => onChange(k)}>
        {l}
        {n != null && <span className="n">{n}</span>}
      </button>
    ))}
  </div>
);
export const Thumb = ({ src, alt = '', cls = 'thumb' }: { src?: string | null; alt?: string; cls?: string }) => (
  <span className={cls}>{src ? <img src={src} alt={alt} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} /> : <Icon n="image" />}</span>
);

/* ---------- formatting ---------- */

export const money = (cents: number) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
export const duration = (m: number) => (m < 60 ? `${m} min` : m % 60 === 0 ? `${m / 60} hr` : m % 30 === 0 ? `${m / 60} hr` : `${Math.floor(m / 60)} hr ${m % 60} min`);
export const time12 = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
export const ago = (iso?: string | null) => {
  if (!iso) return '';
  const mins = (Date.now() - new Date(iso).getTime()) / 60000;
  if (mins < 1) return 'just now';
  if (mins < 60) return `${Math.round(mins)} min ago`;
  if (mins < 1440) return `${Math.round(mins / 60)} hr ago`;
  if (mins < 1440 * 30) return `${Math.round(mins / 1440)} d ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};
export const slugify = (s: string) =>
  s.normalize('NFKD').replace(/[̀-ͯʻʼ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
export const bytes = (n: number) => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`);

/* ---------- toasts ---------- */

type Toast = { id: number; msg: string; icon: string };
const ToastCtx = createContext<(msg: string, icon?: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function Toasts({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const push = useCallback((msg: string, icon = 'okc') => {
    const id = Math.random();
    setList((l) => [...l, { id, msg, icon }]);
    setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), 3800);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {list.map((t) => (
          <div className="toast" key={t.id}>
            <Icon n={t.icon} />
            <span>{t.msg}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
/** Runs an action, toasting its error. Returns the result or undefined. */
export function useAction() {
  const toast = useToast();
  return useCallback(
    async <T,>(fn: () => Promise<T>, ok?: string): Promise<T | undefined> => {
      try {
        const r = await fn();
        if (ok) toast(ok);
        return r;
      } catch (e) {
        toast((e as Error).message, 'alert');
        return undefined;
      }
    },
    [toast]
  );
}

/* ---------- overlays ---------- */

function Layer({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    document.body.style.overflow = 'hidden';
    const f = box.current?.querySelector<HTMLElement>('[autofocus], .modal-b input.in:not([readonly]), .drawer-b input.in:not([readonly]), .modal-b textarea') ?? box.current?.querySelector<HTMLElement>('.modal, .drawer');
    setTimeout(() => f?.focus({ preventScroll: true }), 20);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', key);
    return () => {
      document.body.style.overflow = '';
      removeEventListener('keydown', key);
      prev?.focus?.({ preventScroll: true });
    };
  }, [onClose]);
  return createPortal(
    <div className="layer" role="dialog" aria-modal="true" ref={box}>
      <div className="bd" onClick={onClose} />
      {children}
    </div>,
    document.body
  );
}
export function Modal({ title, onClose, children, foot, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; foot?: ReactNode; wide?: boolean }) {
  return (
    <Layer onClose={onClose}>
      <div className={`modal ${wide ? 'wide' : ''}`} tabIndex={-1}>
        <div className="modal-h">
          <h2>{title}</h2>
          <IconBtn n="x" title="Close" onClick={onClose} />
        </div>
        <div className="modal-b">{children}</div>
        {foot && <div className="modal-f">{foot}</div>}
      </div>
    </Layer>
  );
}
export function Drawer({ title, onClose, children, foot, wide, lead, head }: { title: ReactNode; onClose: () => void; children: ReactNode; foot?: ReactNode; wide?: boolean; lead?: ReactNode; head?: ReactNode }) {
  return (
    <Layer onClose={onClose}>
      <aside className={`drawer ${wide ? 'wide' : ''}`} tabIndex={-1}>
        <div className="drawer-h">
          {lead}
          <h2>{title}</h2>
          {head}
          <IconBtn n="x" title="Close" onClick={onClose} />
        </div>
        <div className="drawer-b">{children}</div>
        {foot && <div className="drawer-f">{foot}</div>}
      </aside>
    </Layer>
  );
}
/** Confirm dialog as a promise. */
const ConfirmCtx = createContext<(o: { title: string; body: ReactNode; ok: string; danger?: boolean }) => Promise<boolean>>(async () => false);
export const useConfirm = () => useContext(ConfirmCtx);
export function ConfirmHost({ children }: { children: ReactNode }) {
  const [q, setQ] = useState<null | { title: string; body: ReactNode; ok: string; danger?: boolean; resolve: (v: boolean) => void }>(null);
  const ask = useCallback((o: { title: string; body: ReactNode; ok: string; danger?: boolean }) => new Promise<boolean>((resolve) => setQ({ ...o, resolve })), []);
  const done = (v: boolean) => {
    q?.resolve(v);
    setQ(null);
  };
  return (
    <ConfirmCtx.Provider value={ask}>
      {children}
      {q && (
        <Modal
          title={q.title}
          onClose={() => done(false)}
          foot={
            <>
              <Btn onClick={() => done(false)}>Cancel</Btn>
              <Btn kind={q.danger ? 'danger' : 'primary'} onClick={() => done(true)}>
                {q.ok}
              </Btn>
            </>
          }
        >
          <div style={{ fontSize: 14.5 }}>{q.body}</div>
        </Modal>
      )}
    </ConfirmCtx.Provider>
  );
}

/** Popover menu anchored to a button. Items: [label, icon, onClick, opts]. */
export type MenuEntry = { label: ReactNode; icon?: string; lead?: ReactNode; onClick: () => void; danger?: boolean; sub?: ReactNode; on?: boolean; kbd?: string; cls?: string } | 'sep' | { heading: string } | { node: ReactNode };
export function PopMenu({ trigger, items, align = 'left', cls = '' }: { trigger: (p: { open: boolean; toggle: (e: React.MouseEvent) => void; ref: React.Ref<HTMLButtonElement> }) => ReactNode; items: MenuEntry[]; align?: 'left' | 'right'; cls?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  useLayoutEffect(() => {
    if (!open || !ref.current || !pop.current) return;
    const r = ref.current.getBoundingClientRect();
    const w = pop.current.offsetWidth;
    const h = pop.current.offsetHeight;
    let top = r.bottom + 6;
    if (top + h > innerHeight - 8) top = Math.max(8, r.top - h - 6);
    let left = align === 'right' ? r.right - w : r.left;
    left = Math.max(8, Math.min(left, innerWidth - w - 8));
    setPos({ top, left });
  }, [open, align]);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (pop.current?.contains(e.target as Node) || ref.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    addEventListener('keydown', key);
    addEventListener('resize', () => setOpen(false), { once: true });
    return () => {
      document.removeEventListener('mousedown', close);
      removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <>
      {trigger({ open, toggle: (e) => (e.stopPropagation(), setOpen((o) => !o)), ref })}
      {open &&
        createPortal(
          <div className={`pop ${cls}`} role="menu" ref={pop} style={{ top: pos.top, left: pos.left }}>
            {items.map((it, i) =>
              it === 'sep' ? (
                <div className="pop-sep" key={i} />
              ) : 'heading' in it ? (
                <div className="pop-sec" key={i}>
                  {it.heading}
                </div>
              ) : 'node' in it ? (
                <div key={i} style={{ display: 'contents' }}>
                  {it.node}
                </div>
              ) : (
                <button
                  key={i}
                  type="button"
                  role="menuitem"
                  className={`pop-i ${it.danger ? 'danger' : ''} ${it.cls ?? ''}`.trim()}
                  onClick={() => {
                    setOpen(false);
                    it.onClick();
                  }}
                >
                  {it.lead ?? (it.icon && <Icon n={it.icon} cls="sm" />)}
                  <span>
                    {it.label}
                    {it.sub && <small>{it.sub}</small>}
                  </span>
                  {it.kbd && <kbd>{it.kbd}</kbd>}
                  {it.on && <Icon n="check" cls="sm" />}
                </button>
              )
            )}
          </div>,
          document.body
        )}
    </>
  );
}

/* ---------- router (history API) ---------- */

const RouteCtx = createContext<{ path: string; go: (to: string, replace?: boolean) => void }>({ path: '/', go: () => {} });
export function Router({ children }: { children: ReactNode }) {
  const [path, setPath] = useState(location.pathname + location.search);
  useEffect(() => {
    const f = () => setPath(location.pathname + location.search);
    addEventListener('popstate', f);
    return () => removeEventListener('popstate', f);
  }, []);
  const go = useCallback((to: string, replace = false) => {
    if (to === location.pathname + location.search) return;
    history[replace ? 'replaceState' : 'pushState'](null, '', to);
    setPath(to);
    if (!replace) scrollTo(0, 0);
  }, []);
  return <RouteCtx.Provider value={{ path, go }}>{children}</RouteCtx.Provider>;
}
export const useRoute = () => useContext(RouteCtx);
export function Link({ to, children, cls, title, style, onClick }: { to: string; children: ReactNode; cls?: string; title?: string; style?: CSSProperties; onClick?: () => void }) {
  const { go } = useRoute();
  return (
    <a
      href={to}
      className={cls}
      title={title}
      style={style}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        onClick?.();
        go(to);
      }}
    >
      {children}
    </a>
  );
}
/** Matches "/a/:id/b" against a path. */
export function match(pattern: string, path: string): Record<string, string> | null {
  const p = pattern.split('/');
  const x = path.split('?')[0].split('/');
  if (p.length !== x.length) return null;
  const out: Record<string, string> = {};
  for (let i = 0; i < p.length; i++) {
    if (p[i].startsWith(':')) out[p[i].slice(1)] = decodeURIComponent(x[i]);
    else if (p[i] !== x[i]) return null;
  }
  return out;
}

/* ---------- data ---------- */

/** Loads data and reloads on demand. */
export function useLoad<T>(fn: (signal: AbortSignal) => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
  const [n, setN] = useState(0);
  useEffect(() => {
    const ctl = new AbortController();
    setState((s) => ({ ...s, loading: true, error: null }));
    fn(ctl.signal).then(
      (data) => !ctl.signal.aborted && setState({ data, error: null, loading: false }),
      (e) => !ctl.signal.aborted && setState({ data: null, error: (e as Error).message, loading: false })
    );
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  const reload = useCallback(() => setN((x) => x + 1), []);
  const set = useCallback((f: (d: T) => T) => setState((s) => (s.data ? { ...s, data: f(s.data) } : s)), []);
  return { ...state, reload, set };
}
export const Loading = ({ label = 'Loading…' }: { label?: string }) => (
  <p className="muted" style={{ padding: 24 }}>
    {label}
  </p>
);
export const ErrorBox = ({ error, retry }: { error: string; retry?: () => void }) => (
  <Callout tone="danger" icon="alert">
    {error} {retry && <Btn size="sm" onClick={retry}>Try again</Btn>}
  </Callout>
);
