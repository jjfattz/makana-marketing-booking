/**
 * The theme editor, full screen. Visual mode edits template JSON, section groups and theme settings with a
 * live preview rendered by the API; Code mode edits the theme's files. Both write the same files.
 *
 * Visual mode saves by itself (#21, like the mockup's "All changes saved"): a second after the last change the
 * template, groups, theme settings and the page's own settings (title, address, visibility, SEO) are written.
 * Saving never changes the live site; only Publish does, and auto-publish skips a site whose theme has changes
 * waiting (`autoPublish` in services/api/src/sites.ts), so a half-finished edit can't go live on its own.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useAccount } from '../App.tsx';
import { ApiError, api, get, type Category, type CheckIssue, type Menu, type Page, type Site, type Tour } from '../api.ts';
import { Btn, Callout, ErrorBox, Field, Icon, IconBtn, Loading, Modal, PopMenu, type MenuEntry, useAction, useConfirm, useLoad, useRoute, useToast } from '../ui.tsx';
import { IssuesModal } from '../pages/Websites.tsx';
import { SettingField, type FieldCtx } from './Fields.tsx';
import { CodeMode } from './Code.tsx';
import {
  blockFromDef,
  sameWhere,
  sectionAllowed,
  sectionFromPreset,
  sectionIcon,
  sectionKey,
  visible,
  type EditorData,
  type GroupJson,
  type SectionData,
  type SectionSchema,
  type Selection,
  type SettingDef,
  type SettingsData,
  type TemplateJson,
  type Where
} from './model.ts';

interface Doc {
  tpl: TemplateJson | null;
  groups: Record<string, GroupJson>;
  settings: SettingsData;
  css: string;
}
interface Boot {
  site: Site;
  ed: EditorData;
  pages: Page[];
  tours: Tour[];
  categories: Category[];
  menus: Menu[];
  links: { title: string; url: string; kind: string }[];
  css: string;
}
type Device = 'desktop' | 'tablet' | 'phone';
/** The page's own settings, edited in the right panel when nothing is selected. Saved with PATCH /pages/:id. */
type PageForm = Pick<Page, 'title' | 'path' | 'status' | 'seo'>;
/** Desktop previews render at this width and are scaled down to fit, so themes lay out as on a real desktop. */
const DESKTOP_WIDTH = 1280;
/** Quiet time after the last change before the editor saves. */
const AUTOSAVE_MS = 1000;

const pageForm = (p?: Page): PageForm | null => (p ? { title: p.title, path: p.path, status: p.status, seo: { ...p.seo } } : null);
/** The fields that differ, as a PATCH body, or null when nothing changed. */
const pagePatch = (f: PageForm | null, saved: PageForm | null): Partial<PageForm> | null => {
  if (!f || !saved) return null;
  const out: Partial<PageForm> = {};
  if (f.title !== saved.title) out.title = f.title;
  if (f.path !== saved.path) out.path = f.path;
  if (f.status !== saved.status) out.status = f.status;
  if (JSON.stringify(f.seo) !== JSON.stringify(saved.seo)) out.seo = f.seo;
  return Object.keys(out).length ? out : null;
};

const clone = <T,>(x: T): T => structuredClone(x);

export function Editor({ siteId, themeId }: { siteId: string; themeId: string }) {
  const { acct, base, can } = useAccount();
  const { path, go } = useRoute();
  const a = acct.account.id;
  const S = `/accounts/${a}/sites/${siteId}`;
  const T = `${S}/themes/${themeId}`;
  const q = new URLSearchParams(path.split('?')[1] ?? '');
  const mode = q.get('mode') === 'code' ? 'code' : 'visual';
  const boot = useLoad<Boot>(async (signal) => {
    const [site, ed, pages, tours, categories, menus, links, css] = await Promise.all([
      get<Site>(S, signal),
      get<EditorData>(`${T}/editor`, signal),
      get<Page[]>(`${S}/pages`, signal),
      can('catalog') ? get<Tour[]>(`/accounts/${a}/tours`, signal) : Promise.resolve([]),
      can('catalog') ? get<Category[]>(`/accounts/${a}/categories`, signal) : Promise.resolve([]),
      get<Menu[]>(`${S}/menus`, signal),
      get<{ title: string; url: string; kind: string }[]>(`${S}/links`, signal),
      get<{ content: string | null }>(`${T}/file?path=assets/custom.css`, signal).then((f) => f.content ?? '').catch(() => '')
    ]);
    return { site, ed, pages, tours, categories, menus, links, css };
  }, [a, siteId, themeId]);

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  if (boot.error) return <div style={{ padding: 40 }}><ErrorBox error={boot.error} retry={boot.reload} /></div>;
  if (!boot.data) return <div className="ed"><Loading label="Opening the editor…" /></div>;
  const setMode = (m: 'visual' | 'code', extra = '') => {
    if (m === 'visual' && mode === 'code') boot.reload();
    const next = new URLSearchParams(q);
    next.set('mode', m);
    next.delete('file');
    if (extra) for (const [k, v] of new URLSearchParams(extra)) next.set(k, v);
    go(`${base}/websites/${siteId}/themes/${themeId}/editor?${next}`, true);
  };
  return <EditorInner key={`${themeId}:${mode}:${boot.data.ed.theme.rev}:${boot.data.ed.theme.role}:${boot.data.pages.map((p) => p.template).join()}`} boot={boot.data} reload={boot.reload} T={T} S={S} mode={mode} setMode={setMode} q={q} />;
}

function EditorInner({ boot, reload, T, S, mode, setMode, q }: { boot: Boot; reload: () => void; T: string; S: string; mode: 'visual' | 'code'; setMode: (m: 'visual' | 'code', extra?: string) => void; q: URLSearchParams }) {
  const { base, can } = useAccount();
  const { go } = useRoute();
  const toast = useToast();
  const run = useAction();
  const confirm = useConfirm();
  const { site, ed, tours, categories, menus, links } = boot;
  // Kept here so a page saved from the right panel shows its new title and address in the page picker.
  const [pages, setPages] = useState<Page[]>(boot.pages);
  const full = can('websites', 'full');
  const live = ed.theme.role === 'main';
  const rev = useRef(ed.theme.rev);

  /* ---------- what's being edited ---------- */
  const page = q.get('page') ? pages.find((p) => p.id === q.get('page')) : !q.get('template') ? pages.find((p) => p.path === '/') : undefined;
  const tplName = page?.template ?? q.get('template') ?? 'index';
  const kind = tplName.split('.')[0];
  const [sampleTour, setSampleTour] = useState<string>(() => tours.find((t) => t.status === 'active')?.id ?? tours[0]?.id ?? '');
  const [sampleCat, setSampleCat] = useState<string>(() => categories[0]?.id ?? '');
  const sharedBy = page ? pages.filter((p) => p.template === page.template) : [];

  /* ---------- the document and its saved copy ---------- */
  const initial: Doc = useMemo(() => {
    const groups: Record<string, GroupJson> = {};
    for (const [k, v] of Object.entries(ed.groups)) if (v) groups[k] = v;
    return { tpl: null, groups, settings: ed.settingsData ?? { current: {} }, css: boot.css };
  }, [ed, boot.css]);
  const [doc, setDoc] = useState<Doc>(initial);
  // The saved copy lives in a ref as well, so a save that starts right after another sees what that one wrote.
  const [saved, setSavedState] = useState<Doc>(initial);
  const savedRef = useRef<Doc>(initial);
  const setSaved = (v: Doc | ((d: Doc) => Doc)) => {
    savedRef.current = typeof v === 'function' ? v(savedRef.current) : v;
    setSavedState(savedRef.current);
  };
  const docRef = useRef(doc);
  docRef.current = doc;
  const [tplMeta, setTplMeta] = useState<{ file: string; inherited: boolean; liquid: boolean } | null>(null);
  const [tplError, setTplError] = useState<string | null>(null);
  const undo = useRef<Doc[]>([]);
  const redo = useRef<Doc[]>([]);
  const lastKey = useRef<{ key: string; at: number }>({ key: '', at: 0 });
  const [, bump] = useState(0);

  useEffect(() => {
    let off = false;
    setTplError(null);
    setTplMeta(null);
    get<{ file: string; inherited?: boolean; json: TemplateJson | null; liquid?: boolean; rev?: number }>(`${T}/template?name=${encodeURIComponent(tplName)}`)
      .then((r) => {
        if (off) return;
        setTplMeta({ file: r.file, inherited: !!r.inherited, liquid: !!r.liquid });
        setDoc((d) => ({ ...d, tpl: r.json }));
        setSaved((d) => ({ ...d, tpl: r.json }));
        undo.current = [];
        redo.current = [];
      })
      .catch((e) => !off && setTplError((e as Error).message));
    return () => {
      off = true;
    };
  }, [T, tplName]);

  const dirtyTpl = JSON.stringify(doc.tpl) !== JSON.stringify(saved.tpl);
  const dirtyGroups = Object.keys(doc.groups).filter((g) => JSON.stringify(doc.groups[g]) !== JSON.stringify(saved.groups[g]));
  const dirtySettings = JSON.stringify(doc.settings) !== JSON.stringify(saved.settings);
  const dirtyCss = doc.css !== saved.css;

  /* ---------- the page's own settings ---------- */
  const [pf, setPf] = useState<PageForm | null>(() => pageForm(page));
  const [pfSaved, setPfSavedState] = useState<PageForm | null>(() => pageForm(page));
  const pfSavedRef = useRef(pfSaved);
  const setPfSaved = (v: PageForm | null) => {
    pfSavedRef.current = v;
    setPfSavedState(v);
  };
  const pfRef = useRef(pf);
  pfRef.current = pf;
  const pageRef = useRef(page);
  pageRef.current = page;
  const tplRef = useRef(tplName);
  tplRef.current = tplName;
  // The address is only sent when you leave the field, so typing it doesn't add a redirect for every letter.
  const [pathDraft, setPathDraft] = useState(page?.path ?? '');
  const [pageRev, setPageRev] = useState(0);
  useEffect(() => {
    const f = pageForm(page);
    setPf(f);
    setPfSaved(f);
    setPathDraft(page?.path ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page?.id]);
  useEffect(() => setPathDraft(pf?.path ?? ''), [pf?.path]);
  const dirtyPage = pagePatch(pf, pfSaved) != null;
  const dirty = dirtyTpl || dirtyGroups.length > 0 || dirtySettings || dirtyCss || dirtyPage;

  const update = useCallback((fn: (d: Doc) => Doc, key = '') => {
    setDoc((d) => {
      const now = Date.now();
      if (!key || key !== lastKey.current.key || now - lastKey.current.at > 900) {
        undo.current.push(d);
        if (undo.current.length > 100) undo.current.shift();
      }
      lastKey.current = { key, at: now };
      redo.current = [];
      return fn(clone(d));
    });
  }, []);
  const doUndo = () => {
    const prev = undo.current.pop();
    if (!prev) return;
    redo.current.push(doc);
    lastKey.current = { key: '', at: 0 };
    setDoc(prev);
    bump((n) => n + 1);
  };
  const doRedo = () => {
    const next = redo.current.pop();
    if (!next) return;
    undo.current.push(doc);
    setDoc(next);
    bump((n) => n + 1);
  };

  /* ---------- saving ---------- */
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  // Someone else saved the theme since it was opened: stop saving until the editor is reloaded.
  const [conflict, setConflict] = useState(false);
  const [issues, setIssues] = useState<CheckIssue[] | null>(null);
  const saving = useRef<Promise<boolean> | null>(null);
  /** Saves everything that changed. A call during a save waits for it, then saves whatever changed meanwhile. */
  const save = (): Promise<boolean> => {
    if (saving.current) return saving.current.then(() => save());
    const p = saveNow().finally(() => {
      saving.current = null;
    });
    saving.current = p;
    return p;
  };
  const saveNow = async (): Promise<boolean> => {
    const d = docRef.current;
    const s = savedRef.current;
    const name = tplRef.current;
    const pg = pageRef.current;
    const f = pfRef.current;
    const patch = pg ? pagePatch(f, pfSavedRef.current) : null;
    const dTpl = JSON.stringify(d.tpl) !== JSON.stringify(s.tpl);
    const dGroups = Object.keys(d.groups).filter((g) => JSON.stringify(d.groups[g]) !== JSON.stringify(s.groups[g]));
    const dSettings = JSON.stringify(d.settings) !== JSON.stringify(s.settings);
    const dCss = d.css !== s.css;
    if (!dTpl && !dGroups.length && !dSettings && !dCss && !patch) return true;
    setStatus('saving');
    if (dTpl || dGroups.length || dSettings || dCss) {
      try {
        if (dTpl && d.tpl) rev.current = (await api<{ rev: number }>('PUT', `${T}/template?name=${encodeURIComponent(name)}`, { json: d.tpl, rev: rev.current })).rev;
        for (const g of dGroups) rev.current = (await api<{ rev: number }>('PUT', `${T}/group?name=${encodeURIComponent(g)}`, { json: d.groups[g], rev: rev.current })).rev;
        if (dSettings || dCss) rev.current = (await api<{ rev: number }>('PUT', `${T}/settings`, { data: d.settings, rev: rev.current, ...(dCss ? { css: d.css } : {}) })).rev;
        setSaved(d);
        if (dTpl) setTplMeta((m) => (m?.inherited ? { ...m, inherited: false, file: `templates/${name}.json` } : m));
      } catch (e) {
        setStatus('error');
        if (e instanceof ApiError && e.status === 409) {
          setConflict(true);
          toast('Someone else saved this theme since you opened it. Reload to get their changes, then make yours again.', 'alert');
        } else toast((e as Error).message, 'alert');
        return false;
      }
    }
    if (pg && f && patch) {
      try {
        const next = await api<Page>('PATCH', `${S}/pages/${pg.id}`, patch);
        setPfSaved(f);
        setPages((list) => list.map((x) => (x.id === next.id ? next : x)));
        setPageRev((n) => n + 1);
      } catch (e) {
        setStatus('error');
        // A refused address (taken, or not allowed) goes back to the saved one, so it isn't sent again.
        if (patch.path) setPf((x) => (x ? { ...x, path: pfSavedRef.current?.path ?? x.path } : x));
        toast((e as Error).message, 'alert');
        return false;
      }
    }
    setStatus('saved');
    return true;
  };
  useEffect(() => {
    if (!full || conflict || mode !== 'visual' || !dirty) return;
    const t = setTimeout(() => void save(), AUTOSAVE_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, pf, full, conflict, mode, dirty]);
  const publish = async () => {
    if (!(await save())) return;
    try {
      if (live) {
        const d = await api<{ version: number }>('POST', `${S}/publish`);
        toast(`Published version ${d.version}`, 'rocket');
      } else {
        if (!(await confirm({ title: `Publish ${ed.theme.name}?`, body: `${ed.theme.name} becomes the live design of ${site.name}.`, ok: 'Publish theme' }))) return;
        await api('POST', `${T}/publish`);
        toast(`${ed.theme.name} is live`, 'rocket');
        reload();
      }
    } catch (e) {
      const det = (e as ApiError).details as { issues?: CheckIssue[] } | undefined;
      if (det?.issues?.length) setIssues(det.issues);
      else toast((e as Error).message, 'alert');
    }
  };
  /** Saves before moving on; if that fails, asks before dropping the changes. */
  const saveOrAsk = async () =>
    !dirty || !full || (await save()) || (await confirm({ title: 'Leave without saving?', body: 'Your latest changes couldn’t be saved and will be lost.', ok: 'Leave', danger: true }));
  const leave = async (to: string) => {
    if (await saveOrAsk()) go(to);
  };
  const switchTo = async (params: string) => {
    if (!(await saveOrAsk())) return;
    setSel(null);
    go(`${base}/websites/${site.id}/themes/${ed.theme.id}/editor?${params}`, true);
  };

  /* ---------- selection and preview ---------- */
  const [sel, setSel] = useState<Selection | null>(null);
  const [device, setDevice] = useState<Device>('desktop');
  const [tab, setTab] = useState<'sections' | 'styles'>('sections');
  const [adding, setAdding] = useState<Where | null>(null);
  const [preview, setPreview] = useState<{ html: string; issues: { file: string; message: string }[]; path: string } | null>(null);
  const [rendering, setRendering] = useState(false);

  useEffect(() => {
    if (mode !== 'visual' || !doc.tpl) return;
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      setRendering(true);
      try {
        const r = await api<{ html: string; issues: { file: string; message: string }[]; path: string }>(
          'POST',
          `${T}/render`,
          {
            template: tplName,
            pageId: page?.id,
            tourId: kind === 'tour' ? sampleTour || undefined : undefined,
            categoryId: kind === 'category' ? sampleCat || undefined : undefined,
            templateJson: doc.tpl,
            groups: doc.groups,
            settingsData: doc.settings,
            css: doc.css
          },
          { signal: ctl.signal }
        );
        setPreview(r);
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setPreview({ html: `<!doctype html><body style="font:14px system-ui;padding:24px;color:#991b1b">${String((e as Error).message).replace(/</g, '&lt;')}</body>`, issues: [], path: '' });
      } finally {
        if (!ctl.signal.aborted) setRendering(false);
      }
    }, 220);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
    // pageRev: the page's title or SEO was saved, and the server renders from the saved page.
  }, [mode, doc.tpl, doc.groups, doc.settings, doc.css, tplName, page?.id, sampleTour, sampleCat, kind, T, pageRev]);

  /* ---------- keyboard ---------- */
  useEffect(() => {
    if (mode !== 'visual') return;
    const key = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName) || (e.target as HTMLElement).isContentEditable;
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (full) save();
      } else if (mod && e.key.toLowerCase() === 'z' && !typing) {
        e.preventDefault();
        e.shiftKey ? doRedo() : doUndo();
      } else if (e.key === 'Escape' && !typing) setSel(null);
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });
  useEffect(() => {
    const f = (e: BeforeUnloadEvent) => dirty && e.preventDefault();
    addEventListener('beforeunload', f);
    return () => removeEventListener('beforeunload', f);
  }, [dirty]);

  /* ---------- helpers over the document ---------- */
  const groupOrder = useMemo(() => {
    const names = Object.keys(doc.groups);
    const header = names.filter((n) => doc.groups[n].type === 'header');
    const footer = names.filter((n) => doc.groups[n].type === 'footer');
    const other = names.filter((n) => !header.includes(n) && !footer.includes(n));
    return { header, footer, other };
  }, [doc.groups]);
  const box = (d: Doc, w: Where): TemplateJson | GroupJson | null => (w.kind === 'template' ? d.tpl : d.groups[w.name] ?? null);
  const allIds = (d: Doc) => [...Object.keys(d.tpl?.sections ?? {}), ...Object.values(d.groups).flatMap((g) => Object.keys(g.sections ?? {}))];
  const selected = sel ? box(doc, sel.where)?.sections[sel.id] : undefined;
  const schemaOf = (type?: string): SectionSchema | undefined => (type ? ed.sections[type] : undefined);
  const editSection = (w: Where, id: string, fn: (s: SectionData) => void, key = '') =>
    update((d) => {
      const b = box(d, w);
      if (b?.sections[id]) fn(b.sections[id]);
      return d;
    }, key);
  const removeSection = (w: Where, id: string) => {
    update((d) => {
      const b = box(d, w);
      if (!b) return d;
      delete b.sections[id];
      b.order = b.order.filter((x) => x !== id);
      return d;
    });
    if (sel?.id === id) setSel(null);
  };
  const moveSection = (w: Where, id: string, to: number) =>
    update((d) => {
      const b = box(d, w);
      if (!b) return d;
      const from = b.order.indexOf(id);
      b.order.splice(from, 1);
      b.order.splice(Math.max(0, Math.min(to, b.order.length)), 0, id);
      return d;
    });
  const duplicate = (w: Where, id: string) => {
    let nid = '';
    update((d) => {
      const b = box(d, w);
      if (!b) return d;
      const src = b.sections[id];
      nid = sectionKey(src.type, allIds(d));
      b.sections[nid] = clone(src);
      b.order.splice(b.order.indexOf(id) + 1, 0, nid);
      return d;
    });
    setTimeout(() => setSel({ where: w, id: nid }), 0);
  };
  const addSection = (w: Where, type: string, presetIndex: number) => {
    const schema = schemaOf(type)!;
    let nid = '';
    update((d) => {
      const b = box(d, w);
      if (!b) return d;
      nid = sectionKey(type, allIds(d));
      b.sections[nid] = sectionFromPreset(type, schema, schema.presets?.[presetIndex]);
      const after = sel && sameWhere(sel.where, w) ? b.order.indexOf(sel.id) : -1;
      if (after >= 0) b.order.splice(after + 1, 0, nid);
      else b.order.push(nid);
      return d;
    });
    setAdding(null);
    setTimeout(() => setSel({ where: w, id: nid }), 0);
  };

  /* ---------- context for fields ---------- */
  const schemeDef = ed.settingsSchema.flatMap((g) => g.settings ?? []).find((s) => s.type === 'color_scheme_group');
  const schemeVals = (doc.settings.current[schemeDef?.id ?? ''] ?? schemeDef?.default ?? {}) as Record<string, { name?: string; settings: Record<string, string> }>;
  const ctx: FieldCtx = {
    tours,
    categories,
    pages,
    menus,
    links,
    schemes: Object.entries(schemeVals).map(([id, s]) => ({ id, name: s.name ?? id, settings: s.settings ?? {} })),
    fonts: ed.fonts,
    kind: kind === 'tour' || kind === 'category' ? kind : 'other'
  };

  if (mode === 'code')
    return (
      <div className="ed">
        {topBar()}
        <CodeMode
          T={T}
          initialFile={q.get('file') || `templates/${tplName}.json`}
          rev={rev}
          readOnly={!full}
        />
        {issues && <IssuesModal issues={issues} onClose={() => setIssues(null)} title="Fix these before publishing" />}
      </div>
    );

  /* ---------- views ---------- */

  function topBar() {
    const pageItems: MenuEntry[] = [
      { heading: 'Pages' },
      ...pages.map((p) => ({ label: p.title, sub: p.path, icon: p.system ? 'lock' : 'doc', on: page?.id === p.id, onClick: () => switchTo(`page=${p.id}`) })),
      { heading: 'Templates' },
      { label: 'Tour pages', sub: `/${site.tourPrefix}/…`, icon: 'compass', on: !page && tplName === 'tour', onClick: () => switchTo('template=tour') },
      { label: 'Category pages', sub: `/${site.categoryPrefix}/…`, icon: 'layers', on: !page && tplName === 'category', onClick: () => switchTo('template=category') },
      ...ed.templates
        .filter((t) => !['index', 'tour', 'category', 'page', '404', 'cart', 'tours'].includes(t) && !pages.some((p) => p.template === t))
        .map((t) => ({ label: t, sub: `templates/${t}.json`, icon: 'layers', on: !page && tplName === t, onClick: () => switchTo(`template=${encodeURIComponent(t)}`) }))
    ];
    return (
      <header className="ed-top">
        <IconBtn n="chevl" title={`Back to ${site.name}`} onClick={() => leave(`${base}/websites/${site.id}?tab=design`)} />
        <div className="ed-pick" style={{ cursor: 'default' }}>
          <span className="ed-sw" style={{ background: `linear-gradient(135deg, ${ctx.schemes.find((s) => s.id === 'brand')?.settings.background ?? '#0f3b4c'} 55%, ${ctx.schemes.find((s) => s.id === 'brand')?.settings.button ?? '#ff7a59'} 55%)` }} />
          <span>
            <b>{ed.theme.name}</b>
            <small>{live ? 'Live theme' : 'Not published'}</small>
          </span>
        </div>
        <span className="ed-div" />
        {mode === 'visual' && (
          <PopMenu
            items={pageItems}
            cls="ed-pages"
            trigger={({ toggle, ref, open }) => (
              <button className="ed-pick" type="button" onClick={toggle} ref={ref} aria-haspopup="menu" aria-expanded={open || undefined}>
                <Icon n={page ? (page.system ? 'lock' : 'doc') : 'layers'} cls="sm" />
                <span>
                  <b>{page ? page.title : kind === 'tour' ? 'Tour pages' : kind === 'category' ? 'Category pages' : tplName}</b>
                  <small>{page ? page.path : `templates/${tplName}.json`}</small>
                </span>
                <Icon n="chevd" cls="sm" />
              </button>
            )}
          />
        )}
        <span className="spacer" />
        <div className="seg ed-mode">
          <button type="button" className={mode === 'visual' ? 'on' : ''} onClick={() => setMode('visual')}>
            <Icon n="palette" cls="sm" />
            <span>Visual</span>
          </button>
          <button type="button" className={mode === 'code' ? 'on' : ''} onClick={async () => (!dirty || (await save())) && setMode('code')}>
            <Icon n="code" cls="sm" />
            <span>Code</span>
          </button>
        </div>
        {mode === 'visual' && (
          <>
            <div className="seg ed-dev">
              {(
                [
                  ['desktop', 'Desktop', 'desktop'],
                  ['tablet', 'Tablet', 'tablet'],
                  ['phone', 'Phone', 'mobile']
                ] as const
              ).map(([k, l, ic]) => (
                <button key={k} type="button" className={device === k ? 'on' : ''} onClick={() => setDevice(k)} title={l} aria-label={l}>
                  <Icon n={ic} cls="sm" />
                </button>
              ))}
            </div>
            <IconBtn n="undo" title="Undo (⌘Z)" onClick={doUndo} disabled={!undo.current.length} />
            <button type="button" className="icon-btn" title="Redo (⇧⌘Z)" aria-label="Redo" onClick={doRedo} disabled={!redo.current.length}>
              <Icon n="undo" cls="flip" />
            </button>
            {full && (
              <span className="ed-status" role="status">
                {conflict || (status === 'error' && dirty) ? (
                  <>
                    Not saved{' '}
                    <button type="button" className="link" onClick={() => (conflict ? reload() : void save())}>
                      {conflict ? 'Reload' : 'Retry'}
                    </button>
                  </>
                ) : status === 'saving' || dirty ? (
                  'Saving…'
                ) : (
                  'All changes saved'
                )}
              </span>
            )}
          </>
        )}
        <Btn
          icon="eye"
          cls="ed-pv"
          onClick={async () => {
            const r = await run(() => api<{ url: string }>('POST', `${T}/preview-link`));
            if (r) open(r.url + (preview?.path && preview.path !== '/' ? preview.path.slice(1) : ''), '_blank', 'noopener');
          }}
        >
          Preview
        </Btn>
        {full && (
          <Btn kind="primary" icon="rocket" onClick={publish}>
            {live ? 'Publish' : 'Publish theme'}
          </Btn>
        )}
      </header>
    );
  }

  const node = (w: Where, id: string, i: number, count: number) => {
    const s = box(doc, w)!.sections[id];
    const schema = schemaOf(s.type);
    const on = sel && sameWhere(sel.where, w) && sel.id === id;
    const name = s.name || schema?.name || s.type;
    const items: MenuEntry[] = [
      ...(i > 0 ? [{ label: 'Move up', icon: 'arrowup', onClick: () => moveSection(w, id, i - 1) }] : []),
      ...(i < count - 1 ? [{ label: 'Move down', icon: 'arrowdown', onClick: () => moveSection(w, id, i + 1) }] : []),
      { label: 'Duplicate', icon: 'copy', onClick: () => duplicate(w, id) },
      {
        label: 'Rename',
        icon: 'edit',
        onClick: () => {
          const n = prompt('Section name in the editor', name);
          if (n != null) editSection(w, id, (x) => (n.trim() && n !== schema?.name ? (x.name = n.trim()) : delete x.name));
        }
      },
      { label: 'Edit code', icon: 'code', onClick: async () => (!dirty || (await save())) && setMode('code', `file=sections/${s.type}.liquid`) },
      'sep',
      { label: 'Remove', icon: 'trash', danger: true, onClick: () => removeSection(w, id) }
    ];
    return (
      <div key={id}>
        <div
          className={`tr${on ? ' on' : ''}${s.disabled ? ' off' : ''}`}
          role="button"
          tabIndex={0}
          draggable={full}
          onDragStart={(e) => {
            e.dataTransfer.setData('text/x-section', JSON.stringify({ w, id }));
            e.dataTransfer.effectAllowed = 'move';
            (e.currentTarget as HTMLElement).classList.add('dragging');
          }}
          onDragEnd={(e) => (e.currentTarget as HTMLElement).classList.remove('dragging')}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes('text/x-section')) return;
            e.preventDefault();
            const r = e.currentTarget.getBoundingClientRect();
            e.currentTarget.classList.toggle('drop-b', e.clientY < r.top + r.height / 2);
            e.currentTarget.classList.toggle('drop-a', e.clientY >= r.top + r.height / 2);
          }}
          onDragLeave={(e) => e.currentTarget.classList.remove('drop-a', 'drop-b')}
          onDrop={(e) => {
            e.preventDefault();
            const after = e.currentTarget.classList.contains('drop-a');
            e.currentTarget.classList.remove('drop-a', 'drop-b');
            const src = JSON.parse(e.dataTransfer.getData('text/x-section') || 'null') as { w: Where; id: string } | null;
            if (!src || src.id === id) return;
            if (sameWhere(src.w, w)) {
              const order = box(doc, w)!.order.filter((x) => x !== src.id);
              moveSection(w, src.id, order.indexOf(id) + (after ? 1 : 0));
            } else {
              // Moving between the page and a group.
              const target = w.kind === 'group' ? doc.groups[w.name].type : tplName;
              const sch = schemaOf(box(doc, src.w)!.sections[src.id].type);
              if (sch && !sectionAllowed(sch, w.kind === 'group' ? { group: target } : { template: target })) return toast(`${sch.name} can’t go there`, 'alert');
              update((d) => {
                const from = box(d, src.w)!;
                const to = box(d, w)!;
                const data = from.sections[src.id];
                delete from.sections[src.id];
                from.order = from.order.filter((x) => x !== src.id);
                to.sections[src.id] = data;
                to.order.splice(to.order.indexOf(id) + (after ? 1 : 0), 0, src.id);
                return d;
              });
              setSel({ where: w, id: src.id });
            }
          }}
          onClick={() => setSel({ where: w, id })}
          onKeyDown={(e) => e.key === 'Enter' && setSel({ where: w, id })}
        >
          <span className="gr">{full && <Icon n="grip" cls="sm" />}</span>
          <Icon n={sectionIcon(schema)} cls="sm" />
          <span className="nm">{name}</span>
          {full && (
            <>
              <button type="button" className={`tb${s.disabled ? ' vis' : ''}`} title={s.disabled ? 'Show' : 'Hide'} aria-label={`${s.disabled ? 'Show' : 'Hide'} ${name}`} onClick={(e) => (e.stopPropagation(), editSection(w, id, (x) => (x.disabled ? delete x.disabled : (x.disabled = true))))}>
                <Icon n={s.disabled ? 'eyeoff' : 'eye'} cls="sm" />
              </button>
              <PopMenu
                align="right"
                items={items}
                trigger={({ toggle, ref }) => (
                  <button type="button" className="tb" ref={ref} onClick={(e) => (e.stopPropagation(), toggle(e))} aria-label={`More for ${name}`}>
                    <Icon n="more" cls="sm" />
                  </button>
                )}
              />
            </>
          )}
        </div>
        {on && schema && schema.blocks.length > 0 && (
          <>
            {(s.block_order ?? Object.keys(s.blocks ?? {})).map((bid) => {
              const b = s.blocks?.[bid];
              if (!b) return null;
              const def = schema.blocks.find((x) => x.type === b.type);
              const title = String(b.settings?.title ?? b.settings?.heading ?? b.settings?.question ?? b.settings?.label ?? b.settings?.text ?? def?.name ?? b.type).replace(/<[^>]+>/g, '').slice(0, 60);
              return (
                <div key={bid} className={`tr sub${sel?.block === bid ? ' on' : ''}${b.disabled ? ' off' : ''}`} role="button" tabIndex={0} onClick={() => setSel({ where: w, id, block: bid })}>
                  <Icon n="chevr" cls="sm" />
                  <span className="nm">{title || def?.name}</span>
                </div>
              );
            })}
            {full && (s.block_order?.length ?? 0) < (schema.max_blocks ?? 50) && (
              <PopMenu
                items={schema.blocks.filter((bd) => bd.type !== '@app').map((bd) => ({ label: bd.name ?? bd.type, icon: 'plus', onClick: () => addBlock(w, id, bd.type) }))}
                trigger={({ toggle, ref }) => (
                  <button type="button" className="tr sub add" ref={ref} onClick={toggle}>
                    <Icon n="plusc" cls="sm" />
                    <span className="nm">Add {schema.blocks.length === 1 ? (schema.blocks[0].name ?? 'block').toLowerCase() : 'block'}</span>
                  </button>
                )}
              />
            )}
          </>
        )}
      </div>
    );
  };
  const addBlock = (w: Where, id: string, type: string) => {
    const def = schemaOf(box(doc, w)?.sections[id]?.type)?.blocks.find((b) => b.type === type);
    if (!def) return;
    const bid = `${type}_${Math.random().toString(36).slice(2, 8)}`;
    editSection(w, id, (s) => {
      s.blocks ??= {};
      s.blocks[bid] = blockFromDef(def);
      s.block_order = [...(s.block_order ?? Object.keys(s.blocks).filter((k) => k !== bid)), bid];
    });
    setTimeout(() => setSel({ where: w, id, block: bid }), 0);
  };

  const groupBlock = (name: string) => {
    const g = doc.groups[name];
    const w: Where = { kind: 'group', name };
    return (
      <div className="tg" key={name}>
        <div className="tgh">
          {g.name || name}
          <span>On every page</span>
        </div>
        {g.order.map((id, i) => g.sections[id] && node(w, id, i, g.order.length))}
        {full && (
          <button type="button" className="tr add" onClick={() => setAdding(w)}>
            <span className="gr" />
            <Icon n="plusc" cls="sm" />
            <span className="nm">Add section</span>
          </button>
        )}
      </div>
    );
  };

  const tree = () => (
    <>
      {groupOrder.header.map(groupBlock)}
      <div className="tg">
        <div className="tgh">
          {page ? `Page · ${page.title}` : `Template · ${tplName}`}
          <span>{tplMeta?.file ?? ''}</span>
        </div>
        {(kind === 'tour' || kind === 'category') && (
          <div className="ed-tpl-note">
            <span>
              <Icon n="refresh" cls="sm" /> One layout for every {kind}. Text and photos come from each {kind}.
            </span>
            <label className="row tight" style={{ flexWrap: 'nowrap' }}>
              <span className="muted nowrap">Preview with</span>
              {kind === 'tour' ? (
                <select className="sel" value={sampleTour} onChange={(e) => setSampleTour(e.target.value)} style={{ height: 32 }}>
                  {tours.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              ) : (
                <select className="sel" value={sampleCat} onChange={(e) => setSampleCat(e.target.value)} style={{ height: 32 }}>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
            </label>
          </div>
        )}
        {page && sharedBy.length > 1 && (
          <div className="ed-tpl-note">
            <span>
              <Icon n="layers" cls="sm" /> {sharedBy.length} pages share this layout: {sharedBy.map((p) => p.title).join(', ')}. Changes show on all of them.
            </span>
            {full && (
              <div>
                <Btn size="sm" icon="copy" onClick={() => splitTemplate()}>
                  Give this page its own layout
                </Btn>
              </div>
            )}
          </div>
        )}
        {tplMeta?.inherited && (
          <div className="ed-tpl-note">
            <span>
              <Icon n="info" cls="sm" /> Starts as a copy of {tplMeta.file}. Saving creates templates/{tplName}.json.
            </span>
          </div>
        )}
        {tplError && <Callout tone="danger" icon="alert">{tplError}</Callout>}
        {tplMeta?.liquid && <Callout icon="code">This page uses a Liquid template ({tplMeta.file}), so its layout is edited in Code.</Callout>}
        {doc.tpl?.order.map((id, i) => doc.tpl!.sections[id] && node({ kind: 'template' }, id, i, doc.tpl!.order.length))}
        {full && doc.tpl && (
          <button type="button" className="tr add" onClick={() => setAdding({ kind: 'template' })}>
            <span className="gr" />
            <Icon n="plusc" cls="sm" />
            <span className="nm">Add section</span>
          </button>
        )}
      </div>
      {groupOrder.other.map(groupBlock)}
      {groupOrder.footer.map(groupBlock)}
    </>
  );

  const splitTemplate = async () => {
    if (!page || !doc.tpl) return;
    const name = `page.${page.path.replace(/^\//, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'home'}`;
    const ok = await run(async () => {
      rev.current = (await api<{ rev: number }>('PUT', `${T}/template?name=${encodeURIComponent(name)}`, { json: doc.tpl, rev: rev.current })).rev;
      await api('PATCH', `${S}/pages/${page.id}`, { template: name });
      return true;
    }, 'This page now has its own layout');
    if (ok) reload();
  };

  const styles = () => (
    <>
      {ed.settingsSchema
        .filter((g) => g.name !== 'theme_info' && g.settings?.length)
        .map((g) => (
          <div className="ins-g" key={g.name}>
            <div className="ins-gh">{g.name}</div>
            {g.settings!.map((def, i) =>
              def.type === 'color_scheme_group' ? (
                <SchemeEditor key={def.id} def={def} value={schemeVals} onChange={(v) => update((d) => ((d.settings.current[def.id!] = v), d), `scheme`)} />
              ) : (
                visible(def, { settings: doc.settings.current }) && (
                  <SettingField
                    key={def.id ?? i}
                    def={def}
                    ctx={ctx}
                    value={def.id ? (doc.settings.current[def.id] ?? def.default) : undefined}
                    onChange={(v) => update((d) => ((d.settings.current[def.id!] = v), d), `set:${def.id}`)}
                  />
                )
              )
            )}
          </div>
        ))}
      <div className="ins-g">
        <div className="ins-gh">Custom CSS</div>
        <textarea className="ta mono" spellCheck={false} style={{ minHeight: 150 }} aria-label="Custom CSS" value={doc.css} onChange={(e) => update((d) => ((d.css = e.target.value), d), 'css')} />
        <span className="hint" style={{ fontSize: 12.5, color: 'var(--muted)' }}>
          Applies to the whole site. Saved as assets/custom.css, so developers see the same file in Code.
        </span>
      </div>
    </>
  );

  /** The mockup's page panel: title, address, visibility, then search engines with a result preview. */
  const pageSettings = (pg: Page, f: PageForm) => {
    const set = (x: Partial<PageForm>) => setPf((cur) => (cur ? { ...cur, ...x } : cur));
    const commitPath = () => {
      const v = pathDraft.trim();
      if (!v || v === f.path) return setPathDraft(f.path);
      set({ path: v.startsWith('/') ? v : `/${v}` });
    };
    const host = site.url.replace(/^https?:\/\//, '').replace(/\/$/, '');
    // Harbor's <title>: the SEO title (or the page title), then " · site name" unless it's already in there.
    const base = f.seo.title.trim() || f.title;
    const serpTitle = base.includes(site.name) ? base : `${base} · ${site.name}`;
    return (
      <fieldset disabled={!full} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <div className="ins-g">
          <div className="ins-gh">Page</div>
          <Field label="Title">
            <input className="in" value={f.title} onChange={(e) => set({ title: e.target.value })} />
          </Field>
          <Field label="Address" hint={pg.path === '/' ? 'The home page is always at /.' : pg.system ? 'This page is part of every site, so its address can’t change.' : 'Changing it adds a 301 redirect from the old address.'}>
            <input
              className="in"
              value={pathDraft}
              readOnly={pg.system}
              onChange={(e) => setPathDraft(e.target.value)}
              onBlur={commitPath}
              onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), commitPath())}
            />
          </Field>
          <Field label="Visibility" hint={pg.system ? 'Always published: this page is part of every site. Password-protected pages are planned.' : 'Password-protected pages are planned.'}>
              <div className="seg ed-seg">
                {(
                  [
                    ['published', 'Published'],
                    ['draft', 'Draft']
                  ] as const
                ).map(([k, l]) => (
                  <button key={k} type="button" className={f.status === k ? 'on' : ''} aria-pressed={f.status === k} disabled={pg.system && k === 'draft'} onClick={() => set({ status: k })}>
                    {l}
                  </button>
                ))}
                <button type="button" disabled title="Planned">
                  Password
                </button>
              </div>
            </Field>
        </div>
        <div className="ins-g">
          <div className="ins-gh">Search engines</div>
          <Field label="SEO title">
            <input className="in" value={f.seo.title} placeholder={f.title} onChange={(e) => set({ seo: { ...f.seo, title: e.target.value } })} />
          </Field>
          <Field label="Meta description">
            <textarea className="ta" style={{ minHeight: 70 }} value={f.seo.description} onChange={(e) => set({ seo: { ...f.seo, description: e.target.value } })} />
          </Field>
          <label className="ins-ck">
            <input type="checkbox" className="cb" checked={f.seo.noindex} onChange={(e) => set({ seo: { ...f.seo, noindex: e.target.checked } })} />
            <span>Hide from search engines</span>
          </label>
          <div className="serp">
            <cite>
              {host}
              {f.path === '/' ? '' : f.path.replace(/\//g, ' › ')}
            </cite>
            <b>{serpTitle}</b>
            <p>{f.seo.description.trim() || 'Add a description so search results show something useful.'}</p>
          </div>
        </div>
      </fieldset>
    );
  };

  const inspector = () => {
    if (!sel || !selected) {
      return (
        <>
          <div className="ins-h">
            <span className="ico-tile">
              <Icon n={page ? 'doc' : 'layers'} />
            </span>
            <span>
              <b>{page?.title ?? (kind === 'tour' ? 'Tour pages' : kind === 'category' ? 'Category pages' : tplName)}</b>
              <small>{page ? (page.system ? 'System page' : page.status === 'published' ? 'Published' : 'Draft') : `Template · ${kind === 'tour' ? tours.length : kind === 'category' ? categories.length : 1} pages use it`}</small>
            </span>
          </div>
          <p className="ins-tip">
            <Icon n="info" cls="sm" />
            <span>Click a section in the preview or in the list to change it. Drag sections in the list to reorder them.</span>
          </p>
          {page && pf ? pageSettings(page, pf) : (kind === 'tour' || kind === 'category') && (
            <div className="ins-g">
              <div className="ins-gh">{kind === 'tour' ? 'Tour pages' : 'Category pages'}</div>
              <p className="notice">
                Every {kind} uses <b>{tplName}.json</b>. Each {kind}’s own SEO title and description are on {kind === 'tour' ? 'its Pages & SEO tab' : 'the category'}.
              </p>
            </div>
          )}
          <div className="ins-g">
            <div className="ins-gh">Code</div>
            <div className="ins-code">
              <div>
                <Icon n="code" cls="sm" />
                <span>
                  <b>{tplMeta?.file ?? `templates/${tplName}.json`}</b>
                  <small>The list of sections and their settings. The visual editor and the code stay in sync.</small>
                </span>
              </div>
              <div className="row">
                <Btn size="sm" icon="code" onClick={async () => (!dirty || (await save())) && setMode('code', `file=${tplMeta?.file ?? ''}`)}>
                  Open in code
                </Btn>
              </div>
            </div>
          </div>
          {preview && preview.issues.length > 0 && (
            <div className="ins-g">
              <div className="ins-gh">Problems on this page</div>
              {preview.issues.map((i, n) => (
                <div className="prob warn" key={n}>
                  <Icon n="alert" cls="sm" />
                  <span>
                    {i.message}
                    <code>{i.file}</code>
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      );
    }
    const schema = schemaOf(selected.type);
    const w = sel.where;
    const name = selected.name || schema?.name || selected.type;
    const block = sel.block ? selected.blocks?.[sel.block] : undefined;
    const bdef = block ? schema?.blocks.find((b) => b.type === block.type) : undefined;
    const fields = (defs: SettingDef[] | undefined, values: Record<string, unknown> = {}, set: (id: string, v: unknown) => void, scope: { section?: Record<string, unknown>; block?: Record<string, unknown> }) =>
      (defs ?? []).map((def, i) => visible(def, scope) && <SettingField key={def.id ?? `h${i}`} def={def} ctx={ctx} value={def.id ? (def.id in values ? values[def.id] : def.default) : undefined} onChange={(v) => set(def.id!, v)} />);
    if (block && bdef) {
      const order = selected.block_order ?? Object.keys(selected.blocks ?? {});
      const bi = order.indexOf(sel.block!);
      return (
        <>
          <div className="ins-h">
            <IconBtn cls="tb" n="chevl" title={`Back to ${name}`} onClick={() => setSel({ where: w, id: sel.id })} />
            <span>
              <b>{bdef.name ?? block.type}</b>
              <small>{name}</small>
            </span>
            {full && (
              <PopMenu
                align="right"
                items={[
                  ...(bi > 0 ? [{ label: 'Move up', icon: 'arrowup', onClick: () => editSection(w, sel.id, (s) => ((s.block_order = moveIn(order, bi, bi - 1)), s)) }] : []),
                  ...(bi < order.length - 1 ? [{ label: 'Move down', icon: 'arrowdown', onClick: () => editSection(w, sel.id, (s) => ((s.block_order = moveIn(order, bi, bi + 1)), s)) }] : []),
                  { label: block.disabled ? 'Show' : 'Hide', icon: block.disabled ? 'eye' : 'eyeoff', onClick: () => editSection(w, sel.id, (s) => (s.blocks![sel.block!].disabled ? delete s.blocks![sel.block!].disabled : (s.blocks![sel.block!].disabled = true))) },
                  {
                    label: 'Duplicate',
                    icon: 'copy',
                    onClick: () =>
                      editSection(w, sel.id, (s) => {
                        const nb = `${block.type}_${Math.random().toString(36).slice(2, 8)}`;
                        s.blocks![nb] = clone(block);
                        s.block_order = [...order.slice(0, bi + 1), nb, ...order.slice(bi + 1)];
                      })
                  },
                  'sep',
                  {
                    label: 'Remove',
                    icon: 'trash',
                    danger: true,
                    onClick: () => {
                      editSection(w, sel.id, (s) => {
                        delete s.blocks![sel.block!];
                        s.block_order = order.filter((x) => x !== sel.block);
                      });
                      setSel({ where: w, id: sel.id });
                    }
                  }
                ]}
                trigger={({ toggle, ref }) => (
                  <button type="button" className="tb" ref={ref} onClick={toggle} aria-label="More">
                    <Icon n="more" />
                  </button>
                )}
              />
            )}
          </div>
          {block.disabled && <div className="ins-g"><Callout tone="warn" icon="eyeoff">Hidden. Guests don’t see this.</Callout></div>}
          <fieldset disabled={!full} className="ins-g" style={{ border: 0, margin: 0, minWidth: 0 }}>
            {fields(bdef.settings, block.settings, (id, v) => editSection(w, sel.id, (s) => ((s.blocks![sel.block!].settings ??= {})[id] = v), `b:${sel.block}:${id}`), { section: selected.settings, block: block.settings })}
            {!bdef.settings?.length && <p className="notice">This block has no settings.</p>}
          </fieldset>
        </>
      );
    }
    return (
      <>
        <div className="ins-h">
          <span className="ico-tile">
            <Icon n={sectionIcon(schema)} />
          </span>
          <span>
            <b>{name}</b>
            <small>{w.kind === 'group' ? `${doc.groups[w.name]?.name ?? w.name} · on every page` : page?.title ?? tplName}</small>
          </span>
          <IconBtn cls="tb" n="x" title="Close" onClick={() => setSel(null)} />
        </div>
        {selected.disabled && (
          <div className="ins-g">
            <Callout tone="warn" icon="eyeoff">
              Hidden. Guests don’t see this section.{' '}
              {full && (
                <Btn size="sm" onClick={() => editSection(w, sel.id, (s) => delete s.disabled)}>
                  Show it
                </Btn>
              )}
            </Callout>
          </div>
        )}
        {!schema && <div className="ins-g"><Callout tone="danger" icon="alert">sections/{selected.type}.liquid doesn’t exist in this theme. Remove the section or add the file in Code.</Callout></div>}
        {schema?.description && kind === 'tour' && (
          <p className="ins-note">
            <Icon n="zap" cls="sm" />
            <span>Fills in from each tour. Previewing {tours.find((t) => t.id === sampleTour)?.name}.</span>
          </p>
        )}
        <fieldset disabled={!full} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          {schema && schema.settings.length > 0 && (
            <div className="ins-g">
              {schema.settings[0]?.type !== 'header' && <div className="ins-gh">Settings</div>}
              {fields(schema.settings, selected.settings, (id, v) => editSection(w, sel.id, (s) => ((s.settings ??= {})[id] = v), `s:${sel.id}:${id}`), { section: selected.settings })}
            </div>
          )}
          {schema && schema.blocks.length > 0 && (
            <div className="ins-g">
              <div className="ins-gh">
                {schema.blocks.length === 1 ? `${schema.blocks[0].name ?? 'Block'}s` : 'Blocks'}
                <span>{selected.block_order?.length ?? 0}</span>
              </div>
              {(selected.block_order ?? []).map((bid) => {
                const b = selected.blocks?.[bid];
                const d = schema.blocks.find((x) => x.type === b?.type);
                const t = String(b?.settings?.title ?? b?.settings?.heading ?? b?.settings?.question ?? b?.settings?.label ?? b?.settings?.text ?? d?.name ?? '').replace(/<[^>]+>/g, '').slice(0, 60);
                return (
                  <button key={bid} type="button" className="ins-menu" onClick={() => setSel({ where: w, id: sel.id, block: bid })}>
                    <Icon n={b?.disabled ? 'eyeoff' : 'chevr'} cls="sm" />
                    <span>
                      <b>{t || d?.name}</b>
                      <small>{d?.name}</small>
                    </span>
                  </button>
                );
              })}
              {full && (
                <div className="row tight">
                  {schema.blocks
                    .filter((bd) => bd.type !== '@app')
                    .map((bd) => (
                      <Btn key={bd.type} size="sm" icon="plus" onClick={() => addBlock(w, sel.id, bd.type)} disabled={(selected.block_order?.length ?? 0) >= (schema.max_blocks ?? 50)}>
                        {bd.name ?? bd.type}
                      </Btn>
                    ))}
                </div>
              )}
            </div>
          )}
          <div className="ins-g">
            <div className="ins-gh">Advanced</div>
            <Field label="Custom CSS for this section" hint="Only applies inside this section.">
              <textarea
                className="ta mono"
                spellCheck={false}
                style={{ minHeight: 70 }}
                placeholder="h2 { letter-spacing: .02em; }"
                value={(selected.custom_css ?? []).join('\n')}
                onChange={(e) => editSection(w, sel.id, (s) => (e.target.value.trim() ? (s.custom_css = [e.target.value]) : delete s.custom_css), `css:${sel.id}`)}
              />
            </Field>
            <div className="ins-code">
              <div>
                <Icon n="code" cls="sm" />
                <span>
                  <b>sections/{selected.type}.liquid</b>
                  <small>The section’s Liquid and its settings schema. Editing it changes this section everywhere it’s used.</small>
                </span>
              </div>
              <div className="row">
                <Btn size="sm" icon="code" onClick={async () => (!dirty || (await save())) && setMode('code', `file=sections/${selected.type}.liquid`)}>
                  Edit code
                </Btn>
              </div>
            </div>
            {full && (
              <div className="row">
                <Btn size="sm" icon="copy" onClick={() => duplicate(w, sel.id)}>
                  Duplicate
                </Btn>
                <Btn size="sm" kind="ghost danger" icon="trash" onClick={() => removeSection(w, sel.id)}>
                  Remove section
                </Btn>
              </div>
            )}
          </div>
        </fieldset>
      </>
    );
  };

  return (
    <div className="ed">
      {topBar()}
      <div className="ed-body">
        <aside className="ed-left">
          <div className="ed-ltabs" role="tablist">
            <button type="button" className={tab === 'sections' ? 'on' : ''} onClick={() => setTab('sections')}>
              Sections
            </button>
            <button type="button" className={tab === 'styles' ? 'on' : ''} onClick={() => setTab('styles')}>
              Styles
            </button>
          </div>
          <div className="ed-scroll">{tab === 'sections' ? tree() : <fieldset disabled={!full} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>{styles()}</fieldset>}</div>
        </aside>
        <main className="ed-canvas">
          <div className={`ed-frame ${device}`}>
            <div className="ed-url">
              <Icon n="lock" cls="sm" />
              <span>
                {site.url.replace(/^https?:\/\//, '')}
                {preview?.path ?? page?.path ?? ''}
              </span>
              {rendering && <span className="ed-urlnote">Updating…</span>}
              {kind === 'tour' && <span className="ed-urlnote">{tours.find((t) => t.id === sampleTour)?.name}</span>}
            </div>
            <PreviewFrames html={preview?.html ?? null} sel={sel} onSelect={(s) => s && setSel(s)} groupNames={Object.keys(doc.groups)} width={device === 'desktop' ? DESKTOP_WIDTH : null} />
          </div>
        </main>
        <aside className="ed-right">
          <div className="ed-scroll">
            {inspector()}
          </div>
        </aside>
      </div>
      <datalist id="ed-links">
        {links.map((l) => (
          <option key={l.url} value={l.url}>
            {l.title}
          </option>
        ))}
      </datalist>
      {adding && (
        <AddSection
          where={adding}
          sections={ed.sections}
          target={adding.kind === 'group' ? { group: doc.groups[adding.name]?.type } : { template: tplName }}
          onClose={() => setAdding(null)}
          onAdd={(type, preset) => addSection(adding, type, preset)}
        />
      )}
      {issues && <IssuesModal issues={issues} onClose={() => setIssues(null)} title="Fix these before publishing" />}
    </div>
  );
}

const moveIn = (arr: string[], from: number, to: number) => {
  const next = [...arr];
  const [x] = next.splice(from, 1);
  next.splice(to, 0, x);
  return next;
};

/**
 * Two iframes take turns so the preview doesn't flash while typing: the new HTML loads in the hidden one,
 * which then scrolls to where you were and swaps in. Frames are sandboxed without same-origin access.
 *
 * With `width` (desktop), the frames lay out at that width and are scaled down to fit the canvas, so the theme's
 * desktop breakpoints apply (Harbor collapses its header below 990 px) even when the canvas is narrower.
 */
function PreviewFrames({ html, sel, onSelect, groupNames, width }: { html: string | null; sel: Selection | null; onSelect: (s: Selection | null) => void; groupNames: string[]; width: number | null }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const scale = width && size && size.w > 0 && size.w < width ? size.w / width : 1;
  const frameStyle: CSSProperties | undefined =
    width && size ? { width: scale < 1 ? width : '100%', height: scale < 1 ? size.h / scale : '100%', transform: scale < 1 ? `scale(${scale})` : undefined, transformOrigin: '0 0' } : undefined;
  const frames = [useRef<HTMLIFrameElement>(null), useRef<HTMLIFrameElement>(null)];
  const [front, setFront] = useState(0);
  const pending = useRef<number | null>(null);
  const scrollY = useRef(0);
  const selRef = useRef(sel);
  selRef.current = sel;
  const message = (i: number, m: object) => frames[i].current?.contentWindow?.postMessage({ source: 'makana-editor', ...m }, '*');
  const selectMsg = (s: Selection | null, scroll: boolean) => ({ type: 'select', section: s?.id ?? null, block: s?.block ?? null, group: s?.where.kind === 'group' ? s.where.name : null, scroll });

  useEffect(() => {
    if (html == null) return;
    const back = front === 0 ? 1 : 0;
    pending.current = back;
    const f = frames[back].current;
    if (f) f.srcdoc = html;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [html]);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const m = e.data;
      if (!m || m.source !== 'makana-preview') return;
      const i = frames.findIndex((f) => f.current?.contentWindow === e.source);
      if (i < 0) return;
      if (m.type === 'ready' && pending.current === i) {
        message(i, { type: 'scroll', y: scrollY.current });
        message(i, selectMsg(selRef.current, false));
        pending.current = null;
        setFront(i);
      } else if (m.type === 'scroll' && i === front) scrollY.current = m.y;
      else if (m.type === 'select' && i === front) {
        const group = m.group && groupNames.includes(m.group) ? m.group : null;
        onSelect(m.section ? { where: group ? { kind: 'group', name: group } : { kind: 'template' }, id: m.section, block: m.block ?? undefined } : null);
      }
    };
    addEventListener('message', onMsg);
    return () => removeEventListener('message', onMsg);
  });

  useEffect(() => {
    message(front, selectMsg(sel, true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel?.id, sel?.block, sel?.where.kind, front]);

  return (
    <div className="ed-frames" ref={box}>
      {html == null && <Loading label="Rendering the preview…" />}
      {frames.map((ref, i) => (
        <iframe key={i} ref={ref} title={i === front ? 'Page preview' : 'Next preview'} sandbox="allow-scripts" className={i === front ? 'on' : ''} style={frameStyle} aria-hidden={i !== front} tabIndex={i === front ? 0 : -1} />
      ))}
    </div>
  );
}

function AddSection({ sections, target, onClose, onAdd }: { where: Where; sections: Record<string, SectionSchema>; target: { template?: string; group?: string }; onClose: () => void; onAdd: (type: string, preset: number) => void }) {
  const [cat, setCat] = useState('All');
  const [q, setQ] = useState('');
  const options = Object.entries(sections)
    .filter(([, s]) => s.presets?.length && sectionAllowed(s, target))
    .flatMap(([type, s]) => s.presets!.map((p, i) => ({ type, preset: i, name: p.name, category: p.category ?? s.category ?? 'Other', description: s.description ?? '', icon: sectionIcon(s) })));
  const cats = ['All', ...[...new Set(options.map((o) => o.category))].sort()];
  const shown = options.filter((o) => (cat === 'All' || o.category === cat) && (!q || `${o.name} ${o.description}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <Modal wide title="Add a section" onClose={onClose}>
      <div className="lib">
        <div className="lib-nav">
          {cats.map((c) => (
            <button key={c} type="button" className={c === cat ? 'on' : ''} onClick={() => setCat(c)}>
              {c}
              <span>{c === 'All' ? options.length : options.filter((o) => o.category === c).length}</span>
            </button>
          ))}
        </div>
        <div className="lib-main">
          <input className="in" placeholder="Search sections" value={q} onChange={(e) => setQ(e.target.value)} autoFocus aria-label="Search sections" />
          <div className="lib-grid">
            {shown.map((o) => (
              <button key={`${o.type}-${o.preset}`} type="button" className="lib-c" onClick={() => onAdd(o.type, o.preset)}>
                <span className="lib-ic">
                  <Icon n={o.icon} />
                </span>
                <b>{o.name}</b>
                <span>{o.description}</span>
              </button>
            ))}
            {!shown.length && <p className="muted">No sections match.</p>}
          </div>
        </div>
      </div>
    </Modal>
  );
}

function SchemeEditor({ def, value, onChange }: { def: SettingDef & { definition?: SettingDef[] }; value: Record<string, { name?: string; settings: Record<string, string> }>; onChange: (v: Record<string, { name?: string; settings: Record<string, string> }>) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const fields = def.definition ?? [];
  return (
    <div className="stack sm">
      <div className="sch-row">
        {Object.entries(value).map(([id, s]) => (
          <button key={id} type="button" onClick={() => setOpen(open === id ? null : id)} style={{ background: s.settings.background, color: s.settings.text, border: 0, boxShadow: open === id ? '0 0 0 2px var(--panel), 0 0 0 4px var(--accent)' : undefined }} className="sch-b">
            <b>Aa</b>
            {s.name ?? id}
          </button>
        ))}
      </div>
      {open && value[open] && (
        <div className="ins-item">
          <Field label="Scheme name">
            <input className="in" value={value[open].name ?? open} onChange={(e) => onChange({ ...value, [open]: { ...value[open], name: e.target.value } })} />
          </Field>
          {fields.map((f) => (
            <label className="ins-col" key={f.id}>
              <input type="color" value={value[open].settings[f.id!] ?? String(f.default ?? '#000000')} onChange={(e) => onChange({ ...value, [open]: { ...value[open], settings: { ...value[open].settings, [f.id!]: e.target.value } } })} aria-label={f.label} />
              <span>
                <b>{f.label}</b>
              </span>
              <code>{value[open].settings[f.id!]}</code>
            </label>
          ))}
        </div>
      )}
      <p className="notice">Each section picks one of these colour schemes.</p>
    </div>
  );
}
