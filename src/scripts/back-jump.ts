// "Back to where you were": after a jump to a spot on a page (a statement, the visit details), a small
// button in the corner takes the reader back.
// - Jumps within the page (a "#…" link, or the photo viewer's panel, which sends "htg:jump" first):
//   the button scrolls back to the exact spot, then goes away.
// - Arriving on a "#…" link from another page of this site (the home page's "Read the full statement"):
//   the button goes back in the browser's history, to that page and the place on it.
// The button also goes away once the reader scrolls back near the spot on their own.

const reduce = matchMedia('(prefers-reduced-motion: reduce)');
let btn: HTMLButtonElement | null = null;
let mode: 'scroll' | 'history' = 'scroll';
let savedY = 0;
let shownAt = 0;

function hide() {
  if (!btn || btn.hidden) return;
  btn.classList.remove('is-in');
  const b = btn;
  setTimeout(() => { b.hidden = true; }, reduce.matches ? 0 : 200);
}

function show(label: string) {
  if (!btn) {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'back-jump';
    btn.hidden = true;
    btn.addEventListener('click', () => {
      if (mode === 'history') history.back();
      else window.scrollTo({ top: savedY, behavior: reduce.matches ? 'auto' : 'smooth' });
      hide();
    });
    document.body.append(btn);
  }
  btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5" fill="none" stroke="currentColor" stroke-width="1.8"/></svg><span></span>';
  btn.querySelector('span')!.textContent = label;
  btn.hidden = false;
  shownAt = Date.now();
  requestAnimationFrame(() => requestAnimationFrame(() => btn!.classList.add('is-in')));
}

function remember() {
  mode = 'scroll';
  savedY = window.scrollY;
  // Shown once the jump has started, so the "scrolled back near the spot" check doesn't fire at once.
  setTimeout(() => show('Back to where you were'), 50);
}

// A link to a spot on this same page.
document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
  const a = (e.target as Element).closest?.<HTMLAnchorElement>('a[href*="#"]');
  if (!a || a.hasAttribute('data-lb') || a.classList.contains('skip')) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || url.pathname !== location.pathname || url.search !== location.search) return;
  const id = decodeURIComponent(url.hash.slice(1));
  if (!id || id === 'main' || !document.getElementById(id)) return;
  remember();
});
// The photo viewer's panel jumps by script; it says so first.
document.addEventListener('htg:jump', remember);

// Arrived from another page of this site, straight to a spot on this one.
if (location.hash.length > 1 && location.hash !== '#main') {
  try {
    const ref = document.referrer ? new URL(document.referrer) : null;
    if (ref && ref.origin === location.origin && ref.pathname !== location.pathname && history.length > 1) {
      mode = 'history';
      window.addEventListener('load', () => show(ref.pathname === '/' ? 'Back to the home page' : 'Go back'), { once: true });
    }
  } catch { /* a referrer that isn't a URL: no button */ }
}

// Scrolled back near the spot by hand: the button has done its job.
window.addEventListener('scroll', () => {
  if (!btn || btn.hidden || mode !== 'scroll' || Date.now() - shownAt < 1200) return;
  if (Math.abs(window.scrollY - savedY) < 160) hide();
}, { passive: true });
