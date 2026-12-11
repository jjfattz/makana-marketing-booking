import { useEffect, useRef, useState } from 'react';
import { Crumbs, useAccount } from '../App.tsx';
import { api, get, type Media } from '../api.ts';
import { Btn, Card, Drawer, Empty, ErrorBox, Field, Icon, Loading, Modal, PageHead, ago, bytes, useAction, useConfirm, useLoad, useRoute, useToast } from '../ui.tsx';

const ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,image/avif,image/svg+xml';

/** Uploads files one by one; returns what was stored. */
export function useUpload() {
  const { acct } = useAccount();
  const toast = useToast();
  const [busy, setBusy] = useState(0);
  const upload = async (files: FileList | File[]) => {
    const out: Media[] = [];
    const list = [...files];
    setBusy(list.length);
    for (const f of list) {
      try {
        out.push(await api<Media>('POST', `/accounts/${acct.account.id}/media?filename=${encodeURIComponent(f.name)}`, undefined, { raw: f, type: f.type || 'application/octet-stream' }));
      } catch (e) {
        toast(`${f.name}: ${(e as Error).message}`, 'alert');
      }
      setBusy((n) => n - 1);
    }
    if (out.length) toast(out.length === 1 ? 'Photo uploaded' : `${out.length} photos uploaded`);
    return out;
  };
  return { upload, busy };
}

function UploadButton({ onDone, label = 'Upload', kind = '', size = '' }: { onDone: (list: Media[]) => void; label?: string; kind?: '' | 'primary'; size?: '' | 'sm' }) {
  const input = useRef<HTMLInputElement>(null);
  const { upload, busy } = useUpload();
  return (
    <>
      <Btn kind={kind} size={size} icon="upload" busy={busy > 0} onClick={() => input.current?.click()}>
        {busy ? `Uploading ${busy}…` : label}
      </Btn>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        multiple
        hidden
        onChange={async (e) => {
          if (e.target.files?.length) onDone(await upload(e.target.files));
          e.target.value = '';
        }}
      />
    </>
  );
}

function Grid({ items, selected, onSelect }: { items: Media[]; selected?: Set<string>; onSelect: (m: Media) => void }) {
  return (
    <div className="media-grid">
      {items.map((m) => (
        <button key={m.id} type="button" className={`media-c ${selected?.has(m.id) ? 'on' : ''}`} onClick={() => onSelect(m)} title={m.filename}>
          <span className="media-th">
            <img src={m.url} alt={m.alt} loading="lazy" />
            {selected?.has(m.id) && (
              <span className="media-ck">
                <Icon n="check" cls="sm" />
              </span>
            )}
          </span>
          <span className="media-n">{m.filename}</span>
        </button>
      ))}
    </div>
  );
}

export function MediaLibrary() {
  const { acct, can } = useAccount();
  const { path } = useRoute();
  const a = acct.account.id;
  const media = useLoad((s) => get<Media[]>(`/accounts/${a}/media`, s), [a]);
  const [open, setOpen] = useState<Media | null>(null);
  const [drag, setDrag] = useState(false);
  const { upload } = useUpload();
  const autoUpload = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (path.includes('upload=1')) autoUpload.current?.querySelector<HTMLButtonElement>('button')?.click();
  }, [path]);
  const add = (list: Media[]) => media.set((d) => [...list, ...d]);
  return (
    <>
      <Crumbs items={[[null, 'Photos & files']]} />
      <PageHead title="Photos & files" sub="Photos for tours, categories and your websites. Drop files anywhere on this page to upload.">
        {can('catalog', 'full') && (
          <div ref={autoUpload}>
            <UploadButton kind="primary" label="Upload photos" onDone={add} />
          </div>
        )}
      </PageHead>
      {media.error && <ErrorBox error={media.error} retry={media.reload} />}
      {!media.data && !media.error && <Loading />}
      {media.data && (
        <div
          className={`card ${drag ? 'drop-on' : ''}`}
          style={{ padding: 16 }}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={async (e) => {
            e.preventDefault();
            setDrag(false);
            if (can('catalog', 'full') && e.dataTransfer.files.length) add(await upload(e.dataTransfer.files));
          }}
        >
          {media.data.length ? <Grid items={media.data} onSelect={setOpen} /> : <Empty icon="image" title="No photos yet">Upload JPG, PNG, WebP or SVG files up to 20 MB.</Empty>}
        </div>
      )}
      {open && <MediaDrawer m={open} onClose={() => setOpen(null)} onChange={(m) => (media.set((d) => d.map((x) => (x.id === m.id ? m : x))), setOpen(m))} onDelete={() => (media.set((d) => d.filter((x) => x.id !== open.id)), setOpen(null))} />}
    </>
  );
}

function MediaDrawer({ m, onClose, onChange, onDelete }: { m: Media; onClose: () => void; onChange: (m: Media) => void; onDelete: () => void }) {
  const { acct, can } = useAccount();
  const run = useAction();
  const confirm = useConfirm();
  const [alt, setAlt] = useState(m.alt);
  const ro = !can('catalog', 'full');
  return (
    <Drawer
      title={m.filename}
      onClose={onClose}
      foot={
        !ro && (
          <>
            <Btn
              kind="ghost danger"
              icon="trash"
              onClick={async () => {
                if (!(await confirm({ title: 'Delete this file?', body: 'Pages that use it will show a broken image until you pick another. This can’t be undone.', ok: 'Delete', danger: true }))) return;
                if (await run(() => api('DELETE', `/accounts/${acct.account.id}/media/${m.id}`), 'File deleted')) onDelete();
              }}
            >
              Delete
            </Btn>
            <span className="spacer" />
            <Btn kind="primary" disabled={alt === m.alt} onClick={async () => {
              const next = await run(() => api<Media>('PATCH', `/accounts/${acct.account.id}/media/${m.id}`, { alt }), 'Saved');
              if (next) onChange(next);
            }}>
              Save
            </Btn>
          </>
        )
      }
    >
      <div className="stack">
        <div style={{ borderRadius: 10, overflow: 'hidden', border: '1px solid var(--line)', background: 'var(--panel-2)' }}>
          <img src={m.url} alt={m.alt} style={{ display: 'block', width: '100%' }} />
        </div>
        <Field label="Alt text" hint="Describe the photo for people using screen readers and for search engines.">
          <textarea className="ta" value={alt} onChange={(e) => setAlt(e.target.value)} readOnly={ro} style={{ minHeight: 70 }} />
        </Field>
        <dl className="fi-kv">
          <dt>Type</dt>
          <dd>{m.contentType}</dd>
          <dt>Size</dt>
          <dd>{bytes(m.size)}{m.width ? ` · ${m.width} × ${m.height}` : ''}</dd>
          <dt>Uploaded</dt>
          <dd>{ago(m.createdAt)}</dd>
          <dt>Address</dt>
          <dd>
            <code>{m.url}</code>
          </dd>
        </dl>
      </div>
    </Drawer>
  );
}

/** Pick one or more photos from the library, or upload new ones. */
export function MediaPicker({ onPick, onClose, multiple }: { onPick: (m: Media[]) => void; onClose: () => void; multiple?: boolean }) {
  const { acct, can } = useAccount();
  const media = useLoad((s) => get<Media[]>(`/accounts/${acct.account.id}/media`, s), [acct.account.id]);
  const [sel, setSel] = useState<Media[]>([]);
  const ids = new Set(sel.map((m) => m.id));
  const toggle = (m: Media) => {
    if (!multiple) return onPick([m]);
    setSel((s) => (ids.has(m.id) ? s.filter((x) => x.id !== m.id) : [...s, m]));
  };
  return (
    <Modal
      wide
      title="Choose photos"
      onClose={onClose}
      foot={
        <>
          {can('catalog', 'full') && <UploadButton label="Upload" onDone={(list) => (media.set((d) => [...list, ...d]), multiple ? setSel((s) => [...s, ...list]) : list[0] && onPick([list[0]]))} />}
          <span className="spacer" />
          <Btn onClick={onClose}>Cancel</Btn>
          {multiple && (
            <Btn kind="primary" disabled={!sel.length} onClick={() => onPick(sel)}>
              Add {sel.length || ''} {sel.length === 1 ? 'photo' : 'photos'}
            </Btn>
          )}
        </>
      }
    >
      {media.data ? media.data.length ? <div style={{ maxHeight: '60vh', overflow: 'auto' }}><Grid items={media.data} selected={ids} onSelect={toggle} /></div> : <Empty icon="image" title="No photos yet">Upload some to get started.</Empty> : <Loading />}
    </Modal>
  );
}
