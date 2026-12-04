// Website: the list of pages, exhibitions and events, and the editor for each.
import type { FieldSection } from '../../../lib/fields';
import { AutoSaver } from '../autosave';
import { buildForm } from '../fields';
import { go } from '../nav';
import { api, clear, confirmBox, dateLong, fail, h, modal, plural, promptBox, thumb, toast, when } from '../ui';

type Kind = 'exhibition' | 'event' | 'page';
interface ListItem {
  kind: Kind; key: string; title: string; dates: string; startDate: string; status: 'upcoming' | 'current' | 'past' | null;
  image: string | null; hasDraft: boolean; isNew: boolean; deleted: boolean; draftAt: string | null; publishedAt: string | null; url: string;
}
const KIND_WORD: Record<Kind, string> = { exhibition: 'exhibition', event: 'event', page: 'page' };
const STATUS: Record<string, [string, string]> = { upcoming: ['Upcoming', 'grey'], current: ['On now', 'live'], past: ['Past', 'grey'] };

const draftPill = (i: { hasDraft: boolean; isNew: boolean; deleted: boolean }) =>
  i.deleted ? h('span', { class: 'pill gone' }, 'Will be removed') :
  i.isNew ? h('span', { class: 'pill new' }, 'Not published yet') :
  i.hasDraft ? h('span', { class: 'pill draft' }, 'Unpublished changes') :
  h('span', { class: 'pill live' }, 'Published');

// ---- list -------------------------------------------------------------------------------------------

let lastTab: 'exhibition' | 'event' = 'exhibition';
let lastFilter: 'now' | 'past' | 'all' = 'now';

export async function websiteList(main: HTMLElement) {
  const data = await api<{ pages: { id: string; title: string; url: string; hasDraft: boolean; publishedAt: string | null }[]; shows: ListItem[]; today: string }>('website');
  const drafts = data.pages.filter((p) => p.hasDraft).length + data.shows.filter((s) => s.hasDraft).length;
  clear(main).append(
    h('div', { class: 'page-h' },
      h('div', null, h('h1', null, 'Website'), h('p', null, 'Choose what to change. Your changes are saved as you type, and appear on the website when you press Publish.')),
      h('div', { class: 'btn-row' },
        h('button', { type: 'button', class: 'btn line', onclick: () => newShow('event') }, '+ New event'),
        h('button', { type: 'button', class: 'btn primary', onclick: () => newShow('exhibition') }, '+ New exhibition'))),
    drafts
      ? h('div', { class: 'note warn' }, h('b', null, `${plural(drafts, 'item has', 'items have')} changes that are not on the website yet. `),
          'Open each one and press ', h('b', null, 'Publish to website'), ' when it is ready.')
      : null,
  );

  // Exhibitions and events
  const tabs = h('div', { class: 'tabs', role: 'tablist' });
  const filters = h('div', { class: 'btn-row', style: 'margin-bottom:12px' });
  const list = h('ul', { class: 'list' });
  const draw = () => {
    tabs.replaceChildren(...(['exhibition', 'event'] as const).map((k) =>
      h('button', { type: 'button', role: 'tab', 'aria-selected': String(lastTab === k), onclick: () => { lastTab = k; draw(); } }, k === 'exhibition' ? 'Exhibitions' : 'Events & concerts')));
    filters.replaceChildren(...([['now', 'Upcoming & on now'], ['past', 'Past'], ['all', 'All']] as const).map(([k, label]) =>
      h('button', { type: 'button', class: `btn small ${lastFilter === k ? '' : 'line'}`, 'aria-pressed': String(lastFilter === k), onclick: () => { lastFilter = k; draw(); } }, label)));
    const items = data.shows
      .filter((s) => s.kind === lastTab)
      .filter((s) => lastFilter === 'all' || (lastFilter === 'past' ? s.status === 'past' : s.status !== 'past') || s.hasDraft && lastFilter === 'now' && s.isNew)
      .sort((a, b) => (lastFilter === 'now' ? a.startDate.localeCompare(b.startDate) : b.startDate.localeCompare(a.startDate)));
    list.replaceChildren(
      ...(items.length ? items.map((s) =>
        h('li', null, h('a', { class: 'row', href: `/admin/website/${s.kind}/${s.key}`, 'data-link': '' },
          h('span', { class: 'row-thumb', style: s.image ? `background-image:url("${thumb(s.image, 200)}")` : '' }),
          h('span', null, h('span', { class: 'row-title' }, s.title), h('span', { class: 'row-sub', style: 'display:block' }, s.dates || dateLong(s.startDate))),
          h('span', { class: 'row-meta' }, s.status ? h('span', { class: `pill ${STATUS[s.status][1]}` }, STATUS[s.status][0]) : null, draftPill(s)))))
        : [h('li', null, h('p', { style: 'padding:16px;margin:0', class: 'muted' }, lastFilter === 'now' ? 'Nothing upcoming. Use "+ New" above to add one.' : 'None.'))]),
    );
  };
  draw();
  main.append(h('h2', { class: 'sec' }, 'Exhibitions & events'),
    h('p', { class: 'muted small', style: 'margin-top:-6px' }, 'Shows move from "Upcoming" to "On now" to "Past" by themselves, on their dates.'),
    tabs, filters, list);

  // Pages
  main.append(
    h('h2', { class: 'sec' }, 'Pages & gallery info'),
    h('ul', { class: 'list compact' }, ...data.pages.map((p) =>
      h('li', null, h('a', { class: 'row', href: `/admin/website/page/${p.id}`, 'data-link': '' },
        h('span', null, h('span', { class: 'row-title' }, p.title), h('span', { class: 'row-sub', style: 'display:block' }, p.id === 'gallery' ? 'Opening hours, address, phone, email, Instagram, footer' : `On the website at ${p.url}`)),
        h('span', { class: 'row-meta' }, draftPill({ hasDraft: p.hasDraft, isNew: false, deleted: false })))))),
  );
}

async function newShow(kind: 'exhibition' | 'event', from?: { key: string; title: string }) {
  const tid = 'nt', did = 'nd';
  const title = h('input', { type: 'text', id: tid, value: from ? from.title : '' });
  const date = h('input', { type: 'date', id: did });
  modal({
    title: from ? `Duplicate this ${KIND_WORD[kind]}` : `New ${KIND_WORD[kind]}`,
    body: h('div', null,
      from ? h('p', null, 'Everything is copied: text, pictures, artists. Give the copy its title and date; you can change the rest after.') : null,
      h('div', { class: 'field' }, h('label', { for: tid }, 'Title'), title),
      h('div', { class: 'field' }, h('label', { for: did }, kind === 'event' ? 'Date' : 'Opening date'), date)),
    actions: [
      { label: 'Cancel' },
      { label: from ? 'Make the copy' : 'Create', kind: 'primary', onClick: async () => {
        if (!title.value.trim()) { title.focus(); throw new Error('Give it a title.'); }
        if (!date.value) { date.focus(); throw new Error('Choose a date.'); }
        const r = await api<{ key: string }>(`new/${kind}`, { body: { title: title.value, startDate: date.value, from: from?.key } });
        go(`/admin/website/${kind}/${r.key}`);
      } },
    ],
  });
  title.focus();
}

// ---- editor -------------------------------------------------------------------------------------------

interface Item {
  kind: Kind; key: string; title: string; sections: FieldSection[]; form: Record<string, any>; hasDraft: boolean; deleted: boolean;
  isNew: boolean; draftAt: string | null; draftBy: string | null; publishedAt: string | null; url: string; status: string | null; problems: string[];
}

export async function websiteEditor(main: HTMLElement, kind: Kind, key: string): Promise<() => void> {
  const item = await api<Item>(`item/${kind}/${key}`);
  const storageKey = `${kind}/${key}`;
  let data = item.form;
  let draftAt = item.draftAt;
  let hasDraft = item.hasDraft;
  let problems = item.problems;

  const leftover = AutoSaver.leftover(storageKey, item.draftAt);
  const saver = new AutoSaver(storageKey, () => data, async (d) => {
    const r = await api<{ draftAt: string; hasDraft: boolean; problems: string[] }>(`item/${kind}/${key}`, { method: 'PUT', body: { form: d, baseDraftAt: draftAt } });
    draftAt = r.draftAt;
    hasDraft = r.hasDraft;
    problems = r.problems;
    drawState();
    return r.draftAt;
  }, item.draftAt);

  const pills = h('span', { class: 'btn-row' });
  const problemsBox = h('div');
  const drawState = () => {
    pills.replaceChildren(
      item.status ? h('span', { class: `pill ${STATUS[item.status][1]}` }, STATUS[item.status][0]) : null,
      draftPill({ hasDraft, isNew: item.isNew, deleted: item.deleted }),
    );
    problemsBox.replaceChildren(problems.length && !item.deleted
      ? h('div', { class: 'note warn' }, h('b', null, 'Before you can publish:'), h('ul', null, ...problems.map((p) => h('li', null, p))))
      : '');
    publishBtn.disabled = item.deleted ? false : !hasDraft;
    publishBtn.textContent = item.deleted ? 'Remove from website' : 'Publish to website';
  };

  const saveBtn = h('button', { type: 'button', class: 'btn line', onclick: async () => { if (await saver.saveNow()) toast('Saved. Press "Publish to website" when you want visitors to see it.'); } }, 'Save');
  const previewBtn = h('button', { type: 'button', class: 'btn line', onclick: () => doPreview(saver, kind === 'page' ? item.url : item.url) }, 'Preview');
  const publishBtn = h('button', { type: 'button', class: 'btn primary', onclick: () => doPublish() }, 'Publish to website');
  const bar = h('div', { class: 'savebar' }, saver.statusEl, h('div', { class: 'btn-row' }, saveBtn, previewBtn, publishBtn));

  const folder = kind === 'page' ? (key === 'rent' || key === 'rentals' ? 'rent' : key === 'home' ? 'home' : 'pages') : 'shows';
  const formHost = h('div');
  const drawForm = () => formHost.replaceChildren(buildForm(item.sections, data, { onChange: () => saver.changed(), onBlur: () => saver.saveNow(), folder }));

  const doPublish = async () => {
    if (!(await saver.saveNow())) return fail(new Error('Your latest changes are not saved yet, so they cannot be published. Check the connection and try again.'));
    if (problems.length && !item.deleted) {
      modal({ title: 'Almost ready', body: h('div', null, h('p', null, 'Please fix these first:'), h('ul', null, ...problems.map((p) => h('li', null, p)))), actions: [{ label: 'OK', kind: 'primary' }] });
      return;
    }
    const ok = await confirmBox(
      item.deleted ? 'Remove from the website?' : 'Publish to the website?',
      item.deleted
        ? `"${item.title}" will no longer be on the website. Links to it will lead to the list of ${kind === 'event' ? 'events' : 'exhibitions'}.`
        : 'Visitors will see your changes in about two minutes.',
      item.deleted ? 'Remove it' : 'Publish',
      item.deleted ? 'danger' : 'primary',
    );
    if (!ok) return;
    publishBtn.disabled = true;
    try {
      const r = await api<{ sha: string; url: string }>(`item/${kind}/${key}/publish`, { body: {} });
      AutoSaver.forget(storageKey);
      await waitForLive(r.sha, 'main', r.url, item.deleted ? 'Removed from the website' : 'Published');
      if (item.deleted) go('/admin/website', true);
      else { hasDraft = false; item.isNew = false; drawState(); }
    } catch (e) {
      fail(e);
    } finally {
      publishBtn.disabled = !hasDraft && !item.deleted;
    }
  };

  // Extra actions
  const more = h('section', { class: 'card' }, h('h2', null, 'More'));
  const actions = h('div', { class: 'btn-row' });
  actions.append(h('button', { type: 'button', class: 'btn line', onclick: () => history(kind, key, async () => { await saver.saveNow(); }, () => reload()) }, 'Earlier versions'));
  if (hasDraft && !item.isNew)
    actions.append(h('button', { type: 'button', class: 'btn line', onclick: async () => {
      if (!(await confirmBox('Throw away unpublished changes?', 'The page goes back to what is on the website now. You can still get your changes back from "Earlier versions".', 'Throw away', 'danger'))) return;
      await saver.saveNow();
      await api(`item/${kind}/${key}/discard`, { body: {} });
      AutoSaver.forget(storageKey);
      toast('Changes thrown away.');
      reload();
    } }, 'Throw away changes'));
  if (kind !== 'page') {
    actions.append(
      h('button', { type: 'button', class: 'btn line', onclick: async () => { await saver.saveNow(); newShow(kind, { key, title: data.title }); } }, 'Duplicate'),
      h('button', { type: 'button', class: 'btn line', onclick: () => changeAddress() }, 'Change web address'),
      item.deleted
        ? h('button', { type: 'button', class: 'btn line', onclick: async () => { await api(`item/${kind}/${key}/delete`, { body: { on: false } }); toast('It will stay on the website.'); reload(); } }, 'Undo remove')
        : h('button', { type: 'button', class: 'btn danger', onclick: async () => {
            await saver.saveNow();
            if (!(await confirmBox(item.isNew ? 'Delete this draft?' : 'Remove from the website?', item.isNew ? 'It was never published. You can get it back from Undo right after.' : 'Nothing changes until you press "Remove from website" at the bottom. You can undo until then.', item.isNew ? 'Delete' : 'Mark for removal', 'danger'))) return;
            await api(`item/${kind}/${key}/delete`, { body: { on: true } });
            if (item.isNew) { go('/admin/website'); toast('Draft deleted.', { undo: async () => { await api(`item/${kind}/${key}/undelete`, { body: {} }); go(`/admin/website/${kind}/${key}`); } }); }
            else { toast('Marked for removal. Press "Remove from website" to finish.', { undo: async () => { await api(`item/${kind}/${key}/delete`, { body: { on: false } }); reload(); } }); reload(); }
          } }, item.isNew ? 'Delete draft' : 'Remove from website'),
    );
  }
  more.append(actions);

  const changeAddress = async () => {
    const current = location.origin + item.url;
    const v = await promptBox('Change the web address', 'New address (the last part)', key,
      `Now: ${current}. Use lowercase letters, numbers and dashes. The old address will keep working and lead to the new one.`);
    if (!v || v === key) return;
    await saver.saveNow();
    try {
      const r = await api<{ sha: string | null; url: string }>(`item/${kind}/${key}/rename`, { body: { newKey: v } });
      if (r.sha) await waitForLive(r.sha, 'main', r.url, 'Web address changed');
      go(`/admin/website/${kind}/${v}`, true);
    } catch (e) {
      fail(e);
    }
  };

  const reload = () => go(location.pathname, true);

  clear(main).append(
    h('p', { class: 'crumb' }, h('a', { href: '/admin/website', 'data-link': '' }, '← Website')),
    h('div', { class: 'page-h' },
      h('div', null, h('h1', null, item.title || 'Untitled'),
        h('p', null, kind === 'page' ? 'Changes are saved as you type.' : `${kind === 'event' ? 'Event' : 'Exhibition'} · changes are saved as you type.`)),
      h('div', { class: 'btn-row' }, pills, !item.isNew ? h('a', { class: 'btn line small', href: item.url, target: '_blank', rel: 'noopener' }, 'View on website ↗') : null)),
    item.deleted ? h('div', { class: 'note bad' }, h('b', null, 'Marked for removal. '), 'Press "Remove from website" at the bottom to remove it, or "Undo remove" below to keep it.') : null,
    problemsBox,
    formHost,
    more,
    bar,
  );
  drawForm();
  drawState();

  if (leftover) {
    const ok = await confirmBox('Unsaved changes found',
      `This device has changes from ${when(leftover.at)} that never reached the server (perhaps the browser was closed or the connection dropped). Put them back?`,
      'Put them back');
    if (ok) {
      data = leftover.data as Record<string, any>;
      drawForm();
      saver.changed();
      await saver.saveNow();
    } else AutoSaver.forget(storageKey);
  }
  return () => saver.destroy();
}

// ---- versions -----------------------------------------------------------------------------------------

async function history(kind: Kind, key: string, before: () => Promise<void>, after: () => void) {
  await before();
  const versions = await api<{ id: number; label: string; created_at: string; created_by: string }[]>(`item/${kind}/${key}/versions`);
  const m = modal({
    title: 'Earlier versions',
    wide: true,
    body: h('div', null,
      h('p', null, 'The last 20 versions are kept. Restoring one puts it back as unpublished changes; what you have now is kept as a version too, so you can always undo.'),
      versions.length
        ? h('div', { class: 'table-wrap' }, h('table', { class: 'data' },
            h('thead', null, h('tr', null, h('th', null, 'When'), h('th', null, 'What'), h('th', null, 'Who'), h('th', null, ''))),
            h('tbody', null, ...versions.map((v) => h('tr', null,
              h('td', null, when(v.created_at)), h('td', null, v.label), h('td', null, v.created_by),
              h('td', null, h('button', { type: 'button', class: 'btn line small', onclick: async () => {
                try {
                  await api(`item/${kind}/${key}/restore`, { body: { versionId: v.id } });
                  m.close();
                  toast('Version restored. Check it, then press Publish to put it on the website.');
                  after();
                } catch (e) { fail(e); }
              } }, 'Restore this version')))))))
        : h('p', { class: 'muted' }, 'No earlier versions yet.')),
    actions: [{ label: 'Close' }],
  });
}

// ---- publish progress ---------------------------------------------------------------------------------

/** Shows progress while the website rebuilds, and says when the change is live. */
export function waitForLive(sha: string, target: 'main' | 'preview', url: string, doneTitle: string, base?: string | null): Promise<void> {
  return new Promise((resolve) => {
    const bar = h('i');
    const text = h('p', null, target === 'main' ? 'The website is being updated. This usually takes about two minutes. You can keep working; this will tell you when it is live.' : 'Preparing the preview. This usually takes about two minutes.');
    const link = h('p');
    const started = Date.now();
    let stopped = false;
    const m = modal({
      title: target === 'main' ? 'Publishing…' : 'Preparing preview…',
      body: h('div', null, text, h('div', { class: 'progress', role: 'progressbar', 'aria-label': 'Progress' }, bar), link),
      actions: [{ label: 'Close' }],
      onClose: () => { stopped = true; resolve(); },
    });
    const full = (base ?? location.origin) + url;
    const poll = async () => {
      if (stopped) return;
      const secs = (Date.now() - started) / 1000;
      bar.style.width = `${Math.min(92, (secs / 130) * 100)}%`;
      try {
        const s = await api<{ live: boolean }>(`deploy-status?sha=${encodeURIComponent(sha)}&target=${target}`);
        if (s.live) {
          bar.style.width = '100%';
          (m.dlg.querySelector('h2') as HTMLElement).textContent = target === 'main' ? `${doneTitle}: it is live` : 'Preview ready';
          text.textContent = target === 'main' ? 'Visitors now see the new version.' : 'Only people with this link can see the preview. It shows all unpublished changes.';
          link.replaceChildren(h('a', { class: 'btn primary', href: full, target: '_blank', rel: 'noopener' }, target === 'main' ? 'See it on the website ↗' : 'Open the preview ↗'));
          return;
        }
      } catch { /* keep trying */ }
      if (secs > 420) {
        text.textContent = 'This is taking longer than usual. Your change is saved and will appear by itself; you can close this window.';
        return;
      }
      setTimeout(poll, 5000);
    };
    setTimeout(poll, 3000);
  });
}

async function doPreview(saver: AutoSaver, url: string) {
  if (!(await saver.saveNow())) return fail(new Error('Your latest changes are not saved yet. Check the connection and try again.'));
  try {
    const r = await api<{ sha: string; base: string | null }>('preview', { body: {} });
    if (r.sha === 'local') {
      toast('On this computer the website updates as you publish; Preview works once the site is online.');
      return;
    }
    await waitForLive(r.sha, 'preview', url, 'Preview', r.base);
  } catch (e) {
    fail(e);
  }
}
