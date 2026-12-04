// Settings (Owner only): gallery details, who gets notified, who can use the panel, the accounts the
// website depends on, backups, and the activity log.
import { api, clear, confirmBox, fail, h, id, modal, toast, when } from '../ui';
import { go } from '../nav';

interface S {
  notify: string[];
  users: { id: number; email: string; name: string; role: 'owner' | 'editor'; last_login: string | null }[];
  services: { database: boolean | 'local'; email: boolean; publishing: boolean | 'local'; repo: string; preview: string | null; backups: string | null; webhook: boolean; turnstile: boolean };
  lastBackup: { at: string; detail: string } | null;
}

/** Every service the website depends on: what it does, and where to look. Read-only on purpose. */
const ACCOUNTS: { name: string; does: string; where: string; key?: keyof S['services'] }[] = [
  { name: 'Domain registrar', does: 'Owns the name hollandtunnelgallery.com. Must be renewed every year or the site and email stop.', where: 'See ACCOUNTS.md in the website code for the registrar and login.' },
  { name: 'DNS', does: 'Points the domain at the website (Vercel), the email forwarding (ImprovMX) and the sending service (Resend).', where: 'Managed where the domain is registered, unless ACCOUNTS.md says otherwise.' },
  { name: 'Vercel', does: 'Hosts the website and this panel. Rebuilds the site when you publish, and runs the daily job (date changes, backup).', where: 'vercel.com, project "hollandtunnelgallery".', key: 'publishing' },
  { name: 'GitHub', does: 'Keeps the website’s code, pages and pictures, with every earlier version.', where: 'github.com, repository shown below.', key: 'publishing' },
  { name: 'Neon (database)', does: 'Stores the mailing list, newsletters, inquiries, drafts and this panel’s users. Free plan, added through Vercel.', where: 'Vercel project → Storage.', key: 'database' },
  { name: 'Resend', does: 'Sends the newsletters, form emails, replies and sign-in links from info@hollandtunnelgallery.com. Free for up to 1,000 newsletter contacts and 100 other emails a day.', where: 'resend.com', key: 'email' },
  { name: 'ImprovMX', does: 'Forwards email sent to @hollandtunnelgallery.com to the gallery’s Gmail.', where: 'improvmx.com' },
  { name: 'Gmail', does: 'The gallery inbox where form messages and replies arrive.', where: 'The gallery’s Google account.' },
  { name: 'Cloudflare Turnstile', does: 'Stops spam robots on the website’s forms. Free.', where: 'dash.cloudflare.com → Turnstile.', key: 'turnstile' },
  { name: 'Analytics', does: 'Visitor numbers, if set up.', where: 'See ACCOUNTS.md.' },
];

export async function settingsView(main: HTMLElement, me: { id: number; role: string }) {
  if (me.role !== 'owner') {
    clear(main).append(h('h1', null, 'Settings'), h('p', { class: 'note' }, 'Only the owner can change settings.'));
    return;
  }
  const d = await api<S>('settings');
  const reload = () => go(location.pathname, true);

  // notification addresses
  const nid = id();
  const notify = h('textarea', { id: nid, rows: 3 }, d.notify.join('\n'));
  const notifyCard = h('section', { class: 'card' }, h('h2', null, 'Who hears about new inquiries'),
    h('p', { class: 'help' }, 'Every inquiry already goes to info@hollandtunnelgallery.com. Add up to 5 more addresses that should get a copy, one per line.'),
    h('div', { class: 'field' }, h('label', { for: nid }, 'Extra addresses'), notify),
    h('button', { type: 'button', class: 'btn primary', onclick: async () => {
      try {
        const emails = notify.value.split(/[\s,;]+/).filter(Boolean);
        const r = await api<{ previous: string[] }>('settings/notify', { method: 'PUT', body: { emails } });
        toast('Saved.', { undo: async () => { await api('settings/notify', { method: 'PUT', body: { emails: r.previous } }); reload(); } });
      } catch (e) { fail(e); }
    } }, 'Save addresses'));

  // users
  const usersCard = h('section', { class: 'card' }, h('h2', null, 'People who can use this panel'),
    h('p', { class: 'help' }, 'The Owner can do everything. An Editor can do everything except this Settings page. Nobody else can sign in.'),
    h('div', { class: 'table-wrap' }, h('table', { class: 'data' },
      h('thead', null, h('tr', null, h('th', null, 'Name'), h('th', null, 'Email'), h('th', null, 'Role'), h('th', null, 'Last signed in'), h('th', null, ''))),
      h('tbody', null, ...d.users.map((u) => h('tr', null,
        h('td', null, u.name), h('td', null, u.email), h('td', null, u.role === 'owner' ? 'Owner' : 'Editor'), h('td', null, u.last_login ? when(u.last_login) : 'Never'),
        h('td', null, u.id === me.id ? h('span', { class: 'muted small' }, 'You') : h('button', { type: 'button', class: 'icon-btn danger', onclick: async () => {
          if (!(await confirmBox(`Remove ${u.email}?`, 'They will be signed out at once and can no longer sign in.', 'Remove', 'danger'))) return;
          try {
            await api(`users/${u.id}/delete`, { body: {} });
            toast(`${u.email} removed.`, { undo: async () => { await api('users', { body: { email: u.email, name: u.name, role: u.role } }); reload(); } });
            reload();
          } catch (e) { fail(e); }
        } }, 'Remove'))))))),
    h('p', null, h('button', { type: 'button', class: 'btn line', onclick: () => invite(reload) }, '+ Invite someone')));

  // accounts
  const s = d.services;
  const ok = (k?: keyof S['services']) => {
    if (!k) return h('span', { class: 'pill grey' }, 'Outside the panel');
    const v = s[k];
    return v === 'local' ? h('span', { class: 'pill grey' }, 'Test mode') : v ? h('span', { class: 'pill live' }, 'Connected') : h('span', { class: 'pill gone' }, 'Not set up');
  };
  const accounts = h('section', { class: 'card' }, h('h2', null, 'Accounts the website depends on'),
    h('p', { class: 'help' }, 'For whoever looks after the website next. To change any of these, see ACCOUNTS.md and TECHNICAL_HANDOFF.md in the website code.'),
    h('div', { class: 'table-wrap' }, h('table', { class: 'data' },
      h('thead', null, h('tr', null, h('th', null, 'Service'), h('th', null, 'What it does'), h('th', null, 'Where'), h('th', null, 'Status'))),
      h('tbody', null, ...ACCOUNTS.map((a) => h('tr', null, h('td', null, h('b', null, a.name)), h('td', null, a.does), h('td', null, a.where), h('td', null, ok(a.key))))))),
    h('dl', { class: 'facts', style: 'margin-top:16px' },
      h('dt', null, 'Code repository'), h('dd', null, h('a', { href: `https://github.com/${s.repo}`, target: '_blank', rel: 'noopener' }, s.repo)),
      h('dt', null, 'Preview address'), h('dd', null, s.preview ?? 'Not set up'),
      h('dt', null, 'Unsubscribe and bounce updates'), h('dd', null, s.webhook ? 'Connected' : 'Not set up (RESEND_WEBHOOK_SECRET)')));

  // backups
  const backupCard = h('section', { class: 'card' }, h('h2', null, 'Backups'),
    h('p', { class: 'help' }, 'Everything in this panel is backed up automatically every night. Pages and pictures on the website are also kept, with every earlier version, in the code repository.'),
    h('p', null, d.lastBackup ? `Last backup: ${when(d.lastBackup.at)} (${d.lastBackup.detail})` : 'No backup yet.', s.backups ? '' : ' Backups are not set up yet (BACKUP_REPO).'),
    h('button', { type: 'button', class: 'btn line', onclick: async (e: Event) => {
      const b = e.currentTarget as HTMLButtonElement;
      b.disabled = true;
      try { const r = await api<{ where: string }>('backup', { body: {} }); toast(`Backup made: ${r.where}`); } catch (err) { fail(err); }
      b.disabled = false;
    } }, 'Make a backup now'));

  // audit
  const auditCard = h('section', { class: 'card' }, h('h2', null, 'Activity'), h('p', { class: 'help' }, 'Who changed or sent what, and when. The latest 100.'),
    h('button', { type: 'button', class: 'btn line', onclick: async (e: Event) => {
      const rows = await api<{ at: string; who: string; action: string; detail: string }[]>('audit');
      (e.currentTarget as HTMLElement).replaceWith(h('div', { class: 'table-wrap' }, h('table', { class: 'data' },
        h('thead', null, h('tr', null, h('th', null, 'When'), h('th', null, 'Who'), h('th', null, 'What'), h('th', null, 'Details'))),
        h('tbody', null, ...rows.map((r) => h('tr', null, h('td', null, when(r.at)), h('td', null, r.who), h('td', null, r.action), h('td', null, r.detail)))))));
    } }, 'Show activity'));

  clear(main).append(
    h('div', { class: 'page-h' }, h('div', null, h('h1', null, 'Settings'))),
    h('section', { class: 'card' }, h('h2', null, 'Gallery details'),
      h('p', { class: 'help' }, 'Address, phone, email, opening hours, Instagram and footer text. They are used everywhere on the website and in newsletters.'),
      h('a', { class: 'btn line', href: '/admin/website/page/gallery', 'data-link': '' }, 'Edit gallery details')),
    notifyCard, usersCard, accounts, backupCard, auditCard,
  );
}

function invite(done: () => void) {
  const e = id(), n = id(), r = id();
  const email = h('input', { type: 'email', id: e });
  const name = h('input', { type: 'text', id: n });
  const role = h('select', { id: r }, h('option', { value: 'editor' }, 'Editor: everything except Settings'), h('option', { value: 'owner' }, 'Owner: everything'));
  modal({
    title: 'Invite someone',
    body: h('div', null,
      h('div', { class: 'field' }, h('label', { for: n }, 'Name'), name),
      h('div', { class: 'field' }, h('label', { for: e }, 'Email address'), email),
      h('div', { class: 'field' }, h('label', { for: r }, 'What they can do'), role),
      h('p', { class: 'muted small' }, 'They get an email explaining how to sign in. There is no password.')),
    actions: [{ label: 'Cancel' }, { label: 'Send invitation', kind: 'primary', onClick: async () => { await api('users', { body: { email: email.value, name: name.value, role: role.value } }); toast('Invitation sent.'); done(); } }],
  });
  name.focus();
}
