import { timeline } from './timeline.mjs';
import { japanMinute, blankProfile, limits, normalizeProfile, safeURL } from './model.mjs';
import { copy, resolveLocale } from './copy.mjs';

import type { Profile, ProfilePost, ProfileLink } from './model.mts';

function must<T>(element: T | null | undefined): T {
  if (!element) throw new Error('Missing editor control');
  return element;
}
function get(id: string) { return must(document.getElementById(id)); }
function field<T extends HTMLElement>(id: string, kind: { new(): T }): T {
  const found = get(id);
  if (!(found instanceof kind)) throw new Error('Invalid editor control');
  return found;
}
function input(row: Element, name: string) {
  return must(row.querySelector<HTMLInputElement>(`input[name="${name}"]`));
}
function formField(name: string) {
  const element = editor.elements.namedItem(name);
  if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) throw new Error('Missing field');
  return element;
}
function text(key: string | undefined) {
  if (!key) return '';
  const entry = Object.entries(strings).find(([name]) => name === key)?.[1];
  if (typeof entry !== 'string') throw new Error('Missing translation');
  return entry;
}
const editor = field('editor', HTMLFormElement);
const list = get('link-editor');
const add = field('add-link', HTMLButtonElement);
const undo = field('undo-remove', HTMLButtonElement);
const dialog = field('publication', HTMLDialogElement);
const preview = get('preview-card');
const confirm = field('confirm-publish', HTMLButtonElement);
const close = field('close-preview', HTMLButtonElement);
const latest = field('load-latest', HTMLButtonElement);
const retry = field('retry-load', HTMLButtonElement);

const strings = copy[resolveLocale(document.documentElement.lang)];
let revision = 0;
let published: Profile | null = null;
let captured: Profile | null = null;
let removed: { row: HTMLLIElement; index: number } | null = null;
let drag: { id: number; row: HTMLLIElement; x: number; y: number; target: Element | null } | null = null;
let dragFrame = 0;
let loading = false;
let saving = false;
let conflicted = false;
let unchangedPreview = false;
let loadMessage = 'loading';
let editMessage = '';
let publicationMessage = '';
let linkMessage = '';

function refreshMessages() {
  get('load-status').textContent = text(loadMessage) ?? '';
  get('edit-status').textContent = text(editMessage) ?? '';
  get('publication-status').textContent = text(publicationMessage) ?? '';
  get('link-feedback').textContent = text(linkMessage) ?? '';
  must(confirm.querySelector('span')).textContent = strings[saving ? 'publishing' : 'publish'];
  must(latest.querySelector('span')).textContent = strings[loading ? 'loading' : 'latest'];
}

function rowName(row: Element, index: number) {
  return `${index + 1}. ${input(row, 'label').value.trim() || strings.untitled}`;
}

function refreshRows() {
  const rows = [...list.children];
  get('empty-links').hidden = rows.length > 0;
  get('link-limit').hidden = rows.length < limits.links;
  add.disabled = rows.length >= limits.links;
  undo.hidden = !removed || add.disabled;
  rows.forEach((row, index) => {
    const name = rowName(row, index);
    must(row.querySelector('legend')).textContent = name;
    for (const field of row.querySelectorAll<HTMLElement>('[data-field-label]')) {
      field.textContent = text(field.dataset['fieldLabel']);
    }
    for (const button of row.querySelectorAll('button')) {
      button.setAttribute('aria-label', `${text(button.dataset['action'])} · ${name}`);
      button.title = text(button.dataset['action']);
    }
    must(row.querySelector<HTMLButtonElement>('[data-action="up"]')).disabled = index === 0;
    must(row.querySelector<HTMLButtonElement>('[data-action="down"]')).disabled = index === rows.length - 1;
  });
}

function makeRow(link: ProfileLink = { label: '', url: '', icon: '', visible: true }) {
  const row = document.createElement('li');
  row.innerHTML = `<fieldset class="link-row">
    <legend></legend>
    <div class="link-fields">
      <label><span data-field-label="label"></span><input name="label" required maxlength="${limits.label}"></label>
      <label><span data-field-label="url"></span><input name="url" type="url" required placeholder="https://" maxlength="${limits.url}"></label>
      <label><span data-field-label="icon"></span><input name="icon" type="url" placeholder="https://" maxlength="${limits.url}"></label>
    </div>
    <div class="link-controls">
      <label class="visibility"><input type="checkbox" name="visible"><span data-field-label="visible"></span></label>
      <div class="link-actions">
        <button type="button" data-action="drag" tabindex="-1" aria-hidden="true"><span aria-hidden="true">⠿</span></button>
        <button type="button" data-action="up"><span aria-hidden="true">↑</span></button>
        <button type="button" data-action="down"><span aria-hidden="true">↓</span></button>
        <button class="remove-link" type="button" data-action="remove"><span data-field-label="remove"></span></button>
      </div>
    </div>
  </fieldset>`;
  for (const name of ['label', 'url', 'icon'] as const) input(row, name).value = link[name];
  input(row, 'visible').checked = link.visible;
  return row;
}

const posts = get('post-fields');
const switches = ['timelineEnabled', 'githubDigestEnabled', 'githubAiEnabled'] as const;

function syncPosts() {
  const full = posts.children.length >= limits.posts;
  field('add-notice', HTMLButtonElement).disabled = field('add-post', HTMLButtonElement).disabled = full;
  get('post-limit').hidden = !full;
  Array.from(posts.querySelectorAll<HTMLFieldSetElement>(':scope > fieldset')).forEach((row, i) => {
    const kind = row.dataset['kind'] === 'notice' ? strings.notice : strings.post;
    must(row.querySelector('legend')).textContent = kind + ' ' + (i + 1);
  });
}

function postFields(post: Partial<ProfilePost>) {
  const notice = post.source === 'notice';
  const row = document.createElement('fieldset');
  row.className = 'link-row link-fields';
  row.dataset['kind'] = notice ? 'notice' : 'link';
  row.append(document.createElement('legend'));
  function postField(name: keyof ProfilePost, label: string, type: string, max?: number, required = true) {
    const wrapper = document.createElement('label');
    const input = document.createElement(type === 'textarea' ? 'textarea' : 'input');
    if (input instanceof HTMLInputElement) input.type = type;
    input.dataset['postField'] = name;
    input.value = post[name] ?? '';
    input.required = required;
    if (max) input.maxLength = max;
    wrapper.append(text(label), input);
    row.append(wrapper);
  }
  if (!notice) postField('source', 'source', 'text', 32);
  postField('title', 'title', 'text', 120);
  postField('date', 'date', 'datetime-local');
  postField('url', notice ? 'optionalUrl' : 'destination', 'url', limits.url, !notice);
  postField('summary', 'summary', 'textarea', 300, false);
  postField('image', 'cover', 'url', limits.url, false);
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = strings.remove;
  remove.addEventListener('click', () => {
    const focus = row.nextElementSibling ?? row.previousElementSibling;
    row.remove();
    syncPosts();
    updateStatus();
    (focus?.querySelector('input') ?? field('add-notice', HTMLButtonElement)).focus();
  });
  row.append(remove);
  return row;
}

for (const kind of ['post','notice']) {
  get('add-' + kind).addEventListener('click', () => {
    if (posts.children.length >= limits.posts) return;
    const row = postFields({ source: kind === 'notice' ? 'notice' : '', date: japanMinute(Date.now()) });
    posts.append(row);
    syncPosts();
    updateStatus();
    must(row.querySelector('input')).focus();
  });
}

function setFields(profile: Profile) {
  for (const key of switches) field(key, HTMLInputElement).checked = profile[key] !== false;
  field('githubDigestMode', HTMLSelectElement).value = profile.githubDigestMode ?? 'ab';
  posts.replaceChildren(...(profile.posts ?? []).map(postFields));
  syncPosts();
  for (const name of ['name', 'bio', 'image'] as const) formField(name).value = profile[name];
  list.replaceChildren(...profile.links.map(makeRow));
  removed = null;
  linkMessage = '';
  refreshRows();
}

function collectFields() {
  const result: Profile = {
    name: formField('name').value, bio: formField('bio').value, image: formField('image').value,
    links: [...list.children].map(row => ({
      label: input(row, 'label').value, url: input(row, 'url').value, icon: input(row, 'icon').value,
      visible: input(row, 'visible').checked,
    })),
  };
  if (posts.children.length || published?.posts) {
    result.posts = [...posts.children].map(row => {
      const value = (key: keyof ProfilePost) => must(row.querySelector<HTMLInputElement | HTMLTextAreaElement>(
        `[data-post-field="${key}"]`)).value;
      return {
        source: row.getAttribute('data-kind') === 'notice' ? 'notice' : value('source'),
        title: value('title'), url: value('url'), image: value('image'), summary: value('summary'), date: value('date'),
      };
    });
  }
  // Opening a legacy profile with implicit defaults must not make it dirty.
  for (const key of switches) {
    if (!field(key, HTMLInputElement).checked || published?.[key] !== undefined) result[key] = field(key, HTMLInputElement).checked;
  }
  const mode = field('githubDigestMode', HTMLSelectElement).value;
  if (mode !== 'ab' && mode !== 'A' && mode !== 'B') throw new Error('Invalid mode');
  if (mode !== 'ab' || published?.githubDigestMode !== undefined) result.githubDigestMode = mode;
  return result;
}

function updateStatus() {
  const current = normalizeProfile(collectFields());
  editMessage = !published && JSON.stringify(collectFields()) === JSON.stringify(blankProfile) ? 'first'
    : published && JSON.stringify(current) === JSON.stringify(published) ? 'unchanged' : 'updated';
  refreshMessages();
}

function validateFields() {
  for (const input of editor.querySelectorAll('input')) {
    input.setCustomValidity('');
    if (input.required && !input.value.trim()) input.setCustomValidity(strings.required);
    else if (input.type === 'url' && input.value.trim() && !safeURL(input.value.trim())) {
      input.setCustomValidity(strings.https);
    }
  }
  for (const input of posts.querySelectorAll<HTMLInputElement>('[data-post-field="source"]')) {
    if (input.value.trim() === 'notice') input.setCustomValidity(strings.invalid);
  }
  const destinations = new Set<string | null>();
  for (const field of posts.querySelectorAll<HTMLInputElement>('[data-post-field="url"]')) {
    const url = safeURL(field.value.trim());
    if (url && destinations.has(url)) field.setCustomValidity(strings.duplicate);
    destinations.add(url);
  }
  return editor.reportValidity();
}

function renderPreview(captured: Profile) {
  const card = document.createElement('article');
  card.className = 'profile-card publication-surface';
  const identity = document.createElement('div');
  identity.className = 'identity';
  if (captured.image) {
    const image = new Image(112, 112);
    image.className = 'portrait';
    image.alt = '';
    image.src = captured.image;
    identity.append(image);
  }
  const identification = document.createElement('div');
  const name = document.createElement('h3');
  name.textContent = captured.name;
  identification.append(name);
  if (captured.bio) {
    const bio = document.createElement('p');
    bio.textContent = captured.bio;
    identification.append(bio);
  }
  identity.append(identification);
  card.append(identity);
  const links = captured.links.filter((link) => link.visible);
  if (links.length) {
    const items = document.createElement('ul');
    items.className = 'public-links';
    for (const link of links) {
      const item = document.createElement('li');
      const row = document.createElement('div');
      if (link.icon) {
        const image = new Image(24, 24);
        image.alt = '';
        image.src = link.icon;
        row.append(image);
      }
      const name = document.createElement('span');
      name.textContent = link.label;
      const destination = document.createElement('small');
      destination.className = 'link-url';
      destination.textContent = link.url;
      const arrow = document.createElement('span');
      arrow.className = 'outgoing-icon';
      arrow.setAttribute('aria-hidden', 'true');
      const text = document.createElement('span');
      text.append(name, destination);
      row.append(text, arrow);
      item.append(row);
      items.append(item);
    }
    card.append(items);
  } else {
    const text = document.createElement('p');
    text.className = 'muted';
    text.textContent = strings.noLinks;
    card.append(text);
  }
  const hidden = captured.timelineEnabled === false;
  if (!hidden) card.insertAdjacentHTML('beforeend', timeline(captured.posts ?? [], strings, 'A', true));
  get('feed-preview').textContent = hidden ? strings.timelineOff
    : captured.githubDigestEnabled === false ? strings.digestOff
    : [captured.githubAiEnabled === false ? strings.savedOnly : strings.digestOn,
      strings.digestModes[captured.githubDigestMode ?? 'ab']].join(' · ');
  preview.replaceChildren(card);
}

function handleMove(row: Element, target: Element, after: boolean) {
  if (row === target) return;
  if (after) target.after(row);
  else target.before(row);
  refreshRows();
  linkMessage = 'moved';
  updateStatus();
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function natural(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
function readResponse(value: unknown) {
  if (!object(value) || !natural(value['revision'])) throw new Error('Invalid revision');
  const raw = value['profile'];
  const profile = normalizeProfile(raw);
  if (raw === null ? value['revision'] !== 0 : !profile) throw new Error('Invalid profile');
  if (profile && JSON.stringify(profile) !== JSON.stringify(raw)) {
    // Do not silently rewrite saved link destinations during an unrelated edit.
    if (!object(raw) || !Array.isArray(raw['links'])) throw new Error('Invalid links');
    const links: unknown[] = raw['links'];
    for (const [index, link] of profile.links.entries()) {
      const original = links[index];
      if (!object(original) || original['url'] !== link.url) throw new Error('Unexpected link destination');
    }
  }
  const report = value['report'];
  if (report == null) return { revision: value['revision'], profile, report: null };
  if (!Array.isArray(report) || report.length > 2) throw new Error('Invalid report');
  const variants = new Set<string>();
  const metrics = report.map((row: unknown) => {
    if (!object(row)) throw new Error('Invalid row');
    const { variant, views, clicks } = row;
    if ((variant !== 'A' && variant !== 'B') || variants.has(variant) ||
      !natural(views) || !natural(clicks) || clicks > views) throw new Error('Invalid metrics');
    variants.add(variant);
    return { variant, views, clicks };
  });
  return { revision: value['revision'], profile, report: metrics };
}

async function loadProfile(recoverConflict = false) {
  if (loading) return;
  loading = true;
  retry.disabled = true;
  latest.disabled = true;
  loadMessage = 'loading';
  if (recoverConflict) publicationMessage = 'loading';
  refreshMessages();
  try {
    const response = await fetch('/profile/admin/api?report', { redirect: 'manual', signal: AbortSignal.timeout(12000) });
    if (response.status === 403 || response.type === 'opaqueredirect') {
      loadMessage = 'authError';
      if (recoverConflict) publicationMessage = 'authError';
      return;
    }
    if (!response.ok) throw new Error('Unable to load profile');
    const current = readResponse(await response.json());
    if (recoverConflict && (current.revision < revision ||
      (current.revision === revision && JSON.stringify(current.profile) !== JSON.stringify(published)))) {
      throw new Error('Stale recovery snapshot');
    }
    revision = current.revision;
    published = current.profile;
    setFields(published ?? blankProfile);
    const metrics = get('metrics');
    metrics.hidden = true;
    const report = current.report;
    if (report) {
      metrics.hidden = false;
      must(metrics.querySelector('p')).textContent = strings.metrics + ' · ' + ['A', 'B'].map(variant => {
        const { clicks, views } = report.find(row => row.variant === variant) ?? { clicks: 0, views: 0 };
        return variant + ' ' + views + ' / ' + clicks + ' (' + (views ? (100 * clicks / views).toFixed(1) + '%' : '—') + ')';
      }).join(' · ');
    }
    editor.hidden = false;
    get('load-state').hidden = true;
    if (recoverConflict) dialog.close();
    conflicted = false;
    updateStatus();
    if (recoverConflict) formField('name').focus();
  } catch {
    loadMessage = 'loadError';
    if (recoverConflict) publicationMessage = 'loadError';
  } finally {
    loading = false;
    retry.hidden = !['loadError', 'authError'].includes(loadMessage);
    retry.disabled = false;
    latest.disabled = false;
    refreshMessages();
  }
}

async function publish() {
  if (!captured || saving || conflicted || unchangedPreview) return;
  saving = true;
  confirm.setAttribute('aria-disabled', 'true');
  close.setAttribute('aria-disabled', 'true');
  dialog.setAttribute('aria-busy', 'true');
  publicationMessage = 'publishing';
  refreshMessages();
  try {
    const response = await fetch('/profile/admin/api', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision, profile: captured }),
      redirect: 'manual',
      signal: AbortSignal.timeout(12000),
    });
    if (response.status === 409) {
      publicationMessage = 'conflict';
      conflicted = true;
      latest.hidden = false;
      latest.focus();
      return;
    }
    if (response.status === 403 || response.type === 'opaqueredirect') {
      publicationMessage = 'authError';
      return;
    }
    if (!response.ok) throw new Error('Unable to publish');
    const current = readResponse(await response.json());
    if (!current.profile || current.revision !== revision + 1 ||
      JSON.stringify(current.profile) !== JSON.stringify(captured)) throw new Error('Publication not confirmed');
    revision = current.revision;
    published = current.profile;
    setFields(published);
    editMessage = 'published';
    dialog.close();
  } catch {
    publicationMessage = 'saveError';
  } finally {
    saving = false;
    confirm.setAttribute('aria-disabled', String(conflicted));
    close.removeAttribute('aria-disabled');
    dialog.removeAttribute('aria-busy');
    refreshMessages();
  }
}

editor.addEventListener('input', (event) => {
  if (!(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement)) return;
  event.target.setCustomValidity('');
  if (event.target.name === 'label') refreshRows();
  updateStatus();
});
editor.noValidate = true;
editor.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!validateFields()) return;
  captured = normalizeProfile(collectFields());
  if (!captured) {
    editMessage = 'invalid';
    refreshMessages();
    return;
  }
  unchangedPreview = Boolean(published && JSON.stringify(captured) === JSON.stringify(published));
  renderPreview(captured);
  latest.hidden = !conflicted;
  confirm.setAttribute('aria-disabled', String(conflicted || unchangedPreview));
  publicationMessage = conflicted ? 'conflict' : unchangedPreview ? 'unchanged' : '';
  refreshMessages();
  dialog.showModal();
});

add.addEventListener('click', () => {
  if (list.children.length >= limits.links) return;
  const row = makeRow();
  list.append(row);
  refreshRows();
  input(row, 'label').focus();
  updateStatus();
});

list.addEventListener('click', (event) => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest<HTMLButtonElement>('button[data-action]');
  if (!button) return;
  const row = must(button.closest('li'));
  const { action } = button.dataset;
  if (action === 'remove') {
    const focusRow = row.nextElementSibling ?? row.previousElementSibling;
    removed = { row, index: [...list.children].indexOf(row) };
    row.remove();
    refreshRows();
    (focusRow?.querySelector<HTMLInputElement>('[name="label"]') ?? add).focus();
    linkMessage = 'removed';
    updateStatus();
  } else if (action === 'up' || action === 'down') {
    const down = action === 'down';
    const target = down ? row.nextElementSibling : row.previousElementSibling;
    if (!target) return;
    handleMove(row, target, down);
    (button.disabled ? must(row.querySelector<HTMLButtonElement>(`[data-action="${down ? 'up' : 'down'}"]`)) : button).focus();
  }
});

undo.addEventListener('click', () => {
  if (!removed) return;
  const { row, index } = removed;
  list.insertBefore(row, list.children[index] ?? null);
  removed = null;
  linkMessage = '';
  refreshRows();
  input(row, 'label').focus();
  updateStatus();
});

function targetDuringDrag() {
  if (!drag) return;
  const target = document.elementFromPoint(drag.x, drag.y)?.closest('#link-editor > li');
  if (drag.target === target) return;
  drag.target?.classList.remove('drop-target');
  drag.target = target && target !== drag.row ? target : null;
  drag.target?.classList.add('drop-target');
}

function scrollDuringDrag() {
  if (!drag) return;
  const delta = drag.y < 72 ? -14 : drag.y > window.innerHeight - 72 ? 14 : 0;
  if (delta) {
    window.scrollBy(0, delta);
    targetDuringDrag();
  }
  dragFrame = requestAnimationFrame(scrollDuringDrag);
}

list.addEventListener('pointerdown', (event) => {
  if (!(event.target instanceof Element)) return;
  const handle = event.target.closest('[data-action="drag"]');
  if (!handle || drag || event.button !== 0) return;
  event.preventDefault();
  handle.setPointerCapture(event.pointerId);
  drag = { id: event.pointerId, row: must(handle.closest('li')), x: event.clientX, y: event.clientY, target: null };
  drag.row.classList.add('dragging');
  dragFrame = requestAnimationFrame(scrollDuringDrag);
});
list.addEventListener('pointermove', (event) => {
  if (drag?.id !== event.pointerId) return;
  drag.x = event.clientX;
  drag.y = event.clientY;
  targetDuringDrag();
});
function endDrag(event: PointerEvent) {
  if (drag?.id !== event.pointerId) return;
  cancelAnimationFrame(dragFrame);
  const { row, target } = drag;
  drag = null;
  row.classList.remove('dragging');
  target?.classList.remove('drop-target');
  if (event.type !== 'pointerup' || !target) return;
  const after = Boolean(row.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING);
  handleMove(row, target, after);
}
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) list.addEventListener(event, endDrag);

confirm.addEventListener('click', publish);
close.addEventListener('click', () => { if (!saving && !loading) dialog.close(); });
dialog.addEventListener('cancel', (event) => { if (saving || loading) event.preventDefault(); });
retry.addEventListener('click', () => loadProfile());
latest.addEventListener('click', () => loadProfile(true));
window.addEventListener('beforeunload', (event) => {
  if (editMessage !== 'updated') return;
  event.preventDefault();
  event.returnValue = true;
});

loadProfile();
