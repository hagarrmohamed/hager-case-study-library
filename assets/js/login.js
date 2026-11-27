// Sign-in page. No public sign-up: accounts are created by the owner in the
// Supabase dashboard (owner) or invited there (clients).
import { createAdapter, SITE_NAME } from './core/env.js';
import { h, clear, btn, errorText } from './ui/dom.js';
import { icon } from './ui/icons.js';

const root = document.getElementById('app');
const here = () => location.href.split('#')[0].split('?')[0];

function card(...children) {
  return h('div', { class: 'auth-page' }, h('div', { class: 'auth-card' },
    h('a', { class: 'brand', href: 'public-library.html' }, h('img', { src: 'assets/images/logo.svg', alt: '', width: 30, height: 30 }), h('span', null, SITE_NAME)),
    ...children));
}

async function routeByRole(a) {
  const role = await a.role();
  location.replace(role === 'owner' ? 'index.html' : 'client.html');
}

async function main() {
  const a = await createAdapter();
  if (a.mode === 'local') {
    clear(root).append(card(
      h('h1', null, 'Local mode'),
      h('p', { class: 'muted' }, 'No backend is configured for this copy of the site, so there is no sign-in. Records are stored only in this browser and are not access-controlled.'),
      h('a', { class: 'btn btn-primary', href: 'index.html' }, 'Open local workspace'),
      h('p', { class: 'muted small' }, 'To enable login, private cloud storage and client sharing, connect Supabase — see README.md.')));
    return;
  }

  let recovery = /type=recovery/.test(location.hash);
  a.onAuthChange((evt) => { if (evt === 'PASSWORD_RECOVERY') { recovery = true; showRecovery(); } });
  const s = await a.session();
  if (s && !recovery) return routeByRole(a);
  if (recovery) return showRecovery();

  const msg = h('p', { class: 'field-error', role: 'alert', hidden: true });
  const info = h('p', { class: 'callout callout-info', role: 'status', hidden: true });
  const email = h('input', { class: 'input', type: 'email', name: 'email', autocomplete: 'username', required: true, id: 'email' });
  const pw = h('input', { class: 'input', type: 'password', name: 'password', autocomplete: 'current-password', id: 'password' });
  const show = (el, text) => { msg.hidden = true; info.hidden = true; el.textContent = text; el.hidden = false; };
  const submit = btn('Sign in', { kind: 'primary', type: 'submit' });
  const form = h('form', { onSubmit: async (e) => {
    e.preventDefault();
    if (!email.value || !pw.value) return show(msg, 'Enter your email and password, or use “Email me a sign-in link”.');
    submit.disabled = true;
    try { await a.signIn(email.value.trim(), pw.value); await routeByRole(a); }
    catch (err) { show(msg, /invalid/i.test(err.message) ? 'Email or password is incorrect.' : errorText(err)); }
    finally { submit.disabled = false; }
  } },
  h('label', { class: 'field', for: 'email' }, h('span', { class: 'label' }, 'Email'), email),
  h('label', { class: 'field', for: 'password' }, h('span', { class: 'label' }, 'Password'), pw),
  msg, info, submit);

  clear(root).append(card(
    h('h1', null, 'Sign in'),
    h('p', { class: 'muted' }, 'Private workspace and client portal. There is no public sign-up.'),
    form,
    h('div', { class: 'auth-links' },
      h('button', { type: 'button', class: 'link-like', onClick: async () => {
        if (!email.value) return show(msg, 'Enter your email first.');
        try { await a.sendMagicLink(email.value.trim(), here()); show(info, 'If an account exists for this email, a sign-in link is on its way.'); }
        catch (err) { show(msg, errorText(err)); }
      } }, 'Email me a sign-in link'),
      h('button', { type: 'button', class: 'link-like', onClick: async () => {
        if (!email.value) return show(msg, 'Enter your email first.');
        try { await a.sendPasswordReset(email.value.trim(), here()); show(info, 'If an account exists for this email, a password reset link is on its way.'); }
        catch (err) { show(msg, errorText(err)); }
      } }, 'Forgot password?')),
    h('a', { class: 'small', href: 'public-library.html' }, icon('arrowLeft', 14), ' Public case studies')));
  email.focus();

  function showRecovery() {
    const p1 = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', minlength: 10, id: 'np' });
    const err = h('p', { class: 'field-error', hidden: true });
    clear(root).append(card(h('h1', null, 'Set a new password'),
      h('form', { onSubmit: async (e) => {
        e.preventDefault();
        if (p1.value.length < 10) { err.textContent = 'Use at least 10 characters.'; err.hidden = false; return; }
        try { await a.updatePassword(p1.value); history.replaceState(null, '', here()); await routeByRole(a); }
        catch (x) { err.textContent = errorText(x); err.hidden = false; }
      } }, h('label', { class: 'field', for: 'np' }, h('span', { class: 'label' }, 'New password'), p1), err, btn('Save password', { kind: 'primary', type: 'submit' }))));
  }
}

main().catch((e) => { clear(root).append(card(h('h1', null, 'Something went wrong'), h('p', null, errorText(e)))); });
