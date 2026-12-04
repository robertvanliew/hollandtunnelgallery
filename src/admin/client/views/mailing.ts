// Mailing list: everyone who gets the newsletter, groups, export, and the Mailchimp import.
import { api, clear, confirmBox, fail, h, id, modal, plural, promptBox, saveText, toast, when } from '../ui';
import { go } from '../nav';

interface Sub { id: number; email: string; first_name: string; last_name: string; status: 'subscribed' | 'unsubscribed' | 'bounced'; source: string; created_at: string; groups: string[] }
interface Group { id: number; name: string; count: number }
const STATUS_LABEL = { subscribed: 'Subscribed', unsubscribed: 'Unsubscribed', bounced: 'Bounced' } as const;
const STATUS_CLASS = { subscribed: 'live', unsubscribed: 'grey', bounced: 'gone' } as const;

let filters = { search: '', status: '', group: '', offset: 0 };

export async function mailingList(main: HTMLElement) {
  const body = h('div');
  const syncLine = h('p', { class: 'muted small', 'aria-live': 'polite' });
  clear(main).append(
    h('div', { class: 'page-h' },
      h('div', null, h('h1', null, 'Mailing list'), h('p', null, 'Everyone who receives the newsletter. People who unsubscribe are taken off automatically.')),
      h('div', { class: 'btn-row' },
        h('a', { class: 'btn line', href: '/api/admin/subscribers/export', download: '' }, 'Download the list'),
        h('a', { class: 'btn line', href: '/admin/mailing-list/import', 'data-link': '' }, 'Import from Mailchimp'),
        h('button', { type: 'button', class: 'btn primary', onclick: () => editPerson(null, groups, load) }, '+ Add a person'))),
    syncLine,
    body,
  );
  let groups: Group[] = [];

  const load = async () => {
    const p = new URLSearchParams({ search: filters.search, status: filters.status, group: filters.group, offset: String(filters.offset) });
    const d = await api<{ total: number; rows: Sub[]; counts: { subscribed: number; unsubscribed: number; bounced: number; suppressed: number }; groups: Group[]; dirty: boolean; resend: boolean }>(`subscribers?${p}`);
    groups = d.groups;
    const search = h('input', { type: 'search', id: 'ms', value: filters.search, placeholder: 'Name or email' });
    let t = 0;
    search.addEventListener('input', () => { clearTimeout(t); t = window.setTimeout(() => { filters = { ...filters, search: search.value, offset: 0 }; load().then(() => (document.getElementById('ms') as HTMLInputElement)?.focus()); }, 350); });
    const status = h('select', { id: 'mst', onchange: (e: Event) => { filters = { ...filters, status: (e.target as HTMLSelectElement).value, offset: 0 }; load(); } },
      h('option', { value: '' }, 'Everyone'), ...Object.entries(STATUS_LABEL).map(([k, v]) => h('option', { value: k, selected: filters.status === k }, v)));
    const group = h('select', { id: 'mg', onchange: (e: Event) => { filters = { ...filters, group: (e.target as HTMLSelectElement).value, offset: 0 }; load(); } },
      h('option', { value: '' }, 'All groups'), ...groups.map((g) => h('option', { value: String(g.id), selected: filters.group === String(g.id) }, g.name)));

    clear(body).append(
      h('div', { class: 'grid grid-3', style: 'margin-bottom:20px' },
        stat(d.counts.subscribed, 'subscribed'),
        stat(d.counts.unsubscribed + d.counts.bounced, 'unsubscribed or bounced'),
        stat(d.counts.suppressed, 'on the do-not-email list', 'Addresses that must never be emailed: people who unsubscribed (also in Mailchimp), and addresses that bounced.')),
      h('div', { class: 'toolbar' },
        h('div', { class: 'field' }, h('label', { for: 'ms' }, 'Search'), search),
        h('div', { class: 'field' }, h('label', { for: 'mst' }, 'Status'), status),
        h('div', { class: 'field' }, h('label', { for: 'mg' }, 'Group'), group)),
      d.rows.length
        ? h('div', { class: 'table-wrap' }, h('table', { class: 'data' },
            h('thead', null, h('tr', null, h('th', null, 'Email'), h('th', null, 'Name'), h('th', null, 'Status'), h('th', null, 'Groups'), h('th', null, 'Added'))),
            h('tbody', null, ...d.rows.map((s) => {
              const tr = h('tr', { class: 'clickable', tabindex: '0', onclick: () => editPerson(s, groups, load), onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') editPerson(s, groups, load); } },
                h('td', null, s.email), h('td', null, `${s.first_name} ${s.last_name}`.trim()),
                h('td', null, h('span', { class: `pill ${STATUS_CLASS[s.status]}` }, STATUS_LABEL[s.status])),
                h('td', null, s.groups.join(', ')), h('td', null, when(s.created_at)));
              return tr;
            }))))
        : h('p', { class: 'note' }, filters.search || filters.status || filters.group ? 'Nobody matches.' : 'The list is empty. Start with "Import from Mailchimp".'),
      d.total > 100
        ? h('div', { class: 'pager' },
            h('button', { type: 'button', class: 'btn line small', disabled: filters.offset === 0, onclick: () => { filters.offset = Math.max(0, filters.offset - 100); load(); } }, '← Previous'),
            h('span', null, `${filters.offset + 1}–${Math.min(d.total, filters.offset + 100)} of ${d.total.toLocaleString('en-US')}`),
            h('button', { type: 'button', class: 'btn line small', disabled: filters.offset + 100 >= d.total, onclick: () => { filters.offset += 100; load(); } }, 'Next →'))
        : h('p', { class: 'muted small' }, plural(d.total, 'person', 'people')),
      groupsCard(groups, load),
    );
    if (d.dirty && d.resend) syncToResend(syncLine);
  };
  await load();
}

const stat = (n: number, label: string, help?: string) =>
  h('section', { class: 'card', style: 'margin:0' }, h('p', { class: 'stat' }, h('b', null, n.toLocaleString('en-US')), h('span', null, label)), help ? h('p', { class: 'muted small', style: 'margin:6px 0 0' }, help) : null);

/** Copies list changes to Resend (the sending service) and shows progress. */
export async function syncToResend(line: HTMLElement) {
  line.textContent = 'Copying list changes to the email service…';
  try {
    let r = await api<{ state: string; error?: string }>('mailing/sync', { body: {} });
    for (let i = 0; i < 60 && r.state === 'running'; i++) {
      await new Promise((res) => setTimeout(res, 3000));
      r = await api('mailing/sync', { body: { check: true } });
    }
    line.textContent = r.state === 'done' ? 'The email service is up to date.' : r.state === 'failed' ? `Copying to the email service failed (${r.error}). It will be tried again before the next newsletter.` : '';
  } catch (e) {
    line.textContent = `Copying to the email service will be tried again later (${(e as Error).message}).`;
  }
}

function editPerson(s: Sub | null, groups: Group[], reload: () => Promise<void>) {
  const f = { email: id(), first: id(), last: id(), status: id() };
  const email = h('input', { type: 'email', id: f.email, value: s?.email ?? '', disabled: !!s });
  const first = h('input', { type: 'text', id: f.first, value: s?.first_name ?? '' });
  const last = h('input', { type: 'text', id: f.last, value: s?.last_name ?? '' });
  const status = h('select', { id: f.status }, ...Object.entries(STATUS_LABEL).map(([k, v]) => h('option', { value: k, selected: s?.status === k }, v)));
  const checks = groups.map((g) => h('input', { type: 'checkbox', value: String(g.id), checked: !!s?.groups.includes(g.name), id: id() }));
  const chosen = () => checks.filter((c) => c.checked).map((c) => Number(c.value));
  const m = modal({
    title: s ? 'Edit person' : 'Add a person',
    body: h('div', null,
      h('div', { class: 'field' }, h('label', { for: f.email }, 'Email address'), email),
      h('div', { class: 'row2' }, h('div', { class: 'field' }, h('label', { for: f.first }, 'First name'), first), h('div', { class: 'field' }, h('label', { for: f.last }, 'Last name'), last)),
      s ? h('div', { class: 'field' }, h('label', { for: f.status }, 'Status'), h('span', { class: 'help' }, 'Only choose "Subscribed" again if the person asked you to.'), status) : null,
      groups.length ? h('fieldset', null, h('legend', null, 'Groups'), ...checks.map((c, i) => h('label', { class: 'check', for: c.id }, c, groups[i].name))) : null,
      s ? h('p', { class: 'muted small' }, `Added ${when(s.created_at)} · ${s.source || 'unknown source'}`) : null),
    actions: [
      ...(s ? [{ label: 'Delete', kind: 'danger' as const, onClick: async () => {
        if (!(await confirmBox('Delete this person?', `${s.email} will be taken off the list. To stop emails but keep the record, choose "Unsubscribed" instead.`, 'Delete', 'danger'))) return false;
        await api('subscribers/delete', { body: { ids: [s.id] } });
        toast(`${s.email} deleted.`, { undo: async () => { await api('subscribers/delete', { body: { ids: [s.id], undo: true } }); await reload(); } });
        await reload();
      } }] : []),
      { label: 'Cancel' },
      { label: s ? 'Save' : 'Add', kind: 'primary', onClick: async () => {
        if (s) {
          const prev = { first_name: s.first_name, last_name: s.last_name, status: s.status, groups: groups.filter((g) => s.groups.includes(g.name)).map((g) => g.id) };
          await api(`subscribers/${s.id}`, { method: 'PUT', body: { first_name: first.value, last_name: last.value, status: status.value, groups: chosen() } });
          toast('Saved.', { undo: async () => { await api(`subscribers/${s.id}`, { method: 'PUT', body: prev }); await reload(); } });
        } else {
          try {
            await api('subscribers', { body: { email: email.value, first_name: first.value, last_name: last.value, groups: chosen() } });
          } catch (e) {
            if ((e as any).status === 409 && /do-not-email/.test((e as Error).message)) {
              if (!(await confirmBox('This address asked not to be emailed', (e as Error).message, 'They asked to be added back', 'danger'))) return false;
              await api('subscribers', { body: { email: email.value, first_name: first.value, last_name: last.value, groups: chosen(), force: true } });
            } else throw e;
          }
          toast(`${email.value} added.`);
        }
        await reload();
      } },
    ],
  });
  void m;
  (s ? first : email).focus();
}

function groupsCard(groups: Group[], reload: () => Promise<void>) {
  return h('section', { class: 'card', style: 'margin-top:28px' },
    h('h2', null, 'Groups'),
    h('p', { class: 'help' }, 'Groups let you send a newsletter to only some people, for example Press or Collectors. Imported Mailchimp tags become groups automatically.'),
    groups.length
      ? h('ul', { class: 'list compact' }, ...groups.map((g) => h('li', null, h('div', { class: 'row', style: 'grid-template-columns:1fr auto' },
          h('span', null, h('span', { class: 'row-title' }, g.name), h('span', { class: 'row-sub', style: 'display:block' }, plural(g.count, 'subscriber'))),
          h('span', { class: 'btn-row' },
            h('button', { type: 'button', class: 'icon-btn', onclick: async () => {
              const name = await promptBox('Rename group', 'Name', g.name);
              if (!name || name === g.name) return;
              await api(`groups/${g.id}`, { method: 'PUT', body: { name } }).catch(fail);
              toast('Renamed.', { undo: async () => { await api(`groups/${g.id}`, { method: 'PUT', body: { name: g.name } }); await reload(); } });
              reload();
            } }, 'Rename'),
            h('button', { type: 'button', class: 'icon-btn danger', onclick: async () => {
              if (!(await confirmBox(`Delete the group "${g.name}"?`, 'The people stay on the mailing list; only the group goes.', 'Delete group', 'danger'))) return;
              const r = await api<{ name: string; members: number[] }>(`groups/${g.id}/delete`, { body: {} });
              toast(`Group "${g.name}" deleted.`, { undo: async () => { await api('groups/restore', { body: r }); await reload(); } });
              reload();
            } }, 'Delete'))))))
      : h('p', { class: 'muted' }, 'No groups yet.'),
    h('p', null, h('button', { type: 'button', class: 'btn line small', onclick: async () => {
      const name = await promptBox('New group', 'Name', '', 'For example Press, Artists, Local or Collectors.');
      if (!name) return;
      await api('groups', { body: { name } }).catch(fail);
      reload();
    } }, '+ New group')));
}

// ---- import -------------------------------------------------------------------------------------------

interface PreviewFile { name: string; kind: 'subscribed' | 'unsubscribed' | 'cleaned' | 'nonsubscribed'; header: string[]; mapping: { email: number; first: number; last: number; tags: number }; count: number; sample: string[][] }
const KIND_TEXT: Record<PreviewFile['kind'], [string, string]> = {
  subscribed: ['Subscribed', 'These people will be added to the mailing list.'],
  unsubscribed: ['Unsubscribed', 'These people asked not to be emailed. They go on the do-not-email list and will never get a newsletter.'],
  cleaned: ['Cleaned (bounced)', 'These addresses did not work in Mailchimp. They go on the do-not-email list.'],
  nonsubscribed: ['Never subscribed', 'These people never signed up for the newsletter in Mailchimp. They are skipped.'],
};

export async function importView(main: HTMLElement) {
  const step2 = h('div');
  const fileInput = h('input', { type: 'file', accept: '.zip,.csv,text/csv,application/zip', id: 'imp', class: 'vh' });
  const drop = h('div', { class: 'dropzone' },
    h('p', { style: 'margin:0 0 12px;font-size:20px;font-weight:700' }, 'Drop the file here'),
    h('p', { class: 'muted', style: 'margin:0 0 14px' }, 'The ZIP file from Mailchimp, or a CSV list from anywhere else.'),
    h('label', { for: 'imp', class: 'btn primary' }, 'Choose the file'), fileInput);
  const pick = (f: File | undefined) => { if (f) previewFile(f, step2); };
  fileInput.addEventListener('change', () => pick(fileInput.files?.[0]));
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); pick(e.dataTransfer?.files[0]); });

  const ui = (...items: (string | [string])[]) => h('div', { class: 'shot', 'aria-hidden': 'true' },
    h('div', { class: 'fake-ui' }, ...items.map((x) => (Array.isArray(x) ? h('span', { class: 'hl' }, x[0]) : h('span', null, x)))));

  clear(main).append(
    h('p', { class: 'crumb' }, h('a', { href: '/admin/mailing-list', 'data-link': '' }, '← Mailing list')),
    h('div', { class: 'page-h' }, h('div', null, h('h1', null, 'Import from Mailchimp'), h('p', null, 'Bring your list over once. People who unsubscribed in Mailchimp will never be emailed from here.'))),
    h('section', { class: 'card' },
      h('h2', null, '1. Download your list from Mailchimp'),
      h('ol', { class: 'steps' },
        h('li', null, 'Sign in at ', h('a', { href: 'https://login.mailchimp.com/', target: '_blank', rel: 'noopener' }, 'mailchimp.com'), '.'),
        h('li', null, 'In the menu on the left, click ', h('b', null, 'Audience'), ', then ', h('b', null, 'All contacts'), '.', ui('Campaigns', ['Audience'], 'Automations', '›', ['All contacts'])),
        h('li', null, 'Click ', h('b', null, 'Export Audience'), ' (top right), then ', h('b', null, 'Export as CSV'), '.', ui('Add contacts', ['Export Audience'], '›', ['Export as CSV'])),
        h('li', null, 'Wait for Mailchimp to email you or show ', h('b', null, 'Download'), ', then click it. A ZIP file arrives in your Downloads folder. Do not open it: use it as it is.')),
    ),
    h('section', { class: 'card' }, h('h2', null, '2. Choose the file'), drop),
    step2,
  );
}

async function previewFile(file: File, out: HTMLElement) {
  clear(out).append(h('p', { class: 'loading' }, 'Reading the file…'));
  const fd = new FormData();
  fd.append('file', file);
  let files: PreviewFile[];
  try {
    files = (await api<{ files: PreviewFile[] }>('import/preview', { form: fd })).files;
  } catch (e) {
    clear(out).append(h('div', { class: 'note bad' }, (e as Error).message));
    return;
  }
  const mappings: Record<string, PreviewFile['mapping']> = {};
  const groupInput = h('input', { type: 'text', id: 'ig', placeholder: 'Optional, for example "Mailchimp list"' });
  const cards = files.map((f) => {
    mappings[f.name] = { ...f.mapping };
    const [title, text] = KIND_TEXT[f.kind];
    const needsMap = f.kind === 'subscribed';
    const sel = (key: keyof PreviewFile['mapping'], label: string) => {
      const sid = id();
      const s = h('select', { id: sid }, h('option', { value: '-1' }, '(none)'), ...f.header.map((c, i) => h('option', { value: String(i), selected: mappings[f.name][key] === i }, c || `Column ${i + 1}`)));
      s.addEventListener('change', () => { mappings[f.name][key] = Number(s.value); drawSample(); });
      return h('div', { class: 'field' }, h('label', { for: sid }, label), s);
    };
    const sample = h('div', { class: 'table-wrap' });
    const drawSample = () => {
      const m = mappings[f.name];
      sample.replaceChildren(h('table', { class: 'data' },
        h('thead', null, h('tr', null, h('th', null, 'Email'), h('th', null, 'First name'), h('th', null, 'Last name'), h('th', null, 'Tags'))),
        h('tbody', null, ...f.sample.map((r) => h('tr', null, h('td', null, r[m.email] ?? ''), h('td', null, r[m.first] ?? ''), h('td', null, r[m.last] ?? ''), h('td', null, r[m.tags] ?? ''))))));
    };
    drawSample();
    return h('section', { class: 'card' },
      h('h2', null, `${title}: ${plural(f.count, 'contact')}`),
      h('p', { class: 'help' }, text, h('br'), h('span', { class: 'small' }, `File: ${f.name}`)),
      needsMap ? h('div', null,
        f.mapping.email < 0 ? h('p', { class: 'note warn' }, 'Choose which column holds the email address.') : null,
        h('div', { class: 'row2' }, sel('email', 'Email address column'), sel('first', 'First name column'), sel('last', 'Last name column'), sel('tags', 'Tags column (become groups)')),
        h('p', { class: 'muted small' }, 'The first 10 rows, as they will be imported:'), sample) : null);
  });
  const total = files.filter((f) => f.kind === 'subscribed').reduce((n, f) => n + f.count, 0);
  const go1 = h('button', { type: 'button', class: 'btn primary' }, `Import ${plural(total, 'contact')}`);
  go1.addEventListener('click', async () => {
    go1.disabled = true;
    go1.textContent = 'Importing…';
    const fd2 = new FormData();
    fd2.append('file', file);
    fd2.append('mappings', JSON.stringify(mappings));
    fd2.append('group', groupInput.value);
    try {
      const r = await api<{ imported: number; duplicates: number; suppressed: number; invalid: number; notSubscribed: number; report: string }>('import', { form: fd2 });
      const sync = h('p', { class: 'muted' });
      clear(out).append(h('section', { class: 'card' },
        h('h2', null, 'Import finished'),
        h('table', { class: 'data', style: 'max-width:520px;margin:10px 0 18px' }, h('tbody', null,
          row('Added to the mailing list', r.imported),
          row('Skipped: already on the list', r.duplicates),
          row('On the do-not-email list', r.suppressed),
          row('Skipped: not a valid email address', r.invalid),
          r.notSubscribed ? row('Skipped: never subscribed', r.notSubscribed) : null)),
        sync,
        h('div', { class: 'btn-row' },
          h('button', { type: 'button', class: 'btn line', onclick: () => saveText(r.report, `import-report-${new Date().toISOString().slice(0, 10)}.csv`) }, 'Download the report'),
          h('a', { class: 'btn primary', href: '/admin/mailing-list', 'data-link': '' }, 'See the mailing list'))));
      syncToResend(sync);
    } catch (e) {
      fail(e);
      go1.disabled = false;
      go1.textContent = `Import ${plural(total, 'contact')}`;
    }
  });
  clear(out).append(...cards,
    h('section', { class: 'card' },
      h('h2', null, '3. Import'),
      h('div', { class: 'field' }, h('label', { for: 'ig' }, 'Also put everyone in this group'), h('span', { class: 'help' }, 'Leave empty if you do not need it. Mailchimp tags become groups anyway.'), groupInput),
      h('p', null, 'Duplicates and addresses on the do-not-email list are skipped automatically. You will see a summary at the end.'),
      h('div', { class: 'btn-row' }, go1, h('button', { type: 'button', class: 'btn line', onclick: () => go('/admin/mailing-list') }, 'Cancel'))));
}

const row = (label: string, n: number) => h('tr', null, h('td', null, label), h('td', { style: 'text-align:right;font-weight:700' }, n.toLocaleString('en-US')));
