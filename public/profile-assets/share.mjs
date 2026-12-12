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
