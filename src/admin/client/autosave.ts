// Autosave for every editing screen.
// - Saves a few seconds after the last change, when a field loses focus, and when Save is pressed.
// - Keeps a copy on this device (localStorage) until the server has it, so closing the browser, losing
//   the connection or a server error never loses work; the copy is offered back next time.
// - Warns before leaving with unsaved changes.
import { h, when } from './ui';

let active: AutoSaver | null = null;
/** The editor on screen, if any (the router asks it before leaving). */
export const activeSaver = () => active;

window.addEventListener('beforeunload', (e) => {
  if (active?.pending()) {
    active.saveNow();
    e.preventDefault();
    e.returnValue = '';
  }
});

export class AutoSaver {
  private timer = 0;
  private dirty = false;
  private saving: Promise<boolean> | null = null;
  private savedAt: string | null;
  private failed = false;
  private tick = 0;
  readonly statusEl = h('p', { class: 'status', role: 'status', 'aria-live': 'polite' });

  constructor(
    private key: string,
    private snapshot: () => unknown,
    private save: (data: unknown) => Promise<string | null>,
    savedAt: string | null,
    private delay = 3000,
  ) {
    this.savedAt = savedAt;
    active = this;
    this.render();
    this.tick = window.setInterval(() => this.render(), 30_000);
  }

  /** Copy left on this device by an earlier session that never reached the server. */
  static leftover(key: string, serverSavedAt: string | null): { data: unknown; at: string } | null {
    try {
      const raw = localStorage.getItem(`htg-draft:${key}`);
      if (!raw) return null;
      const v = JSON.parse(raw) as { data: unknown; at: string };
      if (serverSavedAt && new Date(serverSavedAt) >= new Date(v.at)) {
        localStorage.removeItem(`htg-draft:${key}`);
        return null;
      }
      return v;
    } catch {
      return null;
    }
  }
  static forget(key: string) { localStorage.removeItem(`htg-draft:${key}`); }

  changed() {
    this.dirty = true;
    try { localStorage.setItem(`htg-draft:${this.key}`, JSON.stringify({ data: this.snapshot(), at: new Date().toISOString() })); } catch { /* storage full */ }
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.saveNow(), this.delay);
    this.render();
  }

  pending() { return this.dirty || !!this.saving; }

  /** Saves now if anything changed. Resolves true when everything is on the server. */
  async saveNow(): Promise<boolean> {
    clearTimeout(this.timer);
    if (this.saving) {
      await this.saving;
      if (!this.dirty) return !this.failed;
    }
    if (!this.dirty) return !this.failed;
    this.dirty = false;
    this.render('saving');
    const data = this.snapshot();
    this.saving = this.save(data)
      .then((at) => {
        this.failed = false;
        this.savedAt = at ?? new Date().toISOString();
        if (!this.dirty) AutoSaver.forget(this.key);
        return true;
      })
      .catch((e) => {
        this.failed = true;
        this.dirty = true;
        this.statusEl.dataset.error = (e as Error).message;
        // Try again shortly (for example after a lost connection).
        this.timer = window.setTimeout(() => this.saveNow(), 15_000);
        return false;
      })
      .finally(() => {
        this.saving = null;
        this.render();
      });
    return this.saving;
  }

  private render(state?: 'saving') {
    const s = this.statusEl;
    s.className = 'status';
    if (state === 'saving' || this.saving) {
      s.classList.add('saving');
      s.textContent = 'Saving…';
    } else if (this.failed) {
      s.classList.add('error');
      s.textContent = `Not saved: ${s.dataset.error ?? 'no connection'}. Trying again… (your changes are kept on this device)`;
    } else if (this.dirty) {
      s.classList.add('unsaved');
      s.textContent = 'Changes not saved yet';
    } else if (this.savedAt) {
      s.textContent = `Saved ${when(this.savedAt)}`;
    } else {
      s.textContent = 'No changes yet';
    }
  }

  destroy() {
    clearTimeout(this.timer);
    clearInterval(this.tick);
    if (active === this) active = null;
  }
}
