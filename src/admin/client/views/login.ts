// Sign in: type your email, get a link. Opening the link shows one "Sign in" button (so that email
// programs which open links to check them for viruses do not use up the link).
import { api, clear, h } from '../ui';
import { boot } from '../nav';

export function loginView(main: HTMLElement) {
  const token = new URLSearchParams(location.search).get('token');
  if (token) {
    const msg = h('p', { role: 'alert' });
    const btn = h('button', { type: 'button', class: 'btn primary', style: 'width:100%' }, 'Sign in');
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      btn.textContent = 'Signing in…';
      try {
        await api('login/verify', { body: { token } });
        location.replace('/admin');
      } catch (e) {
        msg.className = 'note bad';
        msg.textContent = (e as Error).message;
        btn.hidden = true;
        clearBox.hidden = false;
      }
    });
    const clearBox = h('p', { hidden: true }, h('a', { class: 'btn line', href: '/admin/login' }, 'Get a new link'));
    clear(main).append(h('div', { class: 'card' }, h('h1', null, 'Welcome back'), h('p', null, 'Press the button to finish signing in. You will stay signed in on this device for 30 days.'), msg, btn, clearBox));
    return;
  }
  const input = h('input', { type: 'email', id: 'email', autocomplete: 'email', required: true, inputmode: 'email', autocapitalize: 'off' });
  const msg = h('div', { role: 'status', 'aria-live': 'polite' });
  const btn = h('button', { type: 'submit', class: 'btn primary', style: 'width:100%' }, 'Email me a sign-in link');
  const form = h('form', { novalidate: true },
    h('div', { class: 'field' }, h('label', { for: 'email' }, 'Your email address'), input),
    btn, msg);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    btn.disabled = true;
    msg.className = '';
    msg.textContent = '';
    try {
      await api('login', { body: { email: input.value } });
      clear(main).append(h('div', { class: 'card' },
        h('h1', null, 'Check your email'),
        h('p', null, 'If ', h('b', null, input.value), ' is allowed to sign in, a message with a sign-in link is on its way. Open it on this device and press the link.'),
        h('p', { class: 'muted' }, 'Nothing after a few minutes? Look in the spam folder, or ', h('a', { href: '/admin/login' }, 'try again'), '.')));
    } catch (err) {
      msg.className = 'note bad';
      msg.textContent = (err as Error).message;
      btn.disabled = false;
    }
  });
  if (boot().password) {
    // Password sign-in: email + password, with the emailed link as the other way in.
    const pw = h('input', { type: 'password', id: 'pw', autocomplete: 'current-password', required: true });
    const pmsg = h('div', { role: 'status', 'aria-live': 'polite' });
    const pbtn = h('button', { type: 'submit', class: 'btn primary', style: 'width:100%' }, 'Sign in');
    const pform = h('form', { novalidate: true },
      h('div', { class: 'field' }, h('label', { for: 'pemail' }, 'Your email address'),
        h('input', { type: 'email', id: 'pemail', autocomplete: 'username', required: true, inputmode: 'email', autocapitalize: 'off' })),
      h('div', { class: 'field' }, h('label', { for: 'pw' }, 'Password'), pw),
      pbtn, pmsg);
    pform.addEventListener('submit', async (e) => {
      e.preventDefault();
      pbtn.disabled = true;
      pmsg.className = '';
      pmsg.textContent = '';
      try {
        await api('login/password', { body: { email: (pform.querySelector('#pemail') as HTMLInputElement).value, password: pw.value } });
        location.replace('/admin');
      } catch (err) {
        pmsg.className = 'note bad';
        pmsg.textContent = (err as Error).message;
        pbtn.disabled = false;
      }
    });
    const other = h('details', { style: 'margin-top:20px' }, h('summary', null, 'Forgot the password? Get a sign-in link by email'), form);
    clear(main).append(h('div', { class: 'card' }, h('h1', null, 'Sign in'), pform, other));
    (pform.querySelector('#pemail') as HTMLInputElement).focus();
    return;
  }
  clear(main).append(h('div', { class: 'card' },
    h('h1', null, 'Sign in'),
    h('p', null, 'There is no password. Type your email address and we will email you a link to sign in.'),
    form));
  input.focus();
}
