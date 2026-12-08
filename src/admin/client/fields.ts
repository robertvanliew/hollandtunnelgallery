// Builds an editing form from field descriptors (src/lib/fields.ts). The form edits a plain object in
// place and calls onChange after every edit, which drives autosave.
import type { Field, FieldSection, ImageValue } from '../../lib/fields';
import { DAYS, hoursWithAppointment, type Hours } from '../../lib/hours';
import { api, confirmBox, fail, h, id, thumb, toast } from './ui';
import { richText } from './richtext';

export interface FormCtx {
  onChange: () => void;
  /** Called when a field loses focus (autosave also saves then). */
  onBlur: () => void;
  /** Folder for uploaded pictures: shows, pages, rent… */
  folder: string;
}

export function buildForm(sections: FieldSection[], data: Record<string, any>, ctx: FormCtx) {
  const root = h('div', { class: 'form' });
  for (const s of sections) {
    const card = h('section', { class: 'card' }, h('h2', null, s.title), s.help && h('p', { class: 'help' }, s.help));
    for (const f of s.fields) card.append(fieldEl(f, data, ctx));
    root.append(card);
  }
  root.addEventListener('focusout', () => ctx.onBlur());
  return root;
}

function labelFor(f: Field, fid: string, tag: 'label' | 'span' = 'label') {
  return h(tag as 'label', { for: tag === 'label' ? fid : undefined, class: tag === 'span' ? 'label' : undefined, id: `${fid}-l` },
    f.label, f.required ? h('span', { class: 'req', 'aria-hidden': 'true' }, ' *') : null);
}
const helpEl = (f: Field, fid: string) => (f.help ? h('span', { class: 'help', id: `${fid}-h` }, f.help) : null);

export function fieldEl(f: Field, data: Record<string, any>, ctx: FormCtx): HTMLElement {
  const fid = id();
  const set = (v: unknown) => { data[f.key] = v; ctx.onChange(); };
  const wrap = h('div', { class: 'field' });
  const describedBy = f.help ? `${fid}-h` : undefined;

  switch (f.type) {
    case 'text': case 'url': case 'email': case 'tel': case 'date': case 'time': case 'number': {
      const input = h('input', {
        id: fid, type: f.type, value: data[f.key] ?? '', placeholder: (f as any).placeholder, required: f.required,
        'aria-describedby': describedBy, autocomplete: 'off', spellcheck: f.type === 'text' ? 'true' : 'false',
        inputmode: f.type === 'url' ? 'url' : undefined,
      });
      input.addEventListener('input', () => set(f.type === 'number' ? (input.value === '' ? '' : Number(input.value)) : input.value));
      wrap.append(labelFor(f, fid), helpEl(f, fid), input);
      return wrap;
    }
    case 'textarea': {
      const ta = h('textarea', { id: fid, rows: 5, placeholder: (f as any).placeholder, 'aria-describedby': describedBy }, data[f.key] ?? '');
      ta.addEventListener('input', () => set(ta.value));
      wrap.append(labelFor(f, fid), helpEl(f, fid), ta);
      return wrap;
    }
    case 'richtext': {
      const rt = richText(data[f.key] ?? '', (html) => set(html), { labelledBy: `${fid}-l`, describedBy, inline: /^One paragraph/.test(f.help ?? '') });
      wrap.append(labelFor(f, fid, 'span'), helpEl(f, fid), rt);
      return wrap;
    }
    case 'select': {
      const sel = h('select', { id: fid, 'aria-describedby': describedBy },
        f.options.map((o) => h('option', { value: o.value, selected: (data[f.key] ?? f.options[0]?.value) === o.value }, o.label)));
      if (data[f.key] === undefined) data[f.key] = f.options[0]?.value;
      sel.addEventListener('change', () => set(sel.value));
      wrap.append(labelFor(f, fid), helpEl(f, fid), sel);
      return wrap;
    }
    case 'checkbox': {
      const cb = h('input', { id: fid, type: 'checkbox', checked: !!data[f.key] });
      cb.addEventListener('change', () => set(cb.checked));
      wrap.append(h('label', { class: 'check', for: fid }, cb, f.label), helpEl(f, fid));
      return wrap;
    }
    case 'image': {
      wrap.append(labelFor(f, fid, 'span'), helpEl(f, fid), imageCard(data[f.key] ?? null, (v) => set(v), ctx, { single: true, caption: !!(f as { captions?: boolean }).captions }));
      return wrap;
    }
    case 'images': {
      if (!Array.isArray(data[f.key])) data[f.key] = [];
      wrap.append(labelFor(f, fid, 'span'), helpEl(f, fid), imagesList(data[f.key], ctx, !!(f as { captions?: boolean }).captions));
      return wrap;
    }
    case 'pdf': {
      wrap.append(labelFor(f, fid, 'span'), helpEl(f, fid), pdfField(data[f.key] ?? null, (v) => set(v)));
      return wrap;
    }
    case 'strings': {
      if (!Array.isArray(data[f.key])) data[f.key] = [];
      wrap.append(labelFor(f, fid, 'span'), helpEl(f, fid), stringsList(data[f.key], f.itemLabel, ctx));
      return wrap;
    }
    case 'list': {
      if (!Array.isArray(data[f.key])) data[f.key] = [];
      wrap.append(labelFor(f, fid, 'span'), helpEl(f, fid), objectList(data[f.key], f, ctx));
      return wrap;
    }
    case 'group': {
      if (!data[f.key] || typeof data[f.key] !== 'object') data[f.key] = {};
      const fs = h('fieldset', { class: 'group' }, h('legend', null, f.label), helpEl(f, fid));
      for (const sub of f.fields) fs.append(fieldEl(sub, data[f.key], ctx));
      return fs;
    }
    case 'hours': {
      if (!data[f.key]) data[f.key] = { days: {}, byAppointment: true };
      wrap.append(labelFor(f, fid, 'span'), helpEl(f, fid), hoursField(data[f.key], ctx));
      return wrap;
    }
  }
}

// ---- reorderable lists (drag the handle, or use Move up / Move down) --------------------------------

export function sortable<T>(arr: T[], render: (item: T, i: number) => { el: HTMLElement; title?: string }, ctx: FormCtx, opts: { itemLabel: string; onRemoved?: () => void }) {
  const ul = h('ul', { class: 'sort' });
  const draw = () => {
    ul.replaceChildren(
      ...arr.map((item, i) => {
        const { el, title } = render(item, i);
        const li = h('li', { dataset: { i: String(i) } });
        const handle = h('button', { type: 'button', class: 'handle', 'aria-label': `Drag to move ${opts.itemLabel} ${i + 1}`, title: 'Drag to move' }, '⠿');
        const up = h('button', { type: 'button', class: 'icon-btn', disabled: i === 0, onclick: () => move(i, i - 1) }, 'Move up');
        const down = h('button', { type: 'button', class: 'icon-btn', disabled: i === arr.length - 1, onclick: () => move(i, i + 1) }, 'Move down');
        const del = h('button', { type: 'button', class: 'icon-btn danger', onclick: () => remove(i) }, 'Remove');
        li.append(h('div', { class: 'item-head' }, handle, h('span', { class: 'item-title' }, title ?? `${opts.itemLabel} ${i + 1}`), up, down, del), el);
        dragHandle(handle, li, ul, (from, to) => move(from, to));
        return li;
      }),
    );
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= arr.length || from === to) return;
    const [x] = arr.splice(from, 1);
    arr.splice(to, 0, x);
    ctx.onChange();
    draw();
    (ul.children[to]?.querySelector('.handle') as HTMLElement | null)?.focus();
  };
  const remove = (i: number) => {
    const [x] = arr.splice(i, 1);
    ctx.onChange();
    draw();
    opts.onRemoved?.();
    toast(`${opts.itemLabel} removed.`, { undo: () => { arr.splice(i, 0, x); ctx.onChange(); draw(); } });
  };
  draw();
  return { ul, draw };
}

/** Pointer-based dragging, so it works with a finger on an iPad as well as a mouse. */
function dragHandle(handle: HTMLElement, li: HTMLElement, ul: HTMLElement, done: (from: number, to: number) => void) {
  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const from = [...ul.children].indexOf(li);
    li.classList.add('dragging');
    const onMove = (ev: PointerEvent) => {
      const over = [...ul.children].find((c) => {
        const r = c.getBoundingClientRect();
        return c !== li && ev.clientY > r.top && ev.clientY < r.bottom;
      });
      if (over) {
        const r = over.getBoundingClientRect();
        ul.insertBefore(li, ev.clientY < r.top + r.height / 2 ? over : over.nextSibling);
      }
    };
    const onUp = () => {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
      li.classList.remove('dragging');
      done(from, [...ul.children].indexOf(li));
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
  });
}

function stringsList(arr: string[], itemLabel: string, ctx: FormCtx) {
  const wrap = h('div', { class: 'strings' });
  const { ul, draw } = sortable(arr, (v, i) => {
    const input = h('input', { type: 'text', value: v, 'aria-label': `${itemLabel} ${i + 1}` });
    input.addEventListener('input', () => { arr[i] = input.value; ctx.onChange(); });
    return { el: h('div', { class: 'item-body' }, input), title: v || `${itemLabel} ${i + 1}` };
  }, ctx, { itemLabel });
  const add = h('button', { type: 'button', class: 'btn line small', onclick: () => {
    arr.push('');
    ctx.onChange();
    draw();
    (ul.lastElementChild?.querySelector('input') as HTMLInputElement | null)?.focus();
  } }, `+ Add ${itemLabel.toLowerCase()}`);
  wrap.append(ul, add);
  return wrap;
}

function objectList(arr: Record<string, any>[], f: Extract<Field, { type: 'list' }>, ctx: FormCtx) {
  const wrap = h('div');
  const { ul, draw } = sortable(arr, (item, i) => {
    const body = h('div', { class: 'item-body' });
    for (const sub of f.fields) body.append(fieldEl(sub, item, ctx));
    const title = f.summary && item[f.summary] ? String(item[f.summary]).replace(/<[^>]+>/g, '').slice(0, 80) : undefined;
    return { el: body, title };
  }, ctx, { itemLabel: f.itemLabel });
  const add = h('button', { type: 'button', class: 'btn line small', onclick: () => {
    arr.push(Object.fromEntries(f.fields.map((s) => [s.key, s.type === 'strings' || s.type === 'list' || s.type === 'images' ? [] : s.type === 'image' || s.type === 'pdf' ? null : s.type === 'checkbox' ? false : ''])));
    ctx.onChange();
    draw();
    (ul.lastElementChild?.querySelector('input, textarea, [contenteditable]') as HTMLElement | null)?.focus();
  } }, `+ Add ${f.itemLabel.toLowerCase()}`);
  wrap.append(ul, add);
  return wrap;
}

// ---- pictures -----------------------------------------------------------------------------------------

export const ALT_EXPLAINED =
  'Describe what the picture shows, in one sentence, as if telling someone on the phone. Blind visitors hear this text read aloud, search engines read it, and the website shows it as the caption.';

/** Makes a photo smaller in the browser before uploading (faster on a phone connection, and under
 *  the upload limit). Keeps the orientation. Falls back to the original if the browser can't read it. */
export async function shrink(file: File, max = 2400): Promise<Blob> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 3.5 * 1024 * 1024 && file.type === 'image/jpeg') return file;
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    const keepPng = file.type === 'image/png';
    return await new Promise((res) => c.toBlob((b) => res(b ?? file), keepPng ? 'image/png' : 'image/jpeg', 0.88));
  } catch {
    return file;
  }
}

export async function uploadImage(file: File, folder: string): Promise<ImageValue> {
  const blob = await shrink(file);
  if (blob.size > 4.3 * 1024 * 1024) throw new Error('That picture is too large to upload, even after making it smaller. Please choose another.');
  const fd = new FormData();
  fd.append('file', blob, file.name.replace(/\.(heic|heif)$/i, '.jpg'));
  fd.append('folder', folder);
  fd.append('name', file.name);
  const r = await api<{ src: string }>('upload', { form: fd });
  return { src: r.src, alt: '' };
}

const picker = (multiple: boolean, onFiles: (files: File[]) => void) => {
  const input = h('input', { type: 'file', accept: 'image/*', multiple, class: 'vh', tabindex: '-1', 'aria-hidden': 'true' });
  input.addEventListener('change', () => { if (input.files?.length) onFiles([...input.files]); input.value = ''; });
  return input;
};

/** One picture: preview, choose/replace, the description (alt text) box, remove. */
export function imageCard(value: ImageValue | null, onChange: (v: ImageValue | null) => void, ctx: FormCtx, opts: { single?: boolean; caption?: boolean } = {}) {
  let v = value;
  const box = h('div', { class: 'pic' });
  const draw = () => {
    const fid = id();
    const img = h('div', { class: 'pic-img' }, v?.src ? h('img', { src: thumb(v.src), alt: '' }) : 'No picture yet');
    const input = picker(false, async (files) => {
      box.classList.add('uploading');
      try {
        const up = await uploadImage(files[0], ctx.folder);
        v = { ...up, alt: v?.alt ?? '', ...(v?.size ? { size: v.size } : {}), ...(v?.caption ? { caption: v.caption } : {}) };
        onChange(v);
        draw();
        toast('Picture added. Now describe it in the box next to it.');
        (box.querySelector('textarea') as HTMLTextAreaElement | null)?.focus();
      } catch (e) {
        fail(e);
      } finally {
        box.classList.remove('uploading');
      }
    });
    const choose = h('button', { type: 'button', class: 'btn line small', onclick: () => input.click() }, v?.src ? 'Replace picture' : 'Choose a picture');
    const right = h('div');
    if (v?.src) {
      const ta = h('textarea', { id: fid, rows: 2, 'aria-describedby': `${fid}-x` }, v.alt ?? '');
      ta.addEventListener('input', () => { v = { ...v!, alt: ta.value }; onChange(v); });
      right.append(
        h('label', { for: fid, style: 'font-weight:700;display:block;margin-bottom:4px' }, 'Describe this picture', h('span', { class: 'req', 'aria-hidden': 'true' }, ' *')),
        ta,
        h('p', { class: 'alt-help', id: `${fid}-x` }, ALT_EXPLAINED),
      );
      if (!v.alt) ta.style.borderColor = 'var(--orange)';
      if (opts.caption) {
        const cid = id();
        const ci = h('input', { id: cid, type: 'text', value: v.caption ?? '', 'aria-describedby': `${cid}-x`, placeholder: 'Marisa Slick, *The Rock*, 2021, acrylic on canvas, 12 x 12 inches' });
        ci.addEventListener('input', () => { v = { ...v!, caption: ci.value }; onChange(v); });
        right.append(
          h('label', { for: cid, style: 'font-weight:700;display:block;margin:12px 0 4px' }, 'Caption'),
          ci,
          h('p', { class: 'alt-help', id: `${cid}-x` }, 'Shown under the picture: artist, title, year, medium, size. Put *stars* around the title to set it in italics. Leave empty to show the description instead.'),
        );
      }
    }
    const actions = h('div', { class: 'pic-actions' }, choose, input,
      opts.single && v?.src ? h('button', { type: 'button', class: 'link danger', onclick: () => {
        const old = v;
        v = null;
        onChange(null);
        draw();
        toast('Picture removed.', { undo: () => { v = old; onChange(old); draw(); } });
      } }, 'Remove picture') : null);
    right.append(actions);
    box.replaceChildren(img, right);
  };
  draw();
  return box;
}

function imagesList(arr: ImageValue[], ctx: FormCtx, caption = false) {
  const wrap = h('div');
  const { draw, ul } = sortable(arr, (item, i) => ({
    el: h('div', { class: 'item-body' }, imageCard(item, (v) => { if (v) arr[i] = v; ctx.onChange(); }, ctx, { caption })),
    title: item.alt || `Picture ${i + 1}`,
  }), ctx, { itemLabel: 'Picture' });
  const input = picker(true, async (files) => {
    add.disabled = true;
    let n = 0;
    for (const f of files) {
      add.textContent = `Uploading ${++n} of ${files.length}…`;
      try {
        arr.push(await uploadImage(f, ctx.folder));
        ctx.onChange();
        draw();
      } catch (e) {
        fail(e);
      }
    }
    add.disabled = false;
    add.textContent = '+ Add pictures';
    if (n) toast(`${n === 1 ? 'Picture' : `${n} pictures`} added. Please describe each one.`);
    (ul.lastElementChild?.querySelector('textarea') as HTMLElement | null)?.focus();
  });
  const add = h('button', { type: 'button', class: 'btn line small', onclick: () => input.click() }, '+ Add pictures');
  wrap.append(ul, h('div', { class: 'btn-row' }, add, input, h('span', { class: 'muted small' }, 'You can choose several at once.')));
  return wrap;
}

function pdfField(value: string | null, onChange: (v: string | null) => void) {
  let v = value;
  const box = h('div');
  const draw = () => {
    const input = h('input', { type: 'file', accept: 'application/pdf,.pdf', class: 'vh', tabindex: '-1', 'aria-hidden': 'true' });
    input.addEventListener('change', async () => {
      const f = input.files?.[0];
      if (!f) return;
      if (f.size > 4 * 1024 * 1024) return fail(new Error('That PDF is over 4 MB. Save a smaller copy (for example with "Reduce file size") and try again.'));
      btn.disabled = true;
      btn.textContent = 'Uploading…';
      try {
        const fd = new FormData();
        fd.append('file', f);
        fd.append('type', 'pdf');
        fd.append('name', f.name);
        const r = await api<{ src: string }>('upload', { form: fd });
        v = r.src;
        onChange(v);
        toast('PDF added.');
      } catch (e) {
        fail(e);
      }
      draw();
    });
    const btn = h('button', { type: 'button', class: 'btn line small', onclick: () => input.click() }, v ? 'Replace PDF' : 'Choose a PDF');
    box.replaceChildren(
      h('div', { class: 'btn-row' },
        v ? h('span', null, '📄 ', v.split('/').pop()) : h('span', { class: 'muted' }, 'No PDF yet'),
        btn, input,
        v ? h('button', { type: 'button', class: 'link danger', onclick: () => { const old = v; v = null; onChange(null); draw(); toast('PDF removed.', { undo: () => { v = old; onChange(old); draw(); } }); } }, 'Remove') : null),
    );
  };
  draw();
  return box;
}

// ---- opening hours ------------------------------------------------------------------------------------

function hoursField(hours: Hours, ctx: FormCtx) {
  const wrap = h('div', { class: 'hours' });
  const preview = h('p', { class: 'hours-preview', 'aria-live': 'polite' });
  const update = () => { preview.textContent = `On the website: ${hoursWithAppointment(hours)}`; ctx.onChange(); };
  for (const d of DAYS) {
    const name = d[0].toUpperCase() + d.slice(1);
    const span = hours.days[d];
    const cid = id();
    const open = h('input', { type: 'checkbox', id: cid, checked: !!span });
    const from = h('input', { type: 'time', value: span?.opens ?? '13:00', 'aria-label': `${name} opens at`, step: 900 });
    const to = h('input', { type: 'time', value: span?.closes ?? '17:00', 'aria-label': `${name} closes at`, step: 900 });
    const times = h('div', { class: 'times' }, from, h('span', null, 'to'), to);
    times.hidden = !span;
    const sync = () => {
      hours.days[d] = open.checked ? { opens: from.value || '13:00', closes: to.value || '17:00' } : null;
      times.hidden = !open.checked;
      update();
    };
    open.addEventListener('change', sync);
    from.addEventListener('input', sync);
    to.addEventListener('input', sync);
    wrap.append(h('div', { class: 'hours-row' }, h('b', null, name), h('label', { class: 'check', for: cid }, open, 'Open'), times));
  }
  const appt = h('input', { type: 'checkbox', checked: !!hours.byAppointment, id: id() });
  appt.addEventListener('change', () => { hours.byAppointment = appt.checked; update(); });
  wrap.append(h('label', { class: 'check', for: appt.id, style: 'margin-top:10px' }, appt, 'Also open by appointment'), preview);
  preview.textContent = `On the website: ${hoursWithAppointment(hours)}`;
  return wrap;
}

export { confirmBox };
