// Newsletters: list, editor (blocks, recipients, test, send or schedule), and results of sent ones.
import type { Field } from '../../../lib/fields';
import { AutoSaver } from '../autosave';
import { fieldEl, imageCard, sortable, type FormCtx } from '../fields';
import { go } from '../nav';
import { api, clear, confirmBox, fail, h, id, modal, plural, thumb, toast, when } from '../ui';

type Block = Record<string, any> & { type: string };
interface Newsletter {
  id: number; subject: string; preview: string; blocks: Block[]; audience: { all: boolean; groups: number[] };
  status: 'draft' | 'scheduled' | 'sending' | 'sent' | 'failed'; scheduled_at: string | null; sent_at: string | null;
  recipients: number | null; error: string | null; updated_at: string; created_by: string;
}
const STATUS_TEXT: Record<Newsletter['status'], [string, string]> = {
  draft: ['Draft', 'draft'], scheduled: ['Scheduled', 'new'], sending: ['Sending…', 'new'], sent: ['Sent', 'live'], failed: ['Not sent', 'gone'],
};

export async function newsletterList(main: HTMLElement) {
  const d = await api<{ newsletters: Newsletter[]; templates: { id: string; name: string; description: string }[] }>('newsletters');
  const create = () => {
    const m = modal({
      title: 'New newsletter',
      body: h('div', null, h('p', null, 'Start from a template (you can change everything), or from an empty page.'),
        h('div', { class: 'grid', style: 'gap:10px' },
          ...d.templates.map((t) => h('button', { type: 'button', class: 'tmpl', onclick: () => start(t.id) }, h('b', null, t.name), t.description)),
          h('button', { type: 'button', class: 'tmpl', onclick: () => start() }, h('b', null, 'Empty'), 'Start from nothing.'))),
      actions: [{ label: 'Cancel' }],
    });
    const start = async (template?: string) => {
      m.close();
      try {
        const r = await api<{ id: number }>('newsletters', { body: { template } });
        go(`/admin/newsletter/${r.id}`);
      } catch (e) { fail(e); }
    };
  };
  const groups: [string, Newsletter[]][] = [
    ['Drafts', d.newsletters.filter((n) => n.status === 'draft' || n.status === 'failed')],
    ['Waiting to be sent', d.newsletters.filter((n) => n.status === 'scheduled' || n.status === 'sending')],
    ['Sent', d.newsletters.filter((n) => n.status === 'sent')],
  ];
  clear(main).append(
    h('div', { class: 'page-h' },
      h('div', null, h('h1', null, 'Newsletter'), h('p', null, 'Write a newsletter, send yourself a test, then send it or schedule it.')),
      h('button', { type: 'button', class: 'btn primary', onclick: create }, '+ New newsletter')),
    ...groups.filter(([, list]) => list.length).flatMap(([title, list]) => [
      h('h2', { class: 'sec' }, title),
      h('ul', { class: 'list compact' }, ...list.map((n) => h('li', null, h('a', { class: 'row', href: `/admin/newsletter/${n.id}`, 'data-link': '' },
        h('span', null, h('span', { class: 'row-title' }, n.subject || '(no subject yet)'),
          h('span', { class: 'row-sub', style: 'display:block' },
            n.status === 'sent' ? `Sent ${when(n.sent_at)} to ${plural(n.recipients ?? 0, 'person', 'people')}` :
            n.status === 'scheduled' ? `Will be sent ${when(n.scheduled_at)} (Eastern time) to ${plural(n.recipients ?? 0, 'person', 'people')}` :
            `Last changed ${when(n.updated_at)}`)),
        h('span', { class: 'row-meta' }, h('span', { class: `pill ${STATUS_TEXT[n.status][1]}` }, STATUS_TEXT[n.status][0])))))),
    ]),
    d.newsletters.length ? null : h('p', { class: 'note' }, 'No newsletters yet. Press "+ New newsletter" to write the first one.'),
  );
}

// ---- editor -------------------------------------------------------------------------------------------

const BLOCK_FIELDS: Record<string, Field[]> = {
  heading: [{ key: 'text', label: 'Heading', type: 'text' }],
  text: [{ key: 'html', label: 'Text', type: 'richtext' }],
  button: [{ key: 'text', label: 'Button words', type: 'text', placeholder: 'See the show' }, { key: 'url', label: 'Where it goes (web address)', type: 'url', help: 'A page on the website ("/exhibitions") or a full address ("https://…").' }],
  event: [
    { key: 'title', label: 'Title', type: 'text' }, { key: 'dates', label: 'Dates', type: 'text' },
    { key: 'text', label: 'Short text', type: 'textarea' }, { key: 'url', label: 'Link', type: 'url' },
  ],
};
const BLOCK_NAMES: Record<string, string> = { heading: 'Heading', text: 'Text', image: 'Picture', button: 'Button', event: 'From the website', divider: 'Divider line' };

export async function newsletterEditor(main: HTMLElement, nid: number): Promise<(() => void) | void> {
  const d = await api<{ newsletter: Newsletter; groups: { id: number; name: string; count: number }[]; count: number; resend: boolean }>(`newsletters/${nid}`);
  const n = d.newsletter;
  if (n.status !== 'draft' && n.status !== 'failed') return sentView(main, n);

  const data = { subject: n.subject, preview: n.preview, blocks: n.blocks, audience: n.audience };
  let count = d.count;
  const frame = h('iframe', { title: 'Preview of the newsletter', src: `/api/admin/newsletters/${nid}/html` });
  const countEl = h('p', { class: 'stat', style: 'margin-top:10px' });
  const drawCount = () => countEl.replaceChildren(h('b', null, count.toLocaleString('en-US')), h('span', null, count === 1 ? 'person will receive it' : 'people will receive it'));
  drawCount();
  const saver = new AutoSaver(`newsletter/${nid}`, () => data, async (v) => {
    const r = await api<{ updatedAt: string; count: number }>(`newsletters/${nid}`, { method: 'PUT', body: v });
    count = r.count;
    drawCount();
    frame.src = `/api/admin/newsletters/${nid}/html?t=${Date.now()}`;
    return r.updatedAt;
  }, n.updated_at, 2500);
  const ctx: FormCtx = { onChange: () => saver.changed(), onBlur: () => saver.saveNow(), folder: 'newsletter' };

  // subject + preview line
  const top = h('section', { class: 'card' }, h('h2', null, 'Subject'),
    fieldEl({ key: 'subject', label: 'Subject line', type: 'text', required: true, help: 'What people see in their inbox. Keep it short and specific.' }, data, ctx),
    fieldEl({ key: 'preview', label: 'Preview line', type: 'text', help: 'The grey line many inboxes show after the subject.' }, data, ctx));

  // blocks
  const blocksHost = h('div');
  const drawBlocks = () => {
    const { ul } = sortable(data.blocks, (b) => ({ el: blockEditor(b, ctx), title: blockTitle(b) }), ctx, { itemLabel: 'Block', onRemoved: () => undefined });
    blocksHost.replaceChildren(ul);
  };
  const addBlock = (b: Block) => { data.blocks.push(b); saver.changed(); drawBlocks(); (blocksHost.querySelector('.sort > li:last-child input, .sort > li:last-child [contenteditable]') as HTMLElement | null)?.focus(); };
  const content = h('section', { class: 'card' }, h('h2', null, 'Content'),
    h('p', { class: 'help' }, 'The gallery logo at the top, and the address and unsubscribe link at the bottom, are added automatically.'),
    blocksHost,
    h('p', { style: 'margin:12px 0 4px;font-weight:700' }, 'Add:'),
    h('div', { class: 'block-add' },
      ...(['heading', 'text', 'image', 'button', 'divider'] as const).map((t) =>
        h('button', { type: 'button', class: 'btn line small', onclick: () => addBlock(t === 'image' ? { type: t, src: '', alt: '', link: '' } : t === 'divider' ? { type: t } : t === 'text' ? { type: t, html: '' } : { type: t, text: '', url: '' }) }, `+ ${BLOCK_NAMES[t]}`)),
      h('button', { type: 'button', class: 'btn small', onclick: () => pickFromWebsite(addBlock) }, '+ Insert from website')));
  drawBlocks();

  // recipients
  const audienceBox = h('section', { class: 'card' }, h('h2', null, 'Who gets it'));
  const everyone = h('input', { type: 'radio', name: 'aud', id: 'aud-all', checked: data.audience.all });
  const some = h('input', { type: 'radio', name: 'aud', id: 'aud-some', checked: !data.audience.all });
  const groupChecks = d.groups.map((g) => {
    const c = h('input', { type: 'checkbox', id: id(), value: String(g.id), checked: data.audience.groups.includes(g.id) });
    c.addEventListener('change', () => { data.audience.groups = groupChecks.filter((x) => x.input.checked).map((x) => Number(x.input.value)); if (c.checked) { some.checked = true; data.audience.all = false; } saver.changed(); saver.saveNow(); });
    return { input: c, el: h('label', { class: 'check', for: c.id }, c, `${g.name} (${g.count})`) };
  });
  const groupsBox = h('div', { style: 'padding-left:38px' }, ...(groupChecks.length ? groupChecks.map((g) => g.el) : [h('p', { class: 'muted' }, 'There are no groups yet. Make them on the Mailing list screen.')]));
  const syncAud = () => { data.audience.all = everyone.checked; groupsBox.hidden = everyone.checked; saver.changed(); saver.saveNow(); };
  everyone.addEventListener('change', syncAud);
  some.addEventListener('change', syncAud);
  groupsBox.hidden = data.audience.all;
  audienceBox.append(
    h('label', { class: 'check', for: 'aud-all' }, everyone, 'Everyone on the mailing list'),
    h('label', { class: 'check', for: 'aud-some' }, some, 'Only some groups:'), groupsBox, countEl,
    h('p', { class: 'muted small' }, 'People who unsubscribed, or whose address bounced, are never included.'));

  // save bar
  const testBtn = h('button', { type: 'button', class: 'btn line', onclick: async () => {
    if (!(await saver.saveNow())) return fail(new Error('Not saved yet; check the connection.'));
    try {
      await api(`newsletters/${nid}/test`, { body: {} });
      toast('Test sent to your email address. Check how it looks.');
    } catch (e) { fail(e); }
  } }, 'Send test to myself');
  const sendBtn = h('button', { type: 'button', class: 'btn primary', onclick: () => sendFlow(nid, saver, () => count, d.resend) }, 'Send…');
  const bar = h('div', { class: 'savebar' }, saver.statusEl, h('div', { class: 'btn-row' }, testBtn, sendBtn));

  const actions = h('section', { class: 'card' }, h('h2', null, 'More'), h('div', { class: 'btn-row' },
    h('button', { type: 'button', class: 'btn line', onclick: () => versions(nid, saver) }, 'Earlier versions'),
    h('button', { type: 'button', class: 'btn line', onclick: async () => { await saver.saveNow(); const r = await api<{ id: number }>('newsletters', { body: { copyOf: nid } }); go(`/admin/newsletter/${r.id}`); } }, 'Duplicate'),
    h('button', { type: 'button', class: 'btn danger', onclick: async () => {
      if (!(await confirmBox('Delete this draft?', 'You can undo this right after.', 'Delete', 'danger'))) return;
      await saver.saveNow();
      await api(`newsletters/${nid}/delete`, { body: {} });
      go('/admin/newsletter');
      toast('Draft deleted.', { undo: async () => { await api(`newsletters/${nid}/delete`, { body: { undo: true } }); go(`/admin/newsletter/${nid}`); } });
    } }, 'Delete draft')));

  clear(main).append(
    h('p', { class: 'crumb' }, h('a', { href: '/admin/newsletter', 'data-link': '' }, '← Newsletters')),
    h('div', { class: 'page-h' }, h('div', null, h('h1', null, 'Write the newsletter'), h('p', null, 'Saved as you type. The preview shows exactly what people will see.'))),
    n.status === 'failed' && n.error ? h('div', { class: 'note bad' }, h('b', null, 'The last attempt to send did not work: '), n.error, ' You can try again.') : null,
    d.resend ? null : h('div', { class: 'note warn' }, 'Sending is not set up yet (the email service key is missing). You can write and save; ask your developer to finish the setup.'),
    h('div', { class: 'nl-layout' },
      h('div', null, top, content, audienceBox, actions),
      h('div', { class: 'nl-preview' }, h('h2', { class: 'sec', style: 'margin-top:0' }, 'Preview'), frame)),
    bar,
  );

  const leftover = AutoSaver.leftover(`newsletter/${nid}`, n.updated_at);
  if (leftover && (await confirmBox('Unsaved changes found', `This device has changes from ${when(leftover.at)} that never reached the server. Put them back?`, 'Put them back'))) {
    Object.assign(data, leftover.data);
    saver.changed();
    await saver.saveNow();
    go(location.pathname, true);
  } else if (leftover) AutoSaver.forget(`newsletter/${nid}`);
  return () => saver.destroy();
}

const blockTitle = (b: Block) => {
  const t = BLOCK_NAMES[b.type] ?? b.type;
  const s = (b.text || b.title || (b.html ?? '').replace(/<[^>]+>/g, ' ') || b.alt || '').trim().slice(0, 60);
  return s ? `${t}: ${s}` : t;
};

function blockEditor(b: Block, ctx: FormCtx) {
  const box = h('div', { class: 'item-body' });
  if (b.type === 'divider') box.append(h('p', { class: 'muted', style: 'margin:0' }, 'A short orange line to separate parts of the newsletter.'));
  else if (b.type === 'image') {
    box.append(imageCard(b.src ? { src: b.src, alt: b.alt } : null, (v) => { b.src = v?.src ?? ''; b.alt = v?.alt ?? ''; ctx.onChange(); }, ctx, { single: true }),
      fieldEl({ key: 'link', label: 'Link when clicked (optional)', type: 'url' }, b, ctx));
  } else if (b.type === 'event') {
    box.append(imageCard(b.src ? { src: b.src, alt: b.alt } : null, (v) => { b.src = v?.src ?? ''; b.alt = v?.alt ?? ''; ctx.onChange(); }, ctx, { single: true }));
    for (const f of BLOCK_FIELDS.event) box.append(fieldEl(f, b, ctx));
  } else for (const f of BLOCK_FIELDS[b.type] ?? []) box.append(fieldEl(f, b, ctx));
  return box;
}

async function pickFromWebsite(add: (b: Block) => void) {
  const items = await api<{ kind: string; key: string; title: string; dates: string; status: string; text: string; src: string; alt: string; url: string }[]>('website-picker');
  const m = modal({
    title: 'Insert from website',
    body: h('div', null, h('p', null, 'Choose an exhibition or event. It goes in with its picture, dates and a link; you can change the words after.'),
      h('div', { class: 'picker' }, ...items.map((i) => h('button', { type: 'button', onclick: () => {
        add({ type: 'event', title: i.title, dates: i.dates, text: i.text.split(/(?<=\.)\s/).slice(0, 2).join(' '), src: i.src, alt: i.alt, url: i.url });
        m.close();
      } }, h('span', { class: 'row-thumb', style: i.src ? `background-image:url("${thumb(i.src, 160)}")` : '' }),
        h('span', null, h('b', null, i.title), h('br'), h('span', { class: 'muted small' }, `${i.kind === 'event' ? 'Event' : 'Exhibition'} · ${i.dates}${i.status === 'past' ? ' · past' : ''}`)))))),
    actions: [{ label: 'Cancel' }],
  });
}

async function versions(nid: number, saver: AutoSaver) {
  await saver.saveNow();
  const list = await api<{ id: number; label: string; created_at: string; created_by: string }[]>(`newsletters/${nid}/versions`);
  const m = modal({
    title: 'Earlier versions', wide: true,
    body: list.length ? h('table', { class: 'data' }, h('tbody', null, ...list.map((v) => h('tr', null, h('td', null, when(v.created_at)), h('td', null, v.label), h('td', null, v.created_by),
      h('td', null, h('button', { type: 'button', class: 'btn line small', onclick: async () => {
        await api(`newsletters/${nid}/restore`, { body: { versionId: v.id } });
        m.close();
        AutoSaver.forget(`newsletter/${nid}`);
        toast('Version restored. What you had is kept as a version too.');
        go(location.pathname, true);
      } }, 'Restore this version')))))) : h('p', null, 'No earlier versions yet.'),
    actions: [{ label: 'Close' }],
  });
}

// ---- sending ------------------------------------------------------------------------------------------

async function sendFlow(nid: number, saver: AutoSaver, count: () => number, resendOk: boolean) {
  if (!(await saver.saveNow())) return fail(new Error('Not saved yet; check the connection.'));
  if (!resendOk) return fail(new Error('Sending is not set up yet. Ask your developer.'));
  const now = h('input', { type: 'radio', name: 'when', id: 'w-now', checked: true });
  const later = h('input', { type: 'radio', name: 'when', id: 'w-later' });
  const at = h('input', { type: 'datetime-local', id: 'w-at', step: 900 });
  const tomorrow = new Date(Date.now() + 86400_000);
  at.value = `${tomorrow.toLocaleDateString('en-CA', { timeZone: 'America/New_York' })}T10:00`;
  const atBox = h('div', { class: 'field', style: 'padding-left:38px', hidden: true }, h('label', { for: 'w-at' }, 'Date and time (New York time)'), at);
  const toggle = () => { atBox.hidden = !later.checked; };
  now.addEventListener('change', toggle);
  later.addEventListener('change', toggle);
  modal({
    title: 'When should it go out?',
    body: h('div', null,
      h('label', { class: 'check', for: 'w-now' }, now, 'Send now'),
      h('label', { class: 'check', for: 'w-later' }, later, 'Schedule for later'), atBox),
    actions: [
      { label: 'Cancel' },
      { label: 'Next', kind: 'primary', onClick: async () => {
        const schedule = later.checked ? at.value : null;
        const n = count();
        const sure = await confirmBox(schedule ? 'Schedule the newsletter?' : 'Send the newsletter?',
          h('p', { style: 'font-size:22px' }, schedule
            ? `This will go to ${plural(n, 'person', 'people')} on ${new Date(`${schedule}:00`).toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })} (New York time). Schedule it?`
            : `This will go to ${plural(n, 'person', 'people')}. Send?`),
          schedule ? 'Yes, schedule it' : 'Yes, send it');
        if (!sure) return;
        await runSend(nid, schedule);
      } },
    ],
  });
}

async function runSend(nid: number, schedule: string | null) {
  const bar = h('i');
  const text = h('p', null, 'Getting the mailing list ready…');
  let open = true;
  const m = modal({ title: schedule ? 'Scheduling…' : 'Sending…', body: h('div', null, text, h('div', { class: 'progress' }, bar)), actions: [{ label: 'Close' }], onClose: () => { open = false; go(`/admin/newsletter/${nid}`, true); } });
  const steps: Record<string, [string, number]> = {
    sync: ['Copying the mailing list to the email service…', 25], segment: ['Preparing the list of recipients…', 60], broadcast: ['Handing the newsletter over for sending…', 85],
  };
  try {
    let r = await api<{ status: string; step: string; error?: string }>(`newsletters/${nid}/send`, { body: { schedule } });
    for (let i = 0; i < 120 && r.status === 'sending' && open; i++) {
      const [t, p] = steps[r.step] ?? ['Working…', 50];
      text.textContent = t;
      bar.style.width = `${p}%`;
      await new Promise((res) => setTimeout(res, 3000));
      r = await api(`newsletters/${nid}/advance`, { body: {} });
    }
    bar.style.width = '100%';
    if (r.status === 'sent') { (m.dlg.querySelector('h2') as HTMLElement).textContent = 'Sent'; text.textContent = 'The newsletter is on its way. It can take a few minutes to reach everyone. The numbers (opened, clicked…) appear on this newsletter over the next days.'; }
    else if (r.status === 'scheduled') { (m.dlg.querySelector('h2') as HTMLElement).textContent = 'Scheduled'; text.textContent = 'It will go out at the time you chose. You can cancel it until then.'; }
    else if (r.status === 'failed') { (m.dlg.querySelector('h2') as HTMLElement).textContent = 'Not sent'; text.textContent = r.error ?? 'Something went wrong. Nothing was sent.'; }
    else text.textContent = 'Still working. You can close this; the sending continues and finishes by itself.';
  } catch (e) {
    text.textContent = (e as Error).message;
  }
}

async function sentView(main: HTMLElement, n: Newsletter) {
  const stats = h('div', { class: 'grid grid-3' }, h('p', { class: 'muted' }, 'Loading the numbers…'));
  clear(main).append(
    h('p', { class: 'crumb' }, h('a', { href: '/admin/newsletter', 'data-link': '' }, '← Newsletters')),
    h('div', { class: 'page-h' },
      h('div', null, h('h1', null, n.subject),
        h('p', null, n.status === 'scheduled' ? `Scheduled for ${when(n.scheduled_at)} (New York time), to ${plural(n.recipients ?? 0, 'person', 'people')}.`
          : n.status === 'sending' ? 'Being sent now.' : `Sent ${when(n.sent_at)} to ${plural(n.recipients ?? 0, 'person', 'people')}.`)),
      h('div', { class: 'btn-row' },
        n.status === 'scheduled' ? h('button', { type: 'button', class: 'btn danger', onclick: async () => {
          if (!(await confirmBox('Cancel the scheduled send?', 'It goes back to being a draft. Nothing is sent.', 'Cancel the send', 'danger'))) return;
          try { await api(`newsletters/${n.id}/cancel`, { body: {} }); toast('Cancelled. It is a draft again.'); go(`/admin/newsletter/${n.id}`, true); } catch (e) { fail(e); }
        } }, 'Cancel the send') : null,
        h('button', { type: 'button', class: 'btn primary', onclick: async () => { const r = await api<{ id: number }>('newsletters', { body: { copyOf: n.id } }); go(`/admin/newsletter/${r.id}`); } }, 'Duplicate'))),
    n.status === 'sent' ? stats : null,
    h('h2', { class: 'sec' }, 'What was sent'),
    h('iframe', { title: 'The newsletter', src: `/api/admin/newsletters/${n.id}/html`, style: 'width:100%;height:80vh;border:1px solid var(--line);background:var(--paper)' }),
  );
  if (n.status === 'sending') setTimeout(async () => { await api(`newsletters/${n.id}/advance`, { body: {} }).catch(() => null); if (location.pathname === `/admin/newsletter/${n.id}`) go(location.pathname, true); }, 4000);
  if (n.status !== 'sent') return;
  try {
    const s = await api<Record<string, number> | null>(`newsletters/${n.id}/stats`);
    const total = n.recipients ?? 0;
    const pct = (x: number) => (total ? ` (${Math.round((x / total) * 100)}%)` : '');
    const card = (label: string, v: number, help: string) => h('section', { class: 'card', style: 'margin:0' }, h('p', { class: 'stat' }, h('b', null, v.toLocaleString('en-US')), h('span', null, label + pct(v))), h('p', { class: 'muted small', style: 'margin:6px 0 0' }, help));
    stats.replaceChildren(
      card('delivered', s?.delivered ?? 0, 'Reached the inbox.'),
      card('opened', s?.opened ?? 0, 'Some email programs hide opens, so the real number is higher.'),
      card('clicked', s?.clicked ?? 0, 'Clicked at least one link.'),
      card('bounced', s?.bounced ?? 0, 'Address did not work; taken off the list.'),
      card('unsubscribed', s?.unsubscribed ?? 0, 'Taken off the list automatically.'),
    );
  } catch {
    stats.replaceChildren(h('p', { class: 'muted' }, 'The numbers are not available right now.'));
  }
}
