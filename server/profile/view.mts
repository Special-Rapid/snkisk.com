import type { Profile } from '../../shared/profile/model.mts';
import type { Post } from '../../shared/profile/timeline.mts';
import { timeline } from '../../shared/profile/timeline.mts';
import qrcode from 'qrcode-generator';
import { copy } from '../../shared/profile/copy.mts';
import { limits, profileURL } from '../../shared/profile/model.mts';

type Locale = keyof typeof copy;
type Labels = typeof copy[Locale];
type TextKey = { [K in keyof Labels]: Labels[K] extends string ? K : never }[keyof Labels];
const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (value: string) => value.replace(/[&<>"']/g, (character: string) => entities[character] ?? character);
const label = (t: Labels, key: TextKey) => `<span>${escape(t[key])}</span>`;
const newTab = (t: Labels) => `target="_blank" rel="noopener noreferrer" title="${escape(t.newTab)}"`;
const qr = qrcode(0, 'M');
qr.addData(profileURL);
qr.make();
const qrImage = 'data:image/svg+xml,' + encodeURIComponent(qr.createSvgTag(7));

function document(locale: Locale, title: string, body: string, module: '' | 'share' | 'admin', pageClass = '') {
  const publicPage = pageClass === 'public-page';
  const light = publicPage ? '#faf6fc' : '#f5f0e8';
  const dark = publicPage ? '#21202e' : '#211e1c';
  return `<!doctype html>
<html lang="${locale}" dir="ltr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" content="${light}" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="${dark}" media="(prefers-color-scheme: dark)">
  <meta name="robots" content="noindex, nofollow">
  <title>${escape(title)}</title>
  <link rel="stylesheet" href="/profile-assets/profile.css">
  ${module ? `<script type="module" src="/profile-assets/${module}.mjs"></script>` : ''}
</head>
<body class="${pageClass}">${body}</body>
</html>`;
}

function publicCard(profile: Profile, t: Labels) {
  const links = profile.links.filter((item) => item.visible);
  return `<article class="profile-card">
    <div class="identity">
      ${profile.image ? `<img class="portrait" src="${escape(profile.image)}" alt="" width="112" height="112" decoding="async" fetchpriority="high">` : ''}
      <div><h1>${escape(profile.name)}</h1>${profile.bio ? `<p>${escape(profile.bio)}</p>` : ''}</div>
    </div>
    ${links.length ? `<ul class="public-links">${links.map(({ label, url, icon }) => `<li>
      <a href="${escape(url)}" ${newTab(t)}>${icon ? `<img src="${escape(icon)}" alt="" width="24" height="24" loading="lazy">` : ''}
        <span><span>${escape(label)}</span><small class="link-url">${escape(url)}</small></span>
        <span class="outgoing-icon" aria-hidden="true"></span>
      </a></li>`).join('')}</ul>` : `<p class="muted">${label(t, 'noLinks')}</p>`}
  </article>`;
}

export function renderPublic(locale: Locale, profile: Profile | null, state: 'unpublished' | 'unavailable' = 'unpublished',
  posts: readonly Post[] = [], experiment: { variant?: 'A' | 'B'; ticket?: string } = {}) {
  const t = copy[locale];
  const card = profile ? publicCard(profile, t) :
    `<article class="profile-card"><h1>${label(t, 'profile')}</h1><p>${label(t, state)}</p></article>`;
  const feed = timeline(posts, t, experiment.variant);
  return document(locale, profile?.name ?? t.profile, `<main class="public-shell${feed ? ' with-feed' : ''}" data-ticket="${escape(experiment.ticket ?? '')}">
    <div class="profile-column">
    ${profile ? `<details class="share">
      <summary aria-label="${t.share}" title="${t.share}"><span class="share-icon" aria-hidden="true"></span></summary>
      <div class="share-content">
        <img src="${qrImage}" alt="${t.qr}" width="232" height="232">
        <a href="${profileURL}" ${newTab(t)}>${profileURL}</a>
        <button id="copy-url" type="button" hidden>${label(t, 'copy')}</button>
        <p id="copy-status" class="muted" role="status"></p>
      </div>
    </details>` : ''}
    ${card}
    ${profile ? `<footer class="profile-footer"><a href="${profileURL}" ${newTab(t)}>${new URL(profileURL).host}${new URL(profileURL).pathname}</a></footer>` : ''}
    </div>${feed}
  </main>`, profile ? 'share' : '', 'public-page');
}

export function renderEditor(locale: Locale) {
  const t = copy[locale];
  return document(locale, t.admin, `<main class="editor-shell">
    <header class="editor-header"><h1>${t.admin}</h1></header>
    <div id="load-state">
      <p id="load-status" role="status">${t.loading}</p>
      <button id="retry-load" type="button" hidden>${label(t, 'retry')}</button>
    </div>
    <noscript><p>${locale === 'en' ? 'Enable JavaScript to edit the profile.' : 'プロフィールを編集するにはJavaScriptを有効にしてください'}</p></noscript>
    <form id="editor" hidden>
      <fieldset id="editor-fields">
        <div class="editor-layout">
          <section aria-labelledby="profile-heading" class="editor-panel">
            <h2 id="profile-heading">${t.profile}</h2>
            <label>${label(t, 'name')}<input name="name" maxlength="${limits.name}" required autocomplete="off"></label>
            <label>${label(t, 'bio')}<input name="bio" maxlength="${limits.bio}" autocomplete="off"></label>
            <label>${label(t, 'image')}<input name="image" type="url" placeholder="https://" maxlength="${limits.url}" autocomplete="off"></label>
          </section>
          <section aria-labelledby="links-heading" class="editor-panel">
            <div class="section-heading">
              <h2 id="links-heading">${t.links}</h2>
              <button id="add-link" type="button">${label(t, 'add')}</button>
            </div>
            <p id="empty-links" class="muted">${t.empty}</p>
            <p id="link-limit" class="muted" hidden>${t.limit}</p>
            <ol id="link-editor"></ol>
            <div id="link-feedback" role="status"></div>
            <button id="undo-remove" type="button" hidden>${label(t, 'undo')}</button>
          </section>
        </div>
        <section class="editor-panel post-editor">
          <div class="section-heading"><h2>${t.recent}</h2>
            <div class="dialog-actions"><button type="button" id="add-notice">${t.addNotice}</button>
            <button type="button" id="add-post">${t.addPost}</button></div></div>
          <div class="feed-settings">
            <p class="muted">${t.switchSave}</p>
            <label><span>${t.timelineSwitch}</span>
              <input id="timelineEnabled" type="checkbox" role="switch" aria-describedby="timeline-hint" checked>
            </label>
            <p id="timeline-hint" class="muted">${t.timelineHint}</p>
            <label><span>${t.digestSwitch}</span>
              <input id="githubDigestEnabled" type="checkbox" role="switch" aria-describedby="digest-hint" checked>
            </label>
            <p id="digest-hint" class="muted">${t.digestHint}</p>
            <label><span>${t.aiSwitch}</span>
              <input id="githubAiEnabled" type="checkbox" role="switch" aria-describedby="ai-hint" checked>
            </label>
            <p id="ai-hint" class="muted">${t.aiHint}</p>
            <label for="githubDigestMode">${t.modeLabel}</label>
            <select id="githubDigestMode" aria-describedby="mode-hint">
              ${Object.entries(t.digestModes).map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}
            </select>
            <p id="mode-hint" class="muted">${t.modeHint}</p>
          </div>
          <div id="post-fields"></div><p hidden id="post-limit">${t.limitPosts}</p>
          <details id="metrics" hidden><summary>${t.report}</summary><p></p></details>
        </section>
        <footer class="edit-actions">
          <p id="edit-status" role="status"></p>
          <button id="show-preview" class="primary" type="submit">${label(t, 'preview')}</button>
        </footer>
      </fieldset>
    </form>
    <dialog id="publication" aria-labelledby="preview-heading">
      <h2 id="preview-heading">${t.preview}</h2>
      <div id="preview-card"></div>
      <p id="feed-preview"></p>
      <p class="muted">${t.scope}</p>
      <p id="publication-status" role="status"></p>
      <div class="dialog-actions">
        <button id="close-preview" type="button">${label(t, 'close')}</button>
        <button id="confirm-publish" class="primary" type="button">${label(t, 'publish')}</button>
        <button id="load-latest" type="button" hidden>${label(t, 'latest')}</button>
      </div>
    </dialog>
  </main>`, 'admin', 'editor');
}
