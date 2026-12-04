// Small helpers shared by every screen: server calls, building elements, dialogs, notices with Undo.

export class ApiError extends Error {
  status: number;
  constructor(msg: string, status: number) {
    super(msg);
    this.status = status;
  }
}

/** Calls the admin API. Throws ApiError with a plain-language message on failure. */
export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; form?: FormData; signal?: AbortSignal } = {}): Promise<T> {
  const method = opts.method ?? (opts.body !== undefined || opts.form ? 'POST' : 'GET');
  let res: Response;
  try {
    res = await fetch(`/api/admin/${path}`, {
      method,
      credentials: 'same-origin',
      signal: opts.signal,
      headers: { ...(method !== 'GET' ? { 'x-htg-admin': '1' } : {}), ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError('No connection. Check the internet connection; your work is kept on this device and will be saved when you are back online.', 0);
  }
  const data = (res.headers.get('content-type') ?? '').includes('application/json') ? await res.json().catch(() => ({})) : null;
  if (res.status === 401 && data?.signin) {
    location.href = '/admin/login';
    throw new ApiError('Please sign in again.', 401);
  }
  if (!res.ok) throw new ApiError(data?.error ?? `Something went wrong (${res.status}).`, res.status);
  return data as T;
}

type Child = Node | string | number | false | null | undefined | Child[];

// Screens build content with `cond ? h(...) : null`. Make the DOM's own append/prepend/replaceChildren
// skip null, false and undefined (instead of printing "null") so those can be passed straight in.
type Maybe = Node | string | null | undefined | false;
declare global {
  interface ParentNode {
    append(...nodes: Maybe[]): void;
    prepend(...nodes: Maybe[]): void;
    replaceChildren(...nodes: Maybe[]): void;
  }
}
for (const m of ['append', 'prepend', 'replaceChildren'] as const) {
  for (const proto of [Element.prototype, DocumentFragment.prototype]) {
    const orig = proto[m] as (...n: (Node | string)[]) => void;
    (proto as any)[m] = function (this: ParentNode, ...nodes: Maybe[]) {
      return orig.apply(this, nodes.filter((n): n is Node | string => n != null && n !== false));
    };
  }
}
type Attrs = Record<string, unknown> & { class?: string; style?: string };

/** h('button', { class: 'btn', onclick }, 'Save') */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs | null = null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs)
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k in el && k !== 'list' && k !== 'form' && typeof v !== 'string') (el as any)[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  append(el, children);
  return el;
}
export function append(el: Node, children: Child[]) {
  for (const c of children.flat(Infinity as 1) as Child[]) {
    if (c === null || c === undefined || c === false) continue;
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}
export const clear = (el: Element) => { while (el.firstChild) el.firstChild.remove(); return el; };

let uid = 0;
export const id = (p = 'f') => `${p}-${++uid}`;

// ---- notices ------------------------------------------------------------------------------------------

/** A notice at the bottom of the screen. With `undo`, it shows an Undo button for 10 seconds. */
export function toast(message: string, opts: { undo?: () => unknown; bad?: boolean; ms?: number } = {}) {
  const box = document.getElementById('toasts')!;
  const t = h('div', { class: `toast${opts.bad ? ' bad' : ''}`, role: opts.bad ? 'alert' : 'status' }, h('span', null, message));
  let timer: number;
  const close = () => { clearTimeout(timer); t.remove(); };
  if (opts.undo) {
    t.append(h('button', { type: 'button', onclick: async () => { close(); try { await opts.undo!(); toast('Undone.'); } catch (e) { toast((e as Error).message, { bad: true }); } } }, 'Undo'));
  } else t.append(h('button', { type: 'button', onclick: close, 'aria-label': 'Close' }, 'OK'));
  box.append(t);
  timer = window.setTimeout(close, opts.ms ?? (opts.undo ? 10000 : opts.bad ? 9000 : 4000));
}
export const fail = (e: unknown) => toast((e as Error).message ?? String(e), { bad: true });

// ---- dialogs ------------------------------------------------------------------------------------------

export function modal(opts: { title: string; body: Child; actions: { label: string; kind?: 'primary' | 'line' | 'danger'; onClick?: () => unknown | Promise<unknown>; close?: boolean }[]; wide?: boolean; onClose?: () => void }) {
  const dlg = h('dialog', { class: `modal${opts.wide ? ' wide' : ''}`, 'aria-labelledby': 'mh' });
  const foot = h('div', { class: 'modal-foot' });
  dlg.append(h('div', { class: 'modal-body' }, h('h2', { id: 'mh' }, opts.title), opts.body), foot);
  const close = () => { dlg.close(); dlg.remove(); opts.onClose?.(); };
  for (const a of opts.actions) {
    const b = h('button', { type: 'button', class: `btn ${a.kind ?? 'line'}` }, a.label);
    b.addEventListener('click', async () => {
      if (a.onClick) {
        b.disabled = true;
        try {
          const r = await a.onClick();
          if (r === false) return;
        } catch (e) {
          fail(e);
          return;
        } finally {
          b.disabled = false;
        }
      }
      if (a.close !== false) close();
    });
    foot.append(b);
  }
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  document.body.append(dlg);
  dlg.showModal();
  return { dlg, close, foot };
}

/** "Are you sure?" Resolves true when confirmed. */
export function confirmBox(title: string, text: Child, yes = 'Yes', kind: 'primary' | 'danger' = 'primary'): Promise<boolean> {
  return new Promise((resolve) => {
    let answered = false;
    modal({
      title,
      body: typeof text === 'string' ? h('p', null, text) : text,
      actions: [
        { label: 'Cancel', kind: 'line', onClick: () => { answered = true; resolve(false); } },
        { label: yes, kind, onClick: () => { answered = true; resolve(true); } },
      ],
      onClose: () => { if (!answered) resolve(false); },
    });
  });
}

/** Asks for a line of text. */
export function promptBox(title: string, label: string, value = '', help = ''): Promise<string | null> {
  return new Promise((resolve) => {
    const fid = id();
    const input = h('input', { type: 'text', id: fid, value });
    let done = false;
    const m = modal({
      title,
      body: h('div', { class: 'field' }, h('label', { for: fid }, label), help && h('span', { class: 'help' }, help), input),
      actions: [
        { label: 'Cancel', onClick: () => { done = true; resolve(null); } },
        { label: 'OK', kind: 'primary', onClick: () => { done = true; resolve(input.value.trim()); } },
      ],
      onClose: () => { if (!done) resolve(null); },
    });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') (m.foot.lastElementChild as HTMLButtonElement).click(); });
    input.focus();
  });
}

// ---- formatting ---------------------------------------------------------------------------------------

const NY = 'America/New_York';
export const when = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(iso);
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 45) return 'just now';
  if (diff < 3600) return `${Math.round(diff / 60)} min ago`;
  const today = new Date().toLocaleDateString('en-US', { timeZone: NY });
  const day = d.toLocaleDateString('en-US', { timeZone: NY });
  const time = d.toLocaleTimeString('en-US', { timeZone: NY, hour: 'numeric', minute: '2-digit' });
  if (day === today) return `today at ${time}`;
  return `${d.toLocaleDateString('en-US', { timeZone: NY, month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })} at ${time}`;
};
export const dateLong = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** Thumbnail address for a picture (site assets, panel uploads, or /public files). */
export const thumb = (src: string, w = 360) =>
  !src ? '' : src.startsWith('/') ? src : `/api/admin/file?path=${encodeURIComponent(`src/assets/${src}`)}&w=${w}`;

/** Saves a file the browser received (CSV exports, reports). */
export function saveText(text: string, name: string, type = 'text/csv') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
