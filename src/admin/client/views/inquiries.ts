// Inquiries: messages and requests from the website's forms. Newest first; open one to read it, keep
// private notes, reply (from info@hollandtunnelgallery.com), and set its status.
import { go } from '../nav';
import { api, clear, confirmBox, fail, h, id, plural, toast, when } from '../ui';

export const TYPE: Record<string, string> = {
  contact: 'Message', 'rental-inquiry': 'Rental', 'school-visit': 'School visit', 'claim-profile': 'Artist profile', 'shop-order': 'Shop order',
};
const STATUS_CLASS: Record<string, string> = { New: 'new', Replied: 'draft', Booked: 'live', Closed: 'grey' };

interface Row { id: number; type: string; name: string; email: string; phone: string; subject: string; status: string; spam: boolean; created_at: string; message: string }
let f = { type: '', status: '', spam: false, search: '', offset: 0 };

export async function inquiryList(main: HTMLElement) {
  const host = h('div');
  clear(main).append(
    h('div', { class: 'page-h' },
      h('div', null, h('h1', null, 'Inquiries'), h('p', null, 'Everything people send through the website. Each one also arrives by email, as before.')),
      h('a', { class: 'btn line', href: '/api/admin/inquiries/export', download: '' }, 'Download as a spreadsheet')),
    host,
  );
  const load = async () => {
    const p = new URLSearchParams({ type: f.type, status: f.status, spam: f.spam ? '1' : '', search: f.search, offset: String(f.offset) });
    const d = await api<{ total: number; rows: Row[]; types: Record<string, string>; statuses: string[] }>(`inquiries?${p}`);
    const sel = (label: string, key: 'type' | 'status', opts: [string, string][]) => {
      const sid = id();
      const s = h('select', { id: sid, onchange: () => { f = { ...f, [key]: s.value, offset: 0 }; load(); } }, ...opts.map(([v, t]) => h('option', { value: v, selected: f[key] === v }, t)));
      return h('div', { class: 'field' }, h('label', { for: sid }, label), s);
    };
    const search = h('input', { type: 'search', id: 'isr', value: f.search, placeholder: 'Name, email or words' });
    let t = 0;
    search.addEventListener('input', () => { clearTimeout(t); t = window.setTimeout(() => { f = { ...f, search: search.value, offset: 0 }; load().then(() => (document.getElementById('isr') as HTMLInputElement)?.focus()); }, 350); });
    clear(host).append(
      h('div', { class: 'tabs', role: 'tablist' },
        h('button', { type: 'button', role: 'tab', 'aria-selected': String(!f.spam), onclick: () => { f = { ...f, spam: false, offset: 0 }; load(); } }, 'Inbox'),
        h('button', { type: 'button', role: 'tab', 'aria-selected': String(f.spam), onclick: () => { f = { ...f, spam: true, offset: 0 }; load(); } }, 'Spam')),
      h('div', { class: 'toolbar' },
        h('div', { class: 'field' }, h('label', { for: 'isr' }, 'Search'), search),
        sel('Type', 'type', [['', 'All types'], ...Object.entries(d.types)]),
        sel('Status', 'status', [['', 'Any status'], ...d.statuses.map((s) => [s, s] as [string, string])])),
      d.rows.length
        ? h('ul', { class: 'list compact' }, ...d.rows.map((r) => h('li', null, h('a', { class: 'row', href: `/admin/inquiries/${r.id}`, 'data-link': '' },
            h('span', null,
              h('span', { class: 'row-title' }, r.name || r.email, r.status === 'New' ? h('span', { class: 'vh' }, ' (new)') : null),
              h('span', { class: 'row-sub', style: 'display:block' }, `${TYPE[r.type] ?? r.type} · ${when(r.created_at)}`),
              r.message ? h('span', { class: 'row-sub', style: 'display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:60ch' }, r.message) : null),
            h('span', { class: 'row-meta' }, h('span', { class: `pill ${STATUS_CLASS[r.status] ?? 'grey'}` }, r.status))))))
        : h('p', { class: 'note' }, f.spam ? 'No spam. Good.' : 'Nothing here.'),
      d.total > 100
        ? h('div', { class: 'pager' },
            h('button', { type: 'button', class: 'btn line small', disabled: f.offset === 0, onclick: () => { f.offset = Math.max(0, f.offset - 100); load(); } }, '← Newer'),
            h('span', null, `${f.offset + 1}–${Math.min(d.total, f.offset + 100)} of ${d.total}`),
            h('button', { type: 'button', class: 'btn line small', disabled: f.offset + 100 >= d.total, onclick: () => { f.offset += 100; load(); } }, 'Older →'))
        : h('p', { class: 'muted small' }, plural(d.total, 'inquiry', 'inquiries')),
    );
  };
  await load();
}

interface Full extends Row { message: string; fields: [string, string][]; thread: { id: number; kind: 'reply' | 'note'; body: string; created_at: string; created_by: string }[] }

export async function inquiryView(main: HTMLElement, iid: number) {
  const d = await api<{ inquiry: Full; statuses: string[] }>(`inquiries/${iid}`);
  const i = d.inquiry;
  const reload = () => go(location.pathname, true);
  const shown = new Set(['Name', 'Email', 'Message', 'Note', 'Notes', 'Bio / corrections']);
  const details = i.fields.filter(([k, v]) => v && !shown.has(k));

  const status = h('select', { id: 'ist' }, ...d.statuses.map((s) => h('option', { value: s, selected: s === i.status }, s)));
  status.addEventListener('change', async () => {
    try {
      const r = await api<{ previous: string }>(`inquiries/${iid}/status`, { body: { status: status.value } });
      toast(`Marked as ${status.value}.`, { undo: async () => { await api(`inquiries/${iid}/status`, { body: { status: r.previous } }); reload(); } });
    } catch (e) { fail(e); }
  });

  const replyBox = h('textarea', { id: 'irp', rows: 7, placeholder: `Dear ${i.name.split(' ')[0] || ''},` });
  const draftKey = `htg-reply:${iid}`;
  replyBox.value = localStorage.getItem(draftKey) ?? '';
  replyBox.addEventListener('input', () => localStorage.setItem(draftKey, replyBox.value));
  const sendReply = h('button', { type: 'button', class: 'btn primary', onclick: async () => {
    if (!replyBox.value.trim()) return replyBox.focus();
    if (!(await confirmBox('Send this reply?', `It goes to ${i.email} from info@hollandtunnelgallery.com. Their answer will come to the gallery inbox.`, 'Send reply'))) return;
    sendReply.disabled = true;
    try {
      await api(`inquiries/${iid}/reply`, { body: { body: replyBox.value } });
      localStorage.removeItem(draftKey);
      toast('Reply sent.');
      reload();
    } catch (e) { fail(e); sendReply.disabled = false; }
  } }, 'Send reply');

  const note = h('textarea', { id: 'inote', rows: 3 });
  clear(main).append(
    h('p', { class: 'crumb' }, h('a', { href: '/admin/inquiries', 'data-link': '' }, '← Inquiries')),
    h('div', { class: 'page-h' },
      h('div', null, h('h1', null, i.name || i.email), h('p', null, `${TYPE[i.type] ?? i.type} · ${when(i.created_at)}`)),
      h('div', { class: 'field', style: 'margin:0;min-width:200px' }, h('label', { for: 'ist' }, 'Status'), status)),
    i.spam ? h('div', { class: 'note bad' }, 'This is in Spam. ', h('button', { type: 'button', class: 'link', onclick: async () => { await api(`inquiries/${iid}/spam`, { body: { spam: false } }); toast('Moved back to the inbox.'); reload(); } }, 'Not spam')) : null,
    h('div', { class: 'grid grid-2' },
      h('section', { class: 'card' }, h('h2', null, 'Contact'),
        h('dl', { class: 'facts' },
          h('dt', null, 'Email'), h('dd', null, i.email ? h('a', { href: `mailto:${i.email}` }, i.email) : '—'),
          i.phone ? [h('dt', null, 'Phone'), h('dd', null, h('a', { href: `tel:${i.phone}` }, i.phone))] : null,
          h('dt', null, 'Subject'), h('dd', null, i.subject))),
      details.length ? h('section', { class: 'card' }, h('h2', null, 'Details'), h('dl', { class: 'facts' }, ...details.flatMap(([k, v]) => [h('dt', null, k), h('dd', { style: 'white-space:pre-wrap' }, v)]))) : null),
    h('h2', { class: 'sec' }, 'Conversation'),
    h('div', { class: 'thread' },
      h('div', { class: 'msg in' }, h('span', { class: 'who' }, `${i.name || i.email} wrote, ${when(i.created_at)}`), i.message || '(no message)'),
      ...i.thread.map((m) => h('div', { class: `msg ${m.kind}` },
        h('span', { class: 'who' }, m.kind === 'reply' ? `Reply sent by ${m.created_by}, ${when(m.created_at)}` : `Private note by ${m.created_by}, ${when(m.created_at)} (only visible here)`,
          m.kind === 'note' ? h('button', { type: 'button', class: 'link danger', style: 'margin-left:12px;min-height:0;padding:0', onclick: async () => {
            if (!(await confirmBox('Delete this note?', 'The note will be gone.', 'Delete', 'danger'))) return;
            await api(`inquiries/${iid}/note/${m.id}/delete`, { body: {} });
            toast('Note deleted.', { undo: async () => { await api(`inquiries/${iid}/note`, { body: { body: m.body } }); reload(); } });
            reload();
          } }, 'Delete') : null),
        m.body))),
    h('section', { class: 'card' }, h('h2', null, 'Reply'),
      h('div', { class: 'field' }, h('label', { for: 'irp' }, `To ${i.email}`), h('span', { class: 'help' }, 'Sent from info@hollandtunnelgallery.com, with their message quoted underneath. Kept here in the conversation.'), replyBox),
      sendReply),
    h('section', { class: 'card' }, h('h2', null, 'Private note'),
      h('div', { class: 'field' }, h('label', { for: 'inote' }, 'Only people who use this panel see notes'), note),
      h('button', { type: 'button', class: 'btn line', onclick: async () => { try { await api(`inquiries/${iid}/note`, { body: { body: note.value } }); toast('Note added.'); reload(); } catch (e) { fail(e); } } }, 'Add note')),
    h('section', { class: 'card' }, h('h2', null, 'More'), h('div', { class: 'btn-row' },
      !i.spam ? h('button', { type: 'button', class: 'btn line', onclick: async () => {
        await api(`inquiries/${iid}/spam`, { body: { spam: true } });
        go('/admin/inquiries');
        toast('Moved to Spam.', { undo: async () => { await api(`inquiries/${iid}/spam`, { body: { spam: false } }); } });
      } }, 'Mark as spam') : null,
      h('button', { type: 'button', class: 'btn danger', onclick: async () => {
        if (!(await confirmBox('Delete this inquiry?', 'It disappears from the list. You can undo right after.', 'Delete', 'danger'))) return;
        await api(`inquiries/${iid}/delete`, { body: {} });
        go('/admin/inquiries');
        toast('Inquiry deleted.', { undo: async () => { await api(`inquiries/${iid}/delete`, { body: { undo: true } }); go(`/admin/inquiries/${iid}`); } });
      } }, 'Delete'))),
  );
}
