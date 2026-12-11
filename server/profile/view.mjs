import qrcode from 'qrcode-generator';
import { copy } from '../../public/profile-assets/copy.mjs';
import { limits, profileURL } from '../../public/profile-assets/model.mjs';

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (value) => value.replace(/[&<>"']/g, (character) => entities[character]);
const label = (t, key) => `<span data-copy="${key}">${escape(t[key])}</span>`;
const qr = qrcode(0, 'M');
qr.addData(profileURL);
qr.make();
const qrImage = 'data:image/svg+xml,' + encodeURIComponent(qr.createSvgTag(7));

function settings(t) {
  return `<details class="settings" hidden>
    <summary>${label(t, 'options')}</summary>
    <div class="settings-fields">
      <label><span id="theme-caption" data-copy="theme">${t.theme}</span> <select id="profile-theme" aria-labelledby="theme-caption">
        <option value="system" data-copy="system">${t.system}</option>
        <option value="light" data-copy="light">${t.light}</option>
        <option value="dark" data-copy="dark">${t.dark}</option>
      </select></label>
      <label><span id="language-caption" data-copy="language">${t.language}</span> <select id="profile-language" aria-labelledby="language-caption">
        <option value="system" data-copy="system">${t.system}</option>
        <option value="ja" lang="ja">日本語</option><option value="en" lang="en">English</option>
      </select></label>
    </div>
  </details>`;
}

function document(locale, title, body, module, pageClass = '') {
  return `<!doctype html>
<html lang="${locale}" dir="ltr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" content="#f5f0e8" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#211e1c" media="(prefers-color-scheme: dark)">
  <meta name="robots" content="noindex, nofollow">
  <title>${escape(title)}</title>
  <link rel="stylesheet" href="/profile-assets/profile.css">
  ${module ? `<script type="module" src="/profile-assets/${module}.mjs"></script>` : ''}
</head>
<body class="${pageClass}">${body}</body>
</html>`;
}

function publicCard(profile, t) {
  const links = profile.links.filter((item) => item.visible);
  return `<article class="profile-card">
    <div class="identity">
      ${profile.image ? `<img class="portrait" src="${escape(profile.image)}" alt="" width="104" height="104" decoding="async" fetchpriority="high">` : ''}
      <div><h1>${escape(profile.name)}</h1>${profile.bio ? `<p>${escape(profile.bio)}</p>` : ''}</div>
    </div>
    ${links.length ? `<ul class="public-links">${links.map(({ label, url, icon }) => `<li>
      <a href="${escape(url)}">${icon ? `<img src="${escape(icon)}" alt="" width="24" height="24" loading="lazy">` : ''}
        <span>${escape(label)}</span><span aria-hidden="true">↗</span>
      </a></li>`).join('')}</ul>` : `<p class="muted">${label(t, 'noLinks')}</p>`}
  </article>`;
}

export function renderPublic(locale, profile, state = 'unpublished') {
  const t = copy[locale];
  const card = profile ? publicCard(profile, t) :
    `<article class="profile-card"><h1>${label(t, 'profile')}</h1><p>${label(t, state)}</p></article>`;
  return document(locale, profile?.name ?? t.profile, `<main class="public-shell">
    ${settings(t)}
    ${card}
    ${profile ? `<details class="share">
      <summary>${label(t, 'share')}</summary>
      <div class="share-content">
        <img src="${qrImage}" alt="${t.qr}" data-copy-alt="qr" width="232" height="232">
        <a href="${profileURL}">${profileURL}</a>
        <button id="copy-url" type="button" hidden>${label(t, 'copy')}</button>
        <p id="copy-status" class="muted" role="status"></p>
      </div>
    </details>` : ''}
  </main>`, 'share');
}

export function renderEditor(locale) {
  const t = copy[locale];
  return document(locale, t.admin, `<main class="editor-shell">
    <header class="editor-header"><h1 data-copy="admin">${t.admin}</h1>${settings(t)}</header>
    <div id="load-state">
      <p id="load-status" role="status" data-copy="loading">${t.loading}</p>
      <button id="retry-load" type="button" hidden>${label(t, 'retry')}</button>
    </div>
    <noscript><p>${locale === 'en' ? 'Enable JavaScript to edit the profile.' : 'プロフィールを編集するにはJavaScriptを有効にしてください'}</p></noscript>
    <form id="editor" hidden>
      <fieldset id="editor-fields">
        <div class="editor-layout">
          <section aria-labelledby="profile-heading" class="editor-panel">
            <h2 id="profile-heading" data-copy="profile">${t.profile}</h2>
            <label>${label(t, 'name')}<input name="name" maxlength="${limits.name}" required autocomplete="off"></label>
            <label>${label(t, 'bio')}<input name="bio" maxlength="${limits.bio}" autocomplete="off"></label>
            <label>${label(t, 'image')}<input name="image" type="url" placeholder="https://" maxlength="${limits.url}" autocomplete="off"></label>
          </section>
          <section aria-labelledby="links-heading" class="editor-panel">
            <div class="section-heading">
              <h2 id="links-heading" data-copy="links">${t.links}</h2>
              <button id="add-link" type="button">${label(t, 'add')}</button>
            </div>
            <p id="empty-links" class="muted" data-copy="empty">${t.empty}</p>
            <p id="link-limit" class="muted" data-copy="limit" hidden>${t.limit}</p>
            <ol id="link-editor"></ol>
            <div id="link-feedback" role="status"></div>
            <button id="undo-remove" type="button" hidden>${label(t, 'undo')}</button>
          </section>
        </div>
        <footer class="edit-actions">
          <p id="edit-status" role="status"></p>
          <button id="show-preview" class="primary" type="submit">${label(t, 'preview')}</button>
        </footer>
      </fieldset>
    </form>
    <dialog id="publication" aria-labelledby="preview-heading">
      <h2 id="preview-heading" data-copy="preview">${t.preview}</h2>
      <div id="preview-card"></div>
      <p class="muted" data-copy="scope">${t.scope}</p>
      <p id="publication-status" role="status"></p>
      <div class="dialog-actions">
        <button id="close-preview" type="button">${label(t, 'close')}</button>
        <button id="confirm-publish" class="primary" type="button">${label(t, 'publish')}</button>
        <button id="load-latest" type="button" hidden>${label(t, 'latest')}</button>
      </div>
    </dialog>
  </main>`, 'admin', 'editor');
}
