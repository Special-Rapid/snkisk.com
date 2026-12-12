import { profileURL } from './model.mjs';
import { copy } from './copy.mjs';

const button = document.querySelector('#copy-url');
const status = document.querySelector('#copy-status');
const copyText = copy[document.documentElement.lang];
let copying = false;

if (button && navigator.clipboard?.writeText) {
  button.hidden = false;
  button.addEventListener('click', async () => {
    if (copying) return;
    copying = true;
    button.setAttribute('aria-busy', 'true');
    status.textContent = '';
    try {
      await navigator.clipboard.writeText(profileURL);
      status.textContent = copyText.copied;
    } catch {
      status.textContent = copyText.copyError;
    } finally {
      button.removeAttribute('aria-busy');
      copying = false;
    }
  });
}

const filters = document.querySelector('.filters');
if (filters) {
  const buttons = [...filters.children];
  const menu = document.createElement('select');
  menu.setAttribute('aria-label', copyText.filter);
  for (const button of buttons) {
    const source = button.dataset.filter;
    menu.add(new Option(source ? button.textContent : copyText.filter, source));
  }
  menu.options[0].disabled = true;
  menu.value = '';
  filters.append(menu);
  function fit() {
    menu.hidden = true;
    for (const button of buttons) button.hidden = false;
    if (filters.scrollWidth > filters.clientWidth) {
      const focused = buttons.slice(1).includes(document.activeElement);
      for (const button of buttons.slice(1)) button.hidden = true;
      menu.hidden = false;
      if (focused) menu.focus();
    }
  }
  function choose(source) {
    menu.value = source;
    for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.filter === source));
    for (const day of document.querySelectorAll('.post-day')) {
      for (const post of day.querySelectorAll('.post')) post.hidden = !!source && post.dataset.source !== source;
      day.hidden = !day.querySelector('.post:not([hidden])');
    }
  }
  for (const button of buttons) button.addEventListener('click', () => choose(button.dataset.filter));
  menu.addEventListener('change', () => choose(menu.value));
  filters.hidden = false;
  fit();
  new ResizeObserver(fit).observe(filters);
  document.fonts.ready.then(fit);
}

const ticket = document.querySelector('[data-ticket]')?.dataset.ticket;
if (ticket && 'IntersectionObserver' in window) {
  const notify = action => fetch('/profile/measure/' + action, {
    method: 'POST', credentials: 'omit', keepalive: true, headers: { 'X-Profile-View': ticket },
  }).catch(() => {});
  const observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) {
      observer.disconnect();
      notify('view');
    }
  });
  let clicked = false;
  for (const post of document.querySelectorAll('[data-digest]')) {
    observer.observe(post);
    const follow = event => {
      if (clicked || event.button > 1 || !event.target.closest('a')) return;
      clicked = true;
      notify('click');
    };
    post.addEventListener('click', follow);
    post.addEventListener('auxclick', follow);
  }
}
