export const profileURL = 'https://snkisk.com/profile';
export const limits = { name: 64, bio: 160, label: 80, url: 2048, links: 30, posts: 24 };
export const blankProfile = {
  name: '',
  bio: '',
  image: 'https://images.snkisk.com/c9ddd63c-f369-4cec-97cb-7a880ae116c4.jpg',
  links: [],
};

export function safeURL(value) {
  if (typeof value !== 'string' || value.length > limits.url || !/^https:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.href.length > limits.url) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function normalizeProfile(value) {
  if (!value || typeof value !== 'object' || typeof value.name !== 'string'
    || typeof value.bio !== 'string' || typeof value.image !== 'string'
    || !Array.isArray(value.links) || value.links.length > limits.links) return null;
  const name = value.name.trim();
  const bio = value.bio.trim();
  const image = value.image.trim();
  if (!name || name.length > limits.name || bio.length > limits.bio || /[\r\n]/.test(bio)
    || (image && !safeURL(image))) return null;
  const links = [];
  for (const item of value.links) {
    if (!item || typeof item.label !== 'string' || typeof item.url !== 'string'
      || typeof item.icon !== 'string' || typeof item.visible !== 'boolean') return null;
    const label = item.label.trim();
    const url = safeURL(item.url.trim());
    const icon = item.icon.trim();
    if (!label || label.length > limits.label || !url || (icon && !safeURL(icon))) return null;
    links.push({ label, url, icon: icon ? safeURL(icon) : '', visible: item.visible });
  }
  const profile = { name, bio, image: image ? safeURL(image) : '', links };
  if (value.posts !== undefined) {
    if (!Array.isArray(value.posts) || value.posts.length > limits.posts) return null;
    const posts = value.posts.map(normalizePost);
    if (posts.includes(null)) return null;
    const urls = posts.map(item => item.url).filter(Boolean);
    if (new Set(urls).size !== urls.length) return null;
    profile.posts = posts;
  }
  for (const key of ['timelineEnabled', 'githubDigestEnabled', 'githubAiEnabled']) {
    if (value[key] === undefined) continue;
    if (typeof value[key] !== 'boolean') return null;
    profile[key] = value[key];
  }
  if (value.githubDigestMode !== undefined) {
    if (!['ab', 'A', 'B'].includes(value.githubDigestMode)) return null;
    profile.githubDigestMode = value.githubDigestMode;
  }
  return profile;
}

// The editor and public date headings both use Japan Standard Time.
export function japanMinute(timestamp) {
  return new Date(timestamp + 9 * 3600000).toISOString().slice(0, 16);
}

export function normalizePost(item) {
  if (!item || !['source', 'title', 'summary', 'url', 'image', 'date'].every(key => typeof item[key] === 'string')) return null;
  const source = item.source.trim();
  const title = item.title.trim();
  const summary = item.summary.trim();
  const url = safeURL(item.url.trim());
  const image = item.image.trim();
  const date = item.date;
  const time = Date.parse(date + ':00+09:00');
  if (!source || source.length > 32 || !title || title.length > 120 || summary.length > 300
    || (!url && (source !== 'notice' || item.url.trim())) || (image && !safeURL(image)) || !/^[1-9]\d{3}-\d\d-\d\dT\d\d:\d\d$/.test(date)
    || !Number.isFinite(time) || japanMinute(time) !== date) return null;
  return { source, title, summary, url: url || '', image: image ? safeURL(image) : '', date };
}
