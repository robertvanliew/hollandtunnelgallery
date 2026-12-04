// The admin panel in the browser: picks the screen for the address, keeps the menu in step, and makes
// sure work is saved before moving to another screen.
import { activeSaver } from './autosave';
import { boot, setGo } from './nav';
import { api, clear, confirmBox, h } from './ui';
import { loginView } from './views/login';
import { homeView } from './views/home';
import { websiteEditor, websiteList } from './views/website';
import { mailingList, importView } from './views/mailing';
import { newsletterEditor, newsletterList } from './views/newsletter';
import { inquiryList, inquiryView } from './views/inquiries';
import { settingsView } from './views/settings';

const b = boot();
const main = document.getElementById('main')!;

if (b.view === 'login') loginView(main);
else if (b.user) start();

function start() {
  const user = b.user!;
  let cleanup: (() => void) | void;
  let seq = 0;

  const routes: [RegExp, string, (m: RegExpMatchArray) => Promise<(() => void) | void>][] = [
    [/^\/admin\/?$/, 'home', () => homeView(main, user.name)],
    [/^\/admin\/website\/?$/, 'website', () => websiteList(main)],
    [/^\/admin\/website\/(exhibition|event|page)\/([\w-]+)$/, 'website', (m) => websiteEditor(main, m[1] as any, m[2])],
    [/^\/admin\/newsletter\/?$/, 'newsletter', () => newsletterList(main)],
    [/^\/admin\/newsletter\/(\d+)$/, 'newsletter', (m) => newsletterEditor(main, Number(m[1]))],
    [/^\/admin\/mailing-list\/?$/, 'mailing', () => mailingList(main)],
    [/^\/admin\/mailing-list\/import$/, 'mailing', () => importView(main)],
    [/^\/admin\/inquiries\/?$/, 'inquiries', () => inquiryList(main)],
    [/^\/admin\/inquiries\/(\d+)$/, 'inquiries', (m) => inquiryView(main, Number(m[1]))],
    [/^\/admin\/settings\/?$/, 'settings', () => settingsView(main, user)],
  ];

  const render = async () => {
    const my = ++seq;
    cleanup?.();
    cleanup = undefined;
    const path = location.pathname;
    const route = routes.find(([re]) => re.test(path));
    document.querySelectorAll<HTMLAnchorElement>('[data-nav]').forEach((a) => {
      if (route && a.dataset.nav === route[1]) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    document.getElementById('side')?.classList.remove('open');
    if (!route) {
      clear(main).append(h('h1', null, 'Page not found'), h('p', null, h('a', { href: '/admin', 'data-link': '' }, 'Go to Home')));
      return;
    }
    clear(main).append(h('p', { class: 'loading' }, 'Loading…'));
    try {
      const c = await route[2](path.match(route[0])!);
      if (my === seq) cleanup = c;
      else c?.();
      const h1 = main.querySelector('h1');
      document.title = `${h1?.textContent ?? 'Admin'} · Holland Tunnel admin`;
      main.focus({ preventScroll: true });
    } catch (e) {
      if (my !== seq) return;
      clear(main).append(h('div', { class: 'note bad' }, h('b', null, 'This screen could not be loaded. '), (e as Error).message),
        h('button', { type: 'button', class: 'btn line', onclick: render }, 'Try again'));
    }
    refreshBadges();
  };

  /** Before leaving an editing screen: save. If saving fails, ask. */
  const canLeave = async () => {
    const s = activeSaver();
    if (!s?.pending()) return true;
    if (await s.saveNow()) return true;
    return confirmBox('Leave without saving?', 'Your latest changes could not be saved (no connection?). They are kept on this device and will be offered back when you open this again.', 'Leave anyway', 'danger');
  };

  const go = async (path: string, replace = false) => {
    if (path === location.pathname + location.search && !replace) return;
    if (!(await canLeave())) return;
    if (replace) history.replaceState(null, '', path);
    else history.pushState(null, '', path);
    window.scrollTo(0, 0);
    render();
  };
  setGo(go);

  document.addEventListener('click', (e) => {
    const a = (e.target as Element).closest?.('a') as HTMLAnchorElement | null;
    if (!a || a.target || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith('/admin') || a.hasAttribute('download')) return;
    e.preventDefault();
    go(url.pathname + url.search);
  });
  let current = location.pathname;
  window.addEventListener('popstate', async () => {
    if (!(await canLeave())) { history.pushState(null, '', current); return; }
    current = location.pathname;
    render();
  });
  const origPush = history.pushState.bind(history);
  history.pushState = (...args: Parameters<History['pushState']>) => { origPush(...args); current = location.pathname; };

  // Menu (small screens) and sign out
  const menu = document.querySelector<HTMLButtonElement>('.top-menu');
  menu?.addEventListener('click', () => {
    const side = document.getElementById('side')!;
    const open = side.classList.toggle('open');
    menu.setAttribute('aria-expanded', String(open));
  });
  document.querySelector('[data-signout]')?.addEventListener('click', async () => {
    if (!(await canLeave())) return;
    await api('logout', { body: {} }).catch(() => null);
    location.href = '/admin/login';
  });

  render();
  setInterval(refreshBadges, 120_000);
}

async function refreshBadges() {
  try {
    const d = await api<{ newInquiries: number }>('home');
    const badge = document.querySelector<HTMLElement>('[data-badge="inquiries"]');
    if (badge) {
      badge.hidden = !d.newInquiries;
      badge.textContent = String(d.newInquiries);
      badge.setAttribute('aria-label', `${d.newInquiries} new`);
    }
  } catch { /* not important */ }
}
