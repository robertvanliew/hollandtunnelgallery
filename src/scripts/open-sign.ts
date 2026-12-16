// The live Open sign in the browser: rewrites every [data-open-line] ("Open Saturday & Sunday, 1–5 pm")
// to "Open now until 5 pm" during regular hours, or to whatever the admin's Website sign says
// (/api/open). Without JavaScript, or if the request fails, the regular-hours line stays as it is.
import { signLine, type Sign } from '../lib/openSign';
import type { Hours } from '../lib/hours';

const bar = document.querySelector<HTMLElement>('[data-hours]');
const hours: Hours | null = bar ? JSON.parse(bar.dataset.hours!) : null;
const lines = [...document.querySelectorAll<HTMLElement>('[data-open-line]')];
const regular = lines.map((l) => l.textContent ?? '');
let sign: Sign | null = null;

function render() {
  if (!hours) return;
  const s = sign && sign.until > Date.now() ? sign : null;
  const line = signLine(s, hours);
  lines.forEach((el, i) => {
    el.textContent = line?.text ?? regular[i];
    const dot = el.parentElement?.querySelector('[data-open-dot]');
    dot?.classList.toggle('is-live', !!line?.live);
    dot?.classList.toggle('is-shut', s?.state === 'closed');
  });
}

async function refresh() {
  try {
    const r = await fetch('/api/open', { headers: { Accept: 'application/json' } });
    if (r.ok) {
      const d = await r.json();
      sign = d.state ? (d as Sign) : null;
    }
  } catch {
    /* offline: keep what we have */
  }
  render();
}

if (lines.length && hours) {
  render();
  refresh();
  // Keep it true for anyone who leaves the tab open: recheck the clock each minute, the sign every two.
  let n = 0;
  setInterval(() => (document.hidden ? null : ++n % 2 ? render() : refresh()), 60_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
}
