// "Back to where you were": after a jump to a spot on a page (a statement, the visit details), a
// button at the bottom of the screen takes the reader back.
// - Jumps within the page (a "#…" link, or the photo viewer's panel, which sends "htg:jump" first):
//   the button names the section they left ("Back to About the exhibition") and scrolls back to the
//   exact spot, then goes away.
// - Arriving on a "#…" link from another page of this site (the home page's "Read the full statement"):
//   the button goes back in the browser's history, to that page and the place on it. Opened in a new
//   tab, where there is no history to go back to, it opens that page instead.
// - Back where they were, the card or row they left from glows for a moment, so they find their place.
// While the reader scrolls on down, the button tucks away below the edge (so it never sits on the text
// they are reading), and it comes back as soon as they scroll up. It goes away for good once they
// scroll back near the spot on their own.
// A link with data-no-back ("Next statement") offers no way back; one with data-back-home (the last statement's "Back to the home page") uses the same way back.

const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const KEY = 'htg:back';
let btn: HTMLButtonElement | null = null;
let mode: 'scroll' | 'history' | 'link' = 'scroll';
let savedY = 0;
let spot: Element | null = null;
let refHref = '';
let shownAt = 0;
let lastY = window.scrollY;

/** The card or row a link sits in, to light up on the way back (only in the page's own content). */
function spotOf(el: Element | null): Element | null {
  if (!el || !el.closest('main')) return null;
  return el.closest('li, article, figure, tr') ?? el;
}

/** Marks a spot for a moment: a warm tint that fades. */
function glow(el: Element | null) {
  if (!el) return;
  el.classList.remove('back-spot');
  void (el as HTMLElement).offsetWidth; // restart the fade if it was already running
  el.classList.add('back-spot');
  setTimeout(() => el.classList.remove('back-spot'), 2800);
}

/** A section's name, from its heading: "About the exhibition", "Plan your visit". */
function sectionName(el: Element | null): string {
  const sec = el?.closest('section, footer');
  if (!sec) return '';
  const id = sec.getAttribute('aria-labelledby');
  const h = (id && document.getElementById(id)) || sec.querySelector('h2');
  // The first line only: some headings carry a second line in a <span>.
  const name = (h?.firstChild?.textContent ?? h?.textContent ?? '').replace(/\s+/g, ' ').trim();
  return name.length > 2 && name.length <= 32 ? name : '';
}

/** What the reader was looking at: the element a third of the way down the screen, under any dialog. */
function inView(): Element | null {
  const els = document.elementsFromPoint(innerWidth / 2, innerHeight / 3);
  return els.find((e) => !e.closest('dialog, header, .back-jump')) ?? null;
}

function hide() {
  if (!btn || btn.hidden) return;
  btn.classList.remove('is-in');
  const b = btn;
  setTimeout(() => { b.hidden = true; }, reduce.matches ? 0 : 200);
}

function goBack() {
  if (mode === 'history') history.back();
  else if (mode === 'link') location.href = refHref;
  else {
    window.scrollTo({ top: savedY, behavior: reduce.matches ? 'auto' : 'smooth' });
    const el = spot;
    setTimeout(() => glow(el), reduce.matches ? 0 : 450);
  }
  hide();
}

function show(label: string) {
  if (!btn) {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'back-jump';
    btn.hidden = true;
    btn.addEventListener('click', goBack);
    document.body.append(btn);
  }
  btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5" fill="none" stroke="currentColor" stroke-width="1.8"/></svg><span></span>';
  btn.querySelector('span')!.textContent = label;
  btn.hidden = false;
  btn.classList.remove('is-tucked');
  lastY = window.scrollY;
  shownAt = Date.now();
  requestAnimationFrame(() => requestAnimationFrame(() => btn!.classList.add('is-in')));
}

function remember(from: Element | null) {
  // Arrived from another page: that way back stays; a jump within this page doesn't replace it.
  if (mode !== 'scroll') return;
  savedY = window.scrollY;
  spot = spotOf(from);
  const name = sectionName(from?.closest('main') ? from : inView());
  // Shown once the jump has started, so the "scrolled back near the spot" check doesn't fire at once.
  setTimeout(() => show(name ? `Back to ${name}` : 'Back to where you were'), 50);
}

// A link to a spot on this same page, or to a spot on another page of this site.
document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
  const a = (e.target as Element).closest?.<HTMLAnchorElement>('a[href]');
  if (!a) return;
  if (a.hasAttribute('data-back-home') && mode !== 'scroll' && new URL(refHref).pathname === '/') {
    e.preventDefault();
    goBack();
    return;
  }
  if (!a.hash || a.hasAttribute('data-lb') || a.hasAttribute('data-no-back') || a.classList.contains('skip')) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin) return;
  if (url.pathname !== location.pathname || url.search !== location.search) {
    // Leaving for a spot on another page: note where from, to light it up on the way back.
    try { sessionStorage.setItem(KEY, JSON.stringify({ path: location.pathname, href: a.getAttribute('href') })); } catch { /* private mode */ }
    return;
  }
  const id = decodeURIComponent(url.hash.slice(1));
  if (!id || id === 'main' || !document.getElementById(id)) return;
  remember(a);
});
// The photo viewer's panel jumps by script; it says so first, naming the photo it was opened from.
document.addEventListener('htg:jump', (e) => remember((e as CustomEvent<Element | null>).detail ?? null));

// Arrived from another page of this site, straight to a spot on this one.
if (location.hash.length > 1 && location.hash !== '#main') {
  try {
    const ref = document.referrer ? new URL(document.referrer) : null;
    if (ref && ref.origin === location.origin && ref.pathname !== location.pathname) {
      refHref = ref.href;
      // Going back works only in the same tab: the page left from noted the click (see below). A new
      // tab has no such note, and nothing to go back to: the button opens the page instead.
      let sameTab = false;
      try { sameTab = (JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { path?: string } | null)?.path === ref.pathname; } catch { /* private mode */ }
      mode = sameTab && history.length > 1 ? 'history' : 'link';
      const label = ref.pathname === '/' ? 'Back to the home page' : 'Go back';
      if (document.readyState === 'complete') show(label);
      else window.addEventListener('load', () => show(label), { once: true });
    }
  } catch { /* a referrer that isn't a URL: no button */ }
}

// Back on the page they left from: light up the card they clicked.
window.addEventListener('pageshow', (e) => {
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  if (!e.persisted && nav?.type !== 'back_forward') return;
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { path: string; href: string } | null;
    if (!saved || saved.path !== location.pathname) return;
    sessionStorage.removeItem(KEY);
    const a = [...document.querySelectorAll('a[href]')].find((l) => l.getAttribute('href') === saved.href) ?? null;
    setTimeout(() => glow(spotOf(a)), 300);
  } catch { /* nothing saved */ }
});

// Scrolled back near the spot by hand: the button has done its job.
// Otherwise scrolling down tucks it away, and scrolling up brings it back.
window.addEventListener('scroll', () => {
  const y = window.scrollY;
  if (!btn || btn.hidden || Date.now() - shownAt < 1200) { lastY = y; return; }
  if (mode === 'scroll' && Math.abs(y - savedY) < 160) { hide(); glow(spot); return; }
  const dy = y - lastY;
  if (Math.abs(dy) < 12) return;
  btn.classList.toggle('is-tucked', dy > 0);
  lastY = y;
}, { passive: true });
