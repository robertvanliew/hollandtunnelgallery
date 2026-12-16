// Home: new inquiries, subscriber count, and three big buttons. Nothing else.
import { api, clear, fail, h, plural, toast, when } from '../ui';
import { TYPE } from './inquiries';

interface SignView { sign: { state: 'open' | 'closed'; until: number } | null; line: string; until: string | null }

/** The website's live Open sign: one tap when Paulien arrives, one if the gallery has to stay shut. */
function signCard() {
  const card = h('section', { class: 'card sign-card' });
  const draw = (v: SignView) => {
    const state = v.sign?.state ?? 'auto';
    const opt = (value: 'open' | 'closed' | 'auto', label: string, sub: string) =>
      h('button', {
        type: 'button', class: `sign-opt sign-${value}`, 'aria-pressed': String(state === value),
        onclick: async () => {
          if (state === value) return;
          card.setAttribute('aria-busy', 'true');
          try {
            draw(await api<SignView>('open-sign', { method: 'POST', body: { state: value } }));
            toast(value === 'auto' ? 'Back on automatic: the sign follows your opening hours.' : 'Done. The website shows it within a minute.');
          } catch (e) { fail(e); } finally { card.removeAttribute('aria-busy'); }
        },
      }, h('b', null, label), h('span', null, sub));
    clear(card).append(
      h('h2', null, 'Website sign'),
      h('p', { class: 'help' }, 'The line at the top of every page. It turns itself on and off with your opening hours, so you don’t need to do anything. Use the other two buttons only when plans change; they switch back to automatic by themselves.'),
      h('p', { class: 'sign-now' }, h('span', { class: `sign-dot${v.line.startsWith('Closed') ? ' off' : ''}`, 'aria-hidden': 'true' }), 'The website says: ', h('b', null, v.line)),
      h('div', { class: 'sign-opts', role: 'group', 'aria-label': 'Website sign' },
        opt('auto', 'Automatic', 'Open and closed by your hours'),
        opt('open', 'Open now', v.sign?.state === 'open' ? `Until ${v.until}` : 'Opening at an extra time'),
        opt('closed', 'Closed today', v.sign?.state === 'closed' ? 'Until midnight' : 'Can’t open as planned')),
    );
  };
  card.append(h('h2', null, 'Website sign'), h('p', { class: 'help' }, 'Loading…'));
  api<SignView>('open-sign').then(draw, () => card.remove());
  return card;
}

export async function homeView(main: HTMLElement, name: string) {
  const d = await api<{ subscribers: number; newInquiries: number; drafts: number; latest: { id: number; type: string; name: string; email: string; subject: string; created_at: string }[] }>('home');
  const hour = Number(new Date().toLocaleString('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false }));
  const hello = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  clear(main).append(
    h('div', { class: 'page-h' }, h('div', null, h('h1', null, `${hello}${name ? `, ${name.split(' ')[0]}` : ''}`), h('p', null, 'What would you like to do?'))),
    signCard(),
    h('div', { class: 'big-actions' },
      h('a', { class: 'big', href: '/admin/website', 'data-link': '' }, h('b', null, 'Edit website'), h('span', null, 'Exhibitions, events, pages, opening hours')),
      h('a', { class: 'big', href: '/admin/newsletter', 'data-link': '' }, h('b', null, 'Send newsletter'), h('span', null, 'Write one, test it, send or schedule it')),
      h('a', { class: 'big', href: '/admin/inquiries', 'data-link': '' }, h('b', null, 'View inquiries'), h('span', null, 'Messages and booking requests from the website'))),
    h('div', { class: 'grid grid-2' },
      h('section', { class: 'card' },
        h('h2', null, 'New inquiries'),
        h('p', { class: `stat${d.newInquiries ? ' hot' : ''}` }, h('b', null, String(d.newInquiries)), h('span', null, d.newInquiries ? 'waiting for an answer' : 'nothing new')),
        d.latest.length
          ? h('ul', { class: 'list compact', style: 'margin-top:14px' }, ...d.latest.map((i) =>
              h('li', null, h('a', { class: 'row', href: `/admin/inquiries/${i.id}`, 'data-link': '' },
                h('span', null, h('span', { class: 'row-title' }, i.name || i.email), h('span', { class: 'row-sub', style: 'display:block' }, `${TYPE[i.type] ?? i.type} · ${when(i.created_at)}`))))))
          : null),
      h('section', { class: 'card' },
        h('h2', null, 'Mailing list'),
        h('p', { class: 'stat' }, h('b', null, d.subscribers.toLocaleString('en-US')), h('span', null, d.subscribers === 1 ? 'subscriber' : 'subscribers')),
        h('p', { style: 'margin-top:14px' }, h('a', { href: '/admin/mailing-list', 'data-link': '' }, 'See the mailing list →')))),
    d.drafts
      ? h('p', { class: 'note warn' }, `${plural(d.drafts, 'website item has', 'website items have')} changes that are not published yet. `, h('a', { href: '/admin/website', 'data-link': '' }, 'Go to Website'))
      : null,
  );
}
