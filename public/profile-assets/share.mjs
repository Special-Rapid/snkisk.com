import { profileURL } from './model.mjs';
import { setupPreferences } from './preferences.mjs';

const button = document.querySelector('#copy-url');
const status = document.querySelector('#copy-status');
let feedback;
let copyText;
let copying = false;

setupPreferences((translations) => {
  copyText = translations;
  if (feedback) status.textContent = copyText[feedback];
  const name = document.querySelector('h1 [data-copy]');
  if (name) document.title = name.textContent;
});

if (button && navigator.clipboard?.writeText) {
  button.hidden = false;
  button.addEventListener('click', async () => {
    if (copying) return;
    copying = true;
    button.setAttribute('aria-busy', 'true');
    status.textContent = '';
    try {
      await navigator.clipboard.writeText(profileURL);
      feedback = 'copied';
    } catch {
      feedback = 'copyError';
    } finally {
      status.textContent = copyText[feedback];
      button.removeAttribute('aria-busy');
      copying = false;
    }
  });
}
