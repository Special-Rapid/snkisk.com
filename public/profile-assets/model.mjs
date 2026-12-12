export const profileURL = 'https://snkisk.com/profile';
export const limits = { name: 64, bio: 160, label: 80, url: 2048, links: 30 };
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
  return { name, bio, image: image ? safeURL(image) : '', links };
}
