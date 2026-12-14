export interface ProfileLink {
  label: string;
  url: string;
  icon: string;
  visible: boolean;
}
export interface ProfilePost {
  source: string;
  title: string;
  summary: string;
  url: string;
  image: string;
  date: string;
}
export interface Profile {
  name: string;
  bio: string;
  image: string;
  links: ProfileLink[];
  posts?: ProfilePost[];
  timelineEnabled?: boolean;
  githubDigestEnabled?: boolean;
  githubAiEnabled?: boolean;
  githubDigestMode?: 'ab' | 'A' | 'B';
}

export const profileURL = 'https://snkisk.com/profile';
export const limits = { name: 64, bio: 160, label: 80, url: 2048, links: 30, posts: 24 };
export const blankProfile: Profile = {
  name: '',
  bio: '',
  image: 'https://images.snkisk.com/c9ddd63c-f369-4cec-97cb-7a880ae116c4.jpg',
  links: [],
};

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function safeURL(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > limits.url || !/^https:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.href.length > limits.url) return null;
    return url.href;
  } catch {
    return null;
  }
}

function optionalImage(value: string): string | null {
  const input = value.trim();
  return input ? safeURL(input) : '';
}

export function normalizeProfile(value: unknown): Profile | null {
  if (!record(value)) return null;
  const { name: rawName, bio: rawBio, image: rawImage, links: rawLinks, posts: rawPosts, githubDigestMode } = value;
  if (typeof rawName !== 'string' || typeof rawBio !== 'string' || typeof rawImage !== 'string'
    || !Array.isArray(rawLinks) || rawLinks.length > limits.links) return null;
  const name = rawName.trim();
  const bio = rawBio.trim();
  const image = optionalImage(rawImage);
  if (!name || name.length > limits.name || bio.length > limits.bio || /[\r\n]/.test(bio) || image === null) return null;
  const links: ProfileLink[] = [];
  for (const item of rawLinks) {
    if (!record(item)) return null;
    const { label: rawLabel, url: rawURL, icon: rawIcon, visible } = item;
    if (typeof rawLabel !== 'string' || typeof rawURL !== 'string'
      || typeof rawIcon !== 'string' || typeof visible !== 'boolean') return null;
    const label = rawLabel.trim();
    const url = safeURL(rawURL.trim());
    const icon = optionalImage(rawIcon);
    if (!label || label.length > limits.label || !url || icon === null) return null;
    links.push({ label, url, icon, visible });
  }
  const profile: Profile = { name, bio, image, links };
  if (rawPosts !== undefined) {
    if (!Array.isArray(rawPosts) || rawPosts.length > limits.posts) return null;
    const posts: ProfilePost[] = [];
    const urls = new Set<string>();
    for (const input of rawPosts) {
      const post = normalizePost(input);
      if (!post || urls.has(post.url)) return null;
      if (post.url) urls.add(post.url);
      posts.push(post);
    }
    profile.posts = posts;
  }
  for (const key of ['timelineEnabled', 'githubDigestEnabled', 'githubAiEnabled'] as const) {
    const flag = value[key];
    if (flag === undefined) continue;
    if (typeof flag !== 'boolean') return null;
    profile[key] = flag;
  }
  if (githubDigestMode !== undefined) {
    if (githubDigestMode !== 'ab' && githubDigestMode !== 'A' && githubDigestMode !== 'B') return null;
    profile.githubDigestMode = githubDigestMode;
  }
  return profile;
}

// The editor and public date headings both use Japan Standard Time.
export function japanMinute(timestamp: number): string {
  return new Date(timestamp + 9 * 3600000).toISOString().slice(0, 16);
}

export function normalizePost(item: unknown): ProfilePost | null {
  if (!record(item)) return null;
  const { source: rawSource, title: rawTitle, summary: rawSummary, url: rawURL, image: rawImage, date } = item;
  if (typeof rawSource !== 'string' || typeof rawTitle !== 'string' || typeof rawSummary !== 'string'
    || typeof rawURL !== 'string' || typeof rawImage !== 'string' || typeof date !== 'string') return null;
  const source = rawSource.trim();
  const title = rawTitle.trim();
  const summary = rawSummary.trim();
  const url = safeURL(rawURL.trim());
  const image = optionalImage(rawImage);
  const time = Date.parse(date + ':00+09:00');
  if (!source || source.length > 32 || !title || title.length > 120 || summary.length > 300
    || (!url && (source !== 'notice' || rawURL.trim())) || image === null || !/^[1-9]\d{3}-\d\d-\d\dT\d\d:\d\d$/.test(date)
    || !Number.isFinite(time) || japanMinute(time) !== date) return null;
  return { source, title, summary, url: url || '', image, date };
}
