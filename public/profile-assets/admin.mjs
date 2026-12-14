import { timeline } from './timeline.mjs';
import { japanMinute, blankProfile, limits, normalizeProfile, safeURL } from './model.mjs';
import { copy } from './copy.mjs';

const get = (id) => document.getElementById(id);
const editor = get('editor');
const list = get('link-editor');
const add = get('add-link');
const undo = get('undo-remove');
const dialog = get('publication');
const preview = get('preview-card');
const confirm = get('confirm-publish');
const close = get('close-preview');
const latest = get('load-latest');
const retry = get('retry-load');

const strings = copy[document.documentElement.lang];
let revision = 0;
let published = null;
let captured = null;
let removed = null;
let drag = null;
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
  get('load-status').textContent = strings[loadMessage] ?? '';
  get('edit-status').textContent = strings[editMessage] ?? '';
  get('publication-status').textContent = strings[publicationMessage] ?? '';
  get('link-feedback').textContent = strings[linkMessage] ?? '';
  confirm.querySelector('span').textContent = strings[saving ? 'publishing' : 'publish'];
  latest.querySelector('span').textContent = strings[loading ? 'loading' : 'latest'];
}

function rowName(row, index) {
  return `${index + 1}. ${row.querySelector('[name="label"]').value.trim() || strings.untitled}`;
}

function refreshRows() {
  const rows = [...list.children];
  get('empty-links').hidden = rows.length > 0;
  get('link-limit').hidden = rows.length < limits.links;
  add.disabled = rows.length >= limits.links;
  undo.hidden = !removed || add.disabled;
  rows.forEach((row, index) => {
    const name = rowName(row, index);
    row.querySelector('legend').textContent = name;
    for (const field of row.querySelectorAll('[data-field-label]')) {
      field.textContent = strings[field.dataset.fieldLabel];
    }
    for (const button of row.querySelectorAll('button')) {
      button.setAttribute('aria-label', `${strings[button.dataset.action]} · ${name}`);
      button.title = strings[button.dataset.action];
    }
    row.querySelector('[data-action="up"]').disabled = index === 0;
    row.querySelector('[data-action="down"]').disabled = index === rows.length - 1;
  });
}

function makeRow(link = { label: '', url: '', icon: '', visible: true }) {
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
  for (const name of ['label', 'url', 'icon']) row.querySelector(`[name="${name}"]`).value = link[name];
  row.querySelector('[name="visible"]').checked = link.visible;
  return row;
}

const posts = get('post-fields');
const switches = ['timelineEnabled', 'githubDigestEnabled', 'githubAiEnabled'];

function syncPosts() {
  const full = posts.children.length >= limits.posts;
  get('add-notice').disabled = get('add-post').disabled = full;
  get('post-limit').hidden = !full;
  [...posts.children].forEach((row, i) => {
    const kind = row.dataset.kind === 'notice' ? strings.notice : strings.post;
    row.querySelector('legend').textContent = kind + ' ' + (i + 1);
  });
}

function postFields(post) {
  const notice = post.source === 'notice';
  const row = document.createElement('fieldset');
  row.className = 'link-row link-fields';
  row.dataset.kind = notice ? 'notice' : 'link';
  row.append(document.createElement('legend'));
  function field(name, label, type, max, required = true) {
    const wrapper = document.createElement('label');
    const input = document.createElement(type === 'textarea' ? 'textarea' : 'input');
    if (type !== 'textarea') input.type = type;
    input.dataset.postField = name;
    input.value = post[name] ?? '';
    input.required = required;
    if (max) input.maxLength = max;
    wrapper.append(strings[label], input);
    row.append(wrapper);
  }
  if (!notice) field('source', 'source', 'text', 32);
  field('title', 'title', 'text', 120);
  field('date', 'date', 'datetime-local');
  field('url', notice ? 'optionalUrl' : 'destination', 'url', limits.url, !notice);
  field('summary', 'summary', 'textarea', 300, false);
  field('image', 'cover', 'url', limits.url, false);
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = strings.remove;
  remove.addEventListener('click', () => {
    const focus = row.nextElementSibling ?? row.previousElementSibling;
    row.remove();
    syncPosts();
    updateStatus();
    (focus?.querySelector('input') ?? get('add-notice')).focus();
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
    row.querySelector('input').focus();
  });
}

function setFields(profile) {
  for (const key of switches) get(key).checked = profile[key] !== false;
  get('githubDigestMode').value = profile.githubDigestMode ?? 'ab';
  posts.replaceChildren(...(profile.posts ?? []).map(postFields));
  syncPosts();
  for (const name of ['name', 'bio', 'image']) editor.elements[name].value = profile[name];
  list.replaceChildren(...profile.links.map(makeRow));
  removed = null;
  linkMessage = '';
  refreshRows();
}

function collectFields() {
  const fields = Object.fromEntries(['name', 'bio', 'image'].map((name) => [name, editor.elements[name].value]));
  const links = [...list.children].map((row) => {
    const fields = Object.fromEntries(['label', 'url', 'icon'].map((name) => [name, row.querySelector(`[name="${name}"]`).value]));
    return { ...fields, visible: row.querySelector('[name="visible"]').checked };
  });
  const result = { ...fields, links };
  if (posts.children.length || published?.posts) {
    result.posts = [...posts.children].map(row => ({
      source: 'notice',
      ...Object.fromEntries([...row.querySelectorAll('[data-post-field]')].map(input => [input.dataset.postField, input.value])),
    }));
  }
  // Opening a legacy profile with implicit defaults must not make it dirty.
  for (const key of switches) {
    if (!get(key).checked || published?.[key] !== undefined) result[key] = get(key).checked;
  }
  const mode = get('githubDigestMode').value;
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
  for (const input of posts.querySelectorAll('[data-post-field="source"]')) {
    if (input.value.trim() === 'notice') input.setCustomValidity(strings.invalid);
  }
  const destinations = new Set();
  for (const field of posts.querySelectorAll('[data-post-field="url"]')) {
    const url = safeURL(field.value.trim());
    if (url && destinations.has(url)) field.setCustomValidity(strings.duplicate);
    destinations.add(url);
  }
  return editor.reportValidity();
}

function renderPreview() {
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

function handleMove(row, target, after) {
  if (row === target) return;
  if (after) target.after(row);
  else target.before(row);
  refreshRows();
  linkMessage = 'moved';
  updateStatus();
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
    const current = await response.json();
    revision = current.revision;
    published = current.profile;
    setFields(published ?? blankProfile);
    if (current.report) {
      const metrics = get('metrics');
      metrics.hidden = false;
      metrics.querySelector('p').textContent = strings.metrics + ' · ' + ['A', 'B'].map(variant => {
        const { clicks, views } = current.report.find(row => row.variant === variant) ?? { clicks: 0, views: 0 };
        return variant + ' ' + views + ' / ' + clicks + ' (' + (views ? (100 * clicks / views).toFixed(1) + '%' : '—') + ')';
      }).join(' · ');
    }
    editor.hidden = false;
    get('load-state').hidden = true;
    if (recoverConflict) dialog.close();
    conflicted = false;
    updateStatus();
    if (recoverConflict) editor.elements.name.focus();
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
  if (saving || conflicted || unchangedPreview) return;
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
    const current = await response.json();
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
  event.target.setCustomValidity?.('');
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
  renderPreview();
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
  row.querySelector('[name="label"]').focus();
  updateStatus();
});

list.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const row = button.closest('li');
  const { action } = button.dataset;
  if (action === 'remove') {
    const focusRow = row.nextElementSibling ?? row.previousElementSibling;
    removed = { row, index: [...list.children].indexOf(row) };
    row.remove();
    refreshRows();
    (focusRow?.querySelector('[name="label"]') ?? add).focus();
    linkMessage = 'removed';
    updateStatus();
  } else if (action === 'up' || action === 'down') {
    const down = action === 'down';
    const target = down ? row.nextElementSibling : row.previousElementSibling;
    if (!target) return;
    handleMove(row, target, down);
    (button.disabled ? row.querySelector(`[data-action="${down ? 'up' : 'down'}"]`) : button).focus();
  }
});

undo.addEventListener('click', () => {
  if (!removed) return;
  const { row, index } = removed;
  list.insertBefore(row, list.children[index] ?? null);
  removed = null;
  linkMessage = '';
  refreshRows();
  row.querySelector('[name="label"]').focus();
  updateStatus();
});

function targetDuringDrag() {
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
  const handle = event.target.closest('[data-action="drag"]');
  if (!handle || drag || event.button !== 0) return;
  event.preventDefault();
  handle.setPointerCapture(event.pointerId);
  drag = { id: event.pointerId, row: handle.closest('li'), x: event.clientX, y: event.clientY, target: null };
  drag.row.classList.add('dragging');
  dragFrame = requestAnimationFrame(scrollDuringDrag);
});
list.addEventListener('pointermove', (event) => {
  if (drag?.id !== event.pointerId) return;
  drag.x = event.clientX;
  drag.y = event.clientY;
  targetDuringDrag();
});
function endDrag(event) {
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
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) list.addEventListener(event, endDrag);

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
