import { profileURL } from './model.mjs';
import { copy, resolveLocale } from './copy.mjs';

const button = document.querySelector<HTMLElement>('#copy-url');
const status = document.querySelector<HTMLElement>('#copy-status');
const copyText = copy[resolveLocale(document.documentElement.lang)];
let copying = false;

if (button && status && typeof navigator.clipboard?.writeText === 'function') {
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

const filters = document.querySelector<HTMLElement>('.filters');
if (filters) {
  const buttons = Array.from(filters.querySelectorAll<HTMLButtonElement>('button[data-filter]'));
  const menu = document.createElement('select');
  menu.setAttribute('aria-label', copyText.filter);
  for (const button of buttons) {
    const source = button.dataset['filter'] ?? '';
    menu.add(new Option(source ? button.textContent ?? source : copyText.filter, source));
  }
  if (menu.options[0]) menu.options[0].disabled = true;
  menu.value = '';
  filters.append(menu);
  const fit = () => {
    menu.hidden = true;
    for (const button of buttons) button.hidden = false;
    if (filters.scrollWidth > filters.clientWidth) {
      const focused = buttons.slice(1).some(b => b === document.activeElement);
      for (const button of buttons.slice(1)) button.hidden = true;
      menu.hidden = false;
      if (focused) menu.focus();
    }
  }
  function choose(source: string) {
    menu.value = source;
    for (const button of buttons) button.setAttribute('aria-pressed', String((button.dataset['filter'] ?? '') === source));
    for (const day of document.querySelectorAll<HTMLElement>('.post-day')) {
      for (const post of day.querySelectorAll<HTMLElement>('.post')) post.hidden = !!source && post.dataset['source'] !== source;
      day.hidden = !day.querySelector('.post:not([hidden])');
    }
  }
  for (const button of buttons) button.addEventListener('click', () => choose(button.dataset['filter'] ?? ''));
  menu.addEventListener('change', () => choose(menu.value));
  filters.hidden = false;
  fit();
  new ResizeObserver(fit).observe(filters);
  document.fonts.ready.then(fit);
}

const ticket = document.querySelector<HTMLElement>('[data-ticket]')?.dataset['ticket'];
if (ticket && 'IntersectionObserver' in window) {
  const notify = (action: 'view' | 'click') => fetch('/profile/measure/' + action, {
    method: 'POST', credentials: 'omit', keepalive: true, headers: { 'X-Profile-View': ticket },
  }).catch(() => {});
  const observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) {
      observer.disconnect();
      notify('view');
    }
  });
  let clicked = false;
  for (const post of document.querySelectorAll<HTMLElement>('[data-digest]')) {
    observer.observe(post);
    const follow = (event: MouseEvent) => {
      if (clicked || event.button > 1 || !(event.target instanceof Element) || !event.target.closest('a')) return;
      clicked = true;
      notify('click');
    };
    post.addEventListener('click', follow);
    post.addEventListener('auxclick', follow);
  }
}
