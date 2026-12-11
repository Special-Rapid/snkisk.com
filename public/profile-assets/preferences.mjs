import { copy, resolveLocale } from './copy.mjs';

const themeKey = 'snkisk-site-theme-v1';
const languageKey = 'snkisk-site-language-v1';

function restore(key, select) {
  try {
    const saved = localStorage.getItem(key);
    if ([...select.options].some((option) => option.value === saved)) select.value = saved;
  } catch { /* Preferences work for this page when storage is unavailable. */ }
}

function save(key, value) {
  try { localStorage.setItem(key, value); } catch { /* Keep the live selection. */ }
}

export function setupPreferences(onLocale = () => {}) {
  const root = document.documentElement;
  const theme = document.querySelector('#profile-theme');
  const language = document.querySelector('#profile-language');
  const media = matchMedia('(prefers-color-scheme: dark)');
  restore(themeKey, theme);
  restore(languageKey, language);

  const applyTheme = () => {
    const resolved = theme.value === 'system' ? (media.matches ? 'dark' : 'light') : theme.value;
    root.dataset.theme = resolved;
    const background = getComputedStyle(root).getPropertyValue('--page').trim();
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => { meta.content = background; });
  };

  const applyLanguage = () => {
    const locale = language.value === 'system' ? resolveLocale(navigator.language) : language.value;
    const t = copy[locale];
    root.lang = locale;
    document.querySelectorAll('[data-copy]').forEach((node) => { node.textContent = t[node.dataset.copy]; });
    document.querySelectorAll('[data-copy-alt]').forEach((node) => { node.alt = t[node.dataset.copyAlt]; });
    onLocale(t);
  };

  media.addEventListener('change', applyTheme);
  window.addEventListener('languagechange', applyLanguage);
  theme.addEventListener('change', () => {
    save(themeKey, theme.value);
    applyTheme();
  });
  language.addEventListener('change', () => {
    save(languageKey, language.value);
    applyLanguage();
  });
  applyTheme();
  applyLanguage();
  theme.closest('.settings').hidden = false;
}
