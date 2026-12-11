/** Code mode: every file in the theme, with what's customized marked, compare and revert, history and theme check. */
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { ApiError, api, get, type CheckIssue } from '../api.ts';
import { Btn, Callout, Field, Icon, IconBtn, Loading, Modal, useAction, useConfirm, useToast } from '../ui.tsx';

interface FileInfo {
  path: string;
  state: 'base' | 'custom' | 'added';
  text: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}
interface Open {
  path: string;
  state: FileInfo['state'];
  text: boolean;
  content: string;
  saved: string;
  base: string | null;
  url: string;
  size: number;
}
const DIRS = ['layout', 'templates', 'sections', 'snippets', 'assets', 'config', 'locales'];
const lang = (p: string) => (p.endsWith('.json') ? 'json' : p.endsWith('.css') ? 'css' : p.endsWith('.js') ? 'js' : 'liquid');
const LANG_NAME: Record<string, string> = { json: 'JSON', css: 'CSS', js: 'JavaScript', liquid: 'Liquid' };

export function CodeMode({ T, initialFile, rev, readOnly }: { T: string; initialFile: string; rev: MutableRefObject<number>; readOnly: boolean }) {
  const toast = useToast();
  const run = useAction();
  const confirm = useConfirm();
  const [files, setFiles] = useState<FileInfo[] | null>(null);
  const [fold, setFold] = useState<Record<string, boolean>>({ locales: true, config: false });
  const [tabs, setTabs] = useState<string[]>([]);
  const [cur, setCur] = useState<string | null>(null);
  const [open, setOpen] = useState<Record<string, Open>>({});
  const [issues, setIssues] = useState<CheckIssue[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [history, setHistory] = useState<{ id: string; savedAt: string; current: boolean }[] | null>(null);
  const [diff, setDiff] = useState<Open | null>(null);
  const [newFile, setNewFile] = useState(false);
  const [goLine, setGoLine] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const upload = useRef<HTMLInputElement>(null);

  const loadFiles = async () => {
    const r = await get<{ rev: number; files: FileInfo[] }>(`${T}/files`);
    rev.current = r.rev;
    setFiles(r.files);
    return r.files;
  };
  const check = async () => {
    setChecking(true);
    try {
      setIssues(await api<CheckIssue[]>('POST', `${T}/check`));
    } finally {
      setChecking(false);
    }
  };
  const openFile = async (path: string, line?: number) => {
    if (!open[path]) {
      try {
        const f = await get<{ path: string; state: Open['state']; content: string | null; base: string | null; url: string; size: number }>(`${T}/file?path=${encodeURIComponent(path)}`);
        setOpen((o) => ({ ...o, [path]: { path, state: f.state, text: f.content != null, content: f.content ?? '', saved: f.content ?? '', base: f.base, url: f.url, size: f.size } }));
      } catch (e) {
        toast((e as Error).message, 'alert');
        return;
      }
    }
    setTabs((t) => (t.includes(path) ? t : [...t, path]));
    setCur(path);
    setGoLine(line ?? null);
  };
  useEffect(() => {
    loadFiles().then((list) => {
      const base = initialFile.replace(/^templates\/([^.]+)\.[^/]+\.json$/, 'templates/$1.json');
      const tries = [initialFile, initialFile.replace(/\.json$/, '.liquid'), base, 'layout/theme.liquid'];
      const first = tries.find((p) => list.some((f) => f.path === p)) ?? 'layout/theme.liquid';
      openFile(first);
    });
    check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [T]);
  useEffect(() => {
    if (!cur) return setHistory(null);
    setHistory(null);
    get<{ id: string; savedAt: string; current: boolean }[]>(`${T}/file-history?path=${encodeURIComponent(cur)}`).then(setHistory, () => setHistory([]));
  }, [cur, T, open[cur ?? '']?.saved]);

  const f = cur ? open[cur] : null;
  const dirty = (p: string) => !!open[p] && open[p].content !== open[p].saved;
  const anyDirty = tabs.some(dirty);

  const save = async () => {
    if (!f || !dirty(f.path) || readOnly) return;
    setSaving(true);
    try {
      const r = await api<{ rev: number; state: Open['state'] }>('PUT', `${T}/file?path=${encodeURIComponent(f.path)}`, { content: f.content, rev: rev.current });
      rev.current = r.rev;
      const base = r.state === 'custom' && f.base == null && f.state === 'base' ? f.saved : f.base;
      setOpen((o) => ({ ...o, [f.path]: { ...o[f.path], saved: f.content, state: r.state, base: r.state === 'custom' ? base : null } }));
      setFiles((list) => list && (list.some((x) => x.path === f.path) ? list.map((x) => (x.path === f.path ? { ...x, state: r.state } : x)) : [...list, { path: f.path, state: r.state, text: true, updatedAt: null, updatedBy: null }]));
      toast(r.state === 'base' ? 'Saved. It matches the original again.' : 'Saved');
      check();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) toast('This theme changed since you opened it. Copy your edits, reload, and save again.', 'alert');
      else if (e instanceof ApiError && e.status === 422) {
        const line = /Line (\d+)/.exec(e.message)?.[1];
        toast(`Not saved: ${e.message}`, 'alert');
        if (line) setGoLine(Number(line));
      } else toast((e as Error).message, 'alert');
    } finally {
      setSaving(false);
    }
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        save();
      }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });
  useEffect(() => {
    const fn = (e: BeforeUnloadEvent) => anyDirty && e.preventDefault();
    addEventListener('beforeunload', fn);
    return () => removeEventListener('beforeunload', fn);
  }, [anyDirty]);

  const close = async (p: string) => {
    if (dirty(p) && !(await confirm({ title: `Close ${p.split('/').pop()}?`, body: 'Your unsaved edits to this file will be lost.', ok: 'Close without saving', danger: true }))) return;
    const rest = tabs.filter((t) => t !== p);
    setTabs(rest);
    setOpen((o) => {
      const n = { ...o };
      delete n[p];
      return n;
    });
    if (cur === p) setCur(rest[rest.length - 1] ?? null);
  };
  const revert = async (p: string, mode: 'revert' | 'delete') => {
    const ok = await confirm(
      mode === 'revert'
        ? { title: `Go back to the original ${p}?`, body: 'Your changes to this file are removed. Earlier versions stay in its history.', ok: 'Revert to original', danger: true }
        : { title: `Delete ${p}?`, body: 'Anything that renders or includes it will show an error.', ok: 'Delete file', danger: true }
    );
    if (!ok) return;
    const r = await run(() => api<{ rev: number }>('DELETE', `${T}/file?path=${encodeURIComponent(p)}&mode=${mode}`), mode === 'revert' ? 'Reverted to the original' : 'File deleted');
    if (!r) return;
    rev.current = r.rev;
    setOpen((o) => {
      const n = { ...o };
      delete n[p];
      return n;
    });
    if (mode === 'delete') {
      setTabs((t) => t.filter((x) => x !== p));
      if (cur === p) setCur(null);
    }
    await loadFiles();
    if (mode === 'revert') openFile(p);
    check();
  };

  const groups = useMemo(() => {
    const g: Record<string, FileInfo[]> = {};
    for (const x of files ?? []) (g[x.path.split('/')[0]] ??= []).push(x);
    for (const k of Object.keys(g)) g[k].sort((a, b) => a.path.localeCompare(b.path));
    return DIRS.filter((d) => g[d]).map((d) => [d, g[d]] as const);
  }, [files]);
  const counts = { custom: files?.filter((x) => x.state === 'custom').length ?? 0, added: files?.filter((x) => x.state === 'added').length ?? 0 };
  const errors = issues?.filter((i) => i.severity === 'error').length ?? 0;
  const warnings = issues?.filter((i) => i.severity === 'warning').length ?? 0;

  return (
    <div className="ed-body cx">
      <aside className="ed-left">
        <div className="cx-th">
          <b>Files</b>
          <span className="spacer" />
          {!readOnly && (
            <>
              <IconBtn cls="tb" n="upload" title="Upload an asset (image, font, CSS, JS)" onClick={() => upload.current?.click()} />
              <IconBtn cls="tb" n="plus" title="New file" onClick={() => setNewFile(true)} />
            </>
          )}
          <input
            ref={upload}
            type="file"
            hidden
            multiple
            onChange={async (e) => {
              for (const file of [...(e.target.files ?? [])]) {
                const r = await run(() => api<{ path: string; rev: number }>('POST', `${T}/assets?filename=${encodeURIComponent(file.name)}`, undefined, { raw: file, type: file.type || 'application/octet-stream' }), `${file.name} uploaded`);
                if (r) rev.current = r.rev;
              }
              e.target.value = '';
              loadFiles();
            }}
          />
        </div>
        <div className="cx-legend">
          <span>
            <i className="dot c" />
            Customized {counts.custom}
          </span>
          <span>
            <i className="dot n" />
            Yours {counts.added}
          </span>
        </div>
        <div className="ed-scroll">
          {!files && <Loading />}
          {groups.map(([dir, list]) => (
            <div key={dir} className={`cx-dir${fold[dir] ? ' fold' : ''}`}>
              <button type="button" className="cx-dn" onClick={() => setFold({ ...fold, [dir]: !fold[dir] })}>
                <Icon n="chevd" cls="sm" />
                <Icon n="folder" cls="sm" />
                {dir}
                <span className="muted" style={{ marginLeft: 'auto', fontWeight: 500 }}>
                  {list.length}
                </span>
              </button>
              {!fold[dir] &&
                list.map((x) => (
                  <button key={x.path} type="button" className={`cx-f${cur === x.path ? ' on' : ''}`} onClick={() => openFile(x.path)} title={x.path}>
                    <span>{x.path.slice(dir.length + 1)}</span>
                    {dirty(x.path) ? <i className="dot d" title="Unsaved" /> : x.state === 'custom' ? <i className="dot c" title="Customized" /> : x.state === 'added' ? <i className="dot n" title="Yours" /> : null}
                  </button>
                ))}
            </div>
          ))}
        </div>
      </aside>
      <main className="cx-main">
        <div className="cx-tabs">
          {tabs.map((t) => (
            <button key={t} type="button" className={`cx-tab${t === cur ? ' on' : ''}${dirty(t) ? ' dirty' : ''}`} onClick={() => setCur(t)}>
              {t.split('/').pop()}
              <span
                className="x"
                role="button"
                aria-label={`Close ${t}`}
                onClick={(e) => {
                  e.stopPropagation();
                  close(t);
                }}
              >
                <Icon n="x" cls="sm" />
              </span>
            </button>
          ))}
        </div>
        {f ? (
          <>
            <div className="cx-note">
              {f.state === 'custom' ? (
                <Callout tone="warn" icon="edit">
                  Customized. Theme updates to this file wait for your review.
                  {f.base != null && <Btn size="sm" onClick={() => setDiff(f)}>Compare with original</Btn>}
                  {!readOnly && <Btn size="sm" onClick={() => revert(f.path, 'revert')}>Revert</Btn>}
                </Callout>
              ) : f.state === 'added' ? (
                <Callout tone="ok" icon="plusc">
                  Your own file.
                  {!readOnly && !['layout/theme.liquid', 'config/settings_schema.json', 'templates/index.json'].includes(f.path) && <Btn size="sm" onClick={() => revert(f.path, 'delete')}>Delete</Btn>}
                </Callout>
              ) : (
                <Callout icon="info">Theme original. Saving a change makes your own copy of just this file; the rest keep getting theme updates.</Callout>
              )}
            </div>
            {f.text ? (
              <CodeArea key={f.path} value={f.content} lang={lang(f.path)} readOnly={readOnly} goLine={goLine} onChange={(v) => setOpen((o) => ({ ...o, [f.path]: { ...o[f.path], content: v } }))} />
            ) : (
              <div className="cx-ed" style={{ display: 'grid', placeItems: 'center', padding: 24 }}>
                {/\.(png|jpe?g|gif|webp|avif|svg|ico)$/i.test(f.path) ? <img src={f.url} alt={f.path} style={{ maxWidth: '80%', maxHeight: '60vh', border: '1px solid var(--line)', borderRadius: 8 }} /> : <p className="muted">Binary file · {Math.round(f.size / 1024)} KB</p>}
              </div>
            )}
            <div className="cx-bar">
              <span>{f.path}</span>
              <span>{f.text ? LANG_NAME[lang(f.path)] : 'File'}</span>
              {f.text && <span>{f.content.split('\n').length} lines</span>}
              <span className="spacer" />
              {!readOnly && f.text && (
                <>
                  <span>⌘S saves</span>
                  <Btn size="sm" kind="primary" onClick={save} disabled={!dirty(f.path)} busy={saving}>
                    Save
                  </Btn>
                </>
              )}
            </div>
          </>
        ) : (
          <div style={{ display: 'grid', placeItems: 'center', flex: 1 }}>
            <p className="muted">Open a file from the list.</p>
          </div>
        )}
      </main>
      <aside className="ed-right">
        <div className="ed-scroll">
          <div className="ins-g">
            <div className="ins-gh">
              Theme check
              <span>{checking ? 'Checking…' : issues ? `${errors} errors · ${warnings} warnings` : ''}</span>
            </div>
            {issues && !issues.length && (
              <p className="row tight muted" style={{ fontSize: 13 }}>
                <Icon n="okc" cls="sm up" /> No problems found.
              </p>
            )}
            {issues?.slice(0, 80).map((i, n) => (
              <button key={n} type="button" className={`prob ${i.severity === 'error' ? 'err' : i.severity === 'warning' ? 'warn' : 'info'}`} onClick={() => openFile(i.file, i.line)}>
                <Icon n={i.severity === 'error' ? 'xc' : i.severity === 'warning' ? 'alert' : 'info'} cls="sm" />
                <span>
                  {i.message}
                  <code>
                    {i.file}
                    {i.line ? `:${i.line}` : ''}
                  </code>
                </span>
              </button>
            ))}
            <div>
              <Btn size="sm" icon="refresh" onClick={check} busy={checking}>
                Check again
              </Btn>
            </div>
          </div>
          {f && (
            <div className="ins-g">
              <div className="ins-gh">
                History
                <span>{f.path.split('/').pop()}</span>
              </div>
              {history == null ? (
                <p className="muted" style={{ fontSize: 13 }}>Loading…</p>
              ) : history.length ? (
                history.slice(0, 20).map((h) => (
                  <div key={h.id} className="row between" style={{ fontSize: 13 }}>
                    <span>
                      {new Date(h.savedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                      {h.current && <span className="muted"> · current</span>}
                    </span>
                    {!h.current && !readOnly && (
                      <Btn
                        size="sm"
                        kind="ghost"
                        onClick={async () => {
                          const v = await run(() => get<{ content: string }>(`${T}/file-version?path=${encodeURIComponent(f.path)}&v=${h.id}`));
                          if (v) {
                            setOpen((o) => ({ ...o, [f.path]: { ...o[f.path], content: v.content } }));
                            toast('Loaded that version. Save to restore it.', 'history');
                          }
                        }}
                      >
                        Load
                      </Btn>
                    )}
                  </div>
                ))
              ) : (
                <p className="muted" style={{ fontSize: 13 }}>{f.state === 'base' ? 'The theme original. Saved versions appear here.' : 'No earlier versions.'}</p>
              )}
            </div>
          )}
          <div className="ins-g">
            <div className="ins-gh">Liquid quick reference</div>
            <div className="cheat">
              <code>{'{{ tour.name }}'}</code>
              <code>{'{{ tour.price | money }}'}</code>
              <code>{"{{ tour.featured_image | image_url: width: 800 | image_tag }}"}</code>
              <code>{"{% render 'tour-card', tour: tour %}"}</code>
              <code>{"{{ 'theme.css' | asset_url | stylesheet_tag }}"}</code>
              <code>{'{% for block in section.blocks %}…{% endfor %}'}</code>
            </div>
          </div>
        </div>
      </aside>
      {diff && <DiffModal file={diff} onClose={() => setDiff(null)} />}
      {newFile && (
        <NewFile
          existing={new Set(files?.map((x) => x.path))}
          onClose={() => setNewFile(false)}
          onCreate={async (path, content) => {
            const r = await run(() => api<{ rev: number }>('PUT', `${T}/file?path=${encodeURIComponent(path)}`, { content, rev: rev.current }), `${path} created`);
            if (!r) return;
            rev.current = r.rev;
            setNewFile(false);
            await loadFiles();
            openFile(path);
            check();
          }}
        />
      )}
    </div>
  );
}

/* ---------- the editing surface: a textarea over highlighted code ---------- */

function CodeArea({ value, lang: lg, onChange, readOnly, goLine }: { value: string; lang: string; onChange: (v: string) => void; readOnly: boolean; goLine: number | null }) {
  const ta = useRef<HTMLTextAreaElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const lines = value.split('\n');
  const longest = lines.reduce((m, l) => Math.max(m, l.length), 0);
  useEffect(() => {
    if (!goLine || !ta.current || !scroller.current) return;
    const lh = parseFloat(getComputedStyle(ta.current).lineHeight) || 21;
    scroller.current.scrollTop = Math.max(0, (goLine - 5) * lh);
    const pos = lines.slice(0, goLine - 1).reduce((n, l) => n + l.length + 1, 0);
    ta.current.focus();
    ta.current.setSelectionRange(pos, pos + (lines[goLine - 1]?.length ?? 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goLine]);
  const html = useMemo(() => highlight(value, lg) + '\n', [value, lg]);
  return (
    <div className="cx-ed" ref={scroller}>
      <div className="cx-gut" aria-hidden="true">
        {lines.map((_, i) => i + 1).join('\n')}
      </div>
      <div className="cx-stack" style={{ minWidth: `calc(${longest + 4}ch + 34px)` }}>
        <pre className="cx-code cx-hl" aria-hidden="true" dangerouslySetInnerHTML={{ __html: html }} />
        <textarea
          ref={ta}
          className="cx-code cx-input"
          value={value}
          readOnly={readOnly}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          wrap="off"
          aria-label="File contents"
          rows={lines.length + 1}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            const el = e.currentTarget;
            if (e.key === 'Tab' && !e.metaKey && !e.ctrlKey) {
              e.preventDefault();
              const { selectionStart: s, selectionEnd: en } = el;
              const next = value.slice(0, s) + '  ' + value.slice(en);
              onChange(next);
              requestAnimationFrame(() => el.setSelectionRange(s + 2, s + 2));
            } else if (e.key === 'Enter' && !e.metaKey) {
              // Keep the indentation of the line above.
              const s = el.selectionStart;
              const lineStart = value.lastIndexOf('\n', s - 1) + 1;
              const indent = /^[ \t]*/.exec(value.slice(lineStart, s))?.[0] ?? '';
              if (indent) {
                e.preventDefault();
                const next = value.slice(0, s) + '\n' + indent + value.slice(el.selectionEnd);
                onChange(next);
                requestAnimationFrame(() => el.setSelectionRange(s + 1 + indent.length, s + 1 + indent.length));
              }
            }
          }}
        />
      </div>
    </div>
  );
}

const RX: Record<string, RegExp> = {
  liquid: /(\{%-?\s*comment\s*-?%\}[\s\S]*?\{%-?\s*endcomment\s*-?%\}|<!--[\s\S]*?-->)|(\{%-?[\s\S]*?-?%\}|\{\{-?[\s\S]*?-?\}\})|(<\/?[a-zA-Z][\w-]*|\/?>)|("[^"\n]*")/g,
  json: /("(?:[^"\\\n]|\\.)*")(\s*:)?|(\b(?:true|false|null)\b|-?\b\d+(?:\.\d+)?\b)/g,
  css: /(\/\*[\s\S]*?\*\/)|("[^"\n]*"|'[^'\n]*')|(#[0-9a-fA-F]{3,8}\b|-?\b\d+(?:\.\d+)?(?:px|rem|em|%|s|ms|vh|vw|fr)?\b)|(@[a-z-]+|[a-z-]+(?=\s*:))/g,
  js: /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("[^"\n]*"|'[^'\n]*'|`[^`]*`)|(\b(?:const|let|var|function|return|if|else|for|of|new|class|import|export|from|await|async)\b)|(\b\d+\b)/g
};
const CLS: Record<string, string[]> = { liquid: ['c', 'lq', 'tg', 'st'], css: ['c', 'st', 'nu', 'kw'], js: ['c', 'st', 'kw', 'nu'] };
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
export function highlight(src: string, lg: string): string {
  if (src.length > 400_000) return esc(src);
  const re = new RegExp(RX[lg].source, 'g');
  let out = '';
  let i = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    if (!m[0]) {
      re.lastIndex++;
      continue;
    }
    out += esc(src.slice(i, m.index));
    if (lg === 'json') out += m[1] ? `<span class="${m[2] ? 'ky' : 'st'}">${esc(m[1])}</span>${m[2] ? esc(m[2]) : ''}` : `<span class="nu">${esc(m[3])}</span>`;
    else {
      const g = [1, 2, 3, 4].find((n) => m![n] != null)!;
      out += `<span class="${CLS[lg][g - 1]}">${esc(m[0])}</span>`;
    }
    i = re.lastIndex;
  }
  return out + esc(src.slice(i));
}

/* ---------- compare ---------- */

/** Line diff (LCS) between the original and your version, with unchanged runs folded. */
function lineDiff(a: string[], b: string[]): { t: ' ' | '-' | '+'; s: string }[] {
  const n = a.length;
  const m = b.length;
  if (n * m > 4_000_000) return [...a.map((s) => ({ t: '-' as const, s })), ...b.map((s) => ({ t: '+' as const, s }))];
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: { t: ' ' | '-' | '+'; s: string }[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) (out.push({ t: ' ', s: a[i] }), i++, j++);
    else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ t: '-', s: a[i++] });
    else out.push({ t: '+', s: b[j++] });
  }
  while (i < n) out.push({ t: '-', s: a[i++] });
  while (j < m) out.push({ t: '+', s: b[j++] });
  return out;
}

function DiffModal({ file, onClose }: { file: Open; onClose: () => void }) {
  const rows = useMemo(() => lineDiff((file.base ?? '').split('\n'), file.content.split('\n')), [file]);
  const added = rows.filter((r) => r.t === '+').length;
  const removed = rows.filter((r) => r.t === '-').length;
  const out: { t: string; s: string }[] = [];
  for (let k = 0; k < rows.length; k++) {
    const near = rows.slice(Math.max(0, k - 3), k + 4).some((r) => r.t !== ' ');
    if (rows[k].t !== ' ' || near) out.push(rows[k]);
    else if (out[out.length - 1]?.t !== 's') out.push({ t: 's', s: '' });
  }
  return (
    <Modal wide title={`${file.path}: original → yours`} onClose={onClose} foot={<Btn onClick={onClose}>Close</Btn>}>
      <p className="muted" style={{ marginBottom: 10 }}>
        <span className="up">+{added}</span> · <span className="down">−{removed}</span> lines
      </p>
      <div className="diff">
        {out.map((r, k) =>
          r.t === 's' ? (
            <div key={k} className="s">
              ⋯ unchanged lines
            </div>
          ) : (
            <div key={k} className={r.t === '+' ? 'a' : r.t === '-' ? 'd' : ''}>
              {r.t} {r.s}
            </div>
          )
        )}
      </div>
    </Modal>
  );
}

const STARTERS: Record<string, (name: string) => string> = {
  sections: (n) => `<div class="page-width section-pad">
  {%- if section.settings.heading != blank -%}
    <h2>{{ section.settings.heading | escape }}</h2>
  {%- endif -%}
</div>

{% schema %}
{
  "name": "${n.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase())}",
  "settings": [
    { "type": "text", "id": "heading", "label": "Heading", "default": "New section" },
    { "type": "color_scheme", "id": "color_scheme", "label": "Colour scheme", "default": "light" }
  ],
  "presets": [{ "name": "${n.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase())}" }]
}
{% endschema %}
`,
  snippets: () => `{%- comment -%} Use with {% render '${'name'}' %} {%- endcomment -%}\n`,
  templates: () => `{\n  "sections": {\n    "main": { "type": "content", "settings": {} }\n  },\n  "order": ["main"]\n}\n`,
  assets: () => '',
  locales: () => '{\n}\n',
  layout: () => `<!doctype html>\n<html lang="{{ site.locale }}">\n<head>\n  {{ content_for_header }}\n</head>\n<body>\n  {{ content_for_layout }}\n</body>\n</html>\n`,
  config: () => '{\n}\n'
};
const EXT: Record<string, string[]> = { sections: ['.liquid', '.json'], snippets: ['.liquid'], templates: ['.json', '.liquid'], assets: ['.css', '.js', '.svg', '.json'], locales: ['.json'], layout: ['.liquid'], config: ['.json'] };

function NewFile({ existing, onClose, onCreate }: { existing: Set<string>; onClose: () => void; onCreate: (path: string, content: string) => void }) {
  const [dir, setDir] = useState('sections');
  const [name, setName] = useState('');
  const [ext, setExt] = useState('.liquid');
  const base = name.trim().replace(/\.[a-z]+$/i, '').replace(/[^a-z0-9._-]+/gi, '-').toLowerCase();
  const path = `${dir}/${base}${ext}`;
  const taken = existing.has(path);
  return (
    <Modal
      title="New file"
      onClose={onClose}
      foot={
        <>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn kind="primary" disabled={!base || taken} onClick={() => onCreate(path, dir === 'snippets' ? STARTERS.snippets(base).replace("'name'", `'${base}'`) : (STARTERS[dir]?.(base) ?? ''))}>
            Create file
          </Btn>
        </>
      }
    >
      <div className="stack">
        <Field label="Folder">
          <select
            className="sel"
            value={dir}
            onChange={(e) => {
              setDir(e.target.value);
              setExt(EXT[e.target.value][0]);
            }}
          >
            {DIRS.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </Field>
        <Field label="Name" hint={taken ? `${path} already exists` : dir === 'templates' ? 'For example page.faq or tour.private-charter' : undefined}>
          <div className="row tight" style={{ flexWrap: 'nowrap' }}>
            <input className="in" value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder={dir === 'templates' ? 'page.faq' : 'my-section'} />
            <select className="sel" value={ext} onChange={(e) => setExt(e.target.value)} style={{ width: 110 }}>
              {EXT[dir].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </div>
        </Field>
        <p className="muted" style={{ fontSize: 13 }}>
          <code>{path}</code>
        </p>
      </div>
    </Modal>
  );
}
