import { array, object, rows, type Database } from './bindings.mts';
import type { Post, Repository } from '../../shared/profile/timeline.mts';
import type { ProfileLink, ProfilePost } from '../../shared/profile/model.mts';
import { japanMinute, normalizePost } from '../../shared/profile/model.mts';

const note = 'https://note.com/sinkaisoku_';
const maxBytes = 768 * 1024;

// Only fixed public feeds are fetched. Never follow a URL supplied by a post.
async function readFeed(url: string) {
  const init: RequestInit & { cf: { cacheEverything: boolean; cacheTtlByStatus: Record<string, number> } } = {
    headers: { 'User-Agent': 'snkisk.com-profile' },
    redirect: 'manual', signal: AbortSignal.timeout(1800),
    cf: { cacheEverything: true, cacheTtlByStatus: { '200': 900, '400-599': -1 } },
  };
  const response = await fetch(url, init);
  if (!response.ok || !response.body) throw new Error('Feed unavailable');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error('Feed too large');
    }
    text += decoder.decode(value, { stream: true });
  }
}

function plain(text: string) {
  return text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/<[^>]*>/g, ' ')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}

export function notePosts(xml: string) {
  return xml.split('<item>').slice(1, 9).map(part => {
    if (!part.includes('</item>')) return null;
    const item = part.slice(0, part.indexOf('</item>'));
    const field = (tag: string) => plain(item.split('<' + tag + '>')[1]?.split('</' + tag + '>')[0] ?? '');
    const time = Date.parse(field('pubDate'));
    const url = field('link');
    if (!Number.isFinite(time) || Math.abs(time + 9 * 3600000) > 8640000000000000 || !url.startsWith(note + '/n/') || !/^[a-z0-9_-]+$/i.test(url.slice(note.length + 3))) return null;
    const image = field('media:thumbnail') || plain(item.match(/<media:thumbnail\s+url="([^"]+)"/)?.[1] ?? '');
    return normalizePost({
      source: 'note', date: japanMinute(time), url, title: field('title').slice(0, 120),
      summary: field('description').slice(0, 100),
      image: /^https:\/\/assets\.st-note\.com\//.test(image) ? image : '',
    });
  }).filter(post => post !== null);
}

export async function automaticPosts(links: readonly ProfileLink[]) {
  const urls = new Set(links.filter(link => link.visible).map(link => link.url.replace(/\/$/, '')));
  const jobs: Promise<ProfilePost[]>[] = [];
  if (urls.has(note)) jobs.push(readFeed(note + '/rss').then(notePosts));
  const results = await Promise.allSettled(jobs);
  return results.flatMap(result => result.status === 'fulfilled' ? result.value : []);
}

export async function digestPosts(db: Database, links: readonly ProfileLink[]): Promise<Post[]> {
  if (!links.some(link => link.visible && /^https:\/\/github\.com\/Special-Rapid\/?$/i.test(link.url))) return [];
  const result = await db.prepare('SELECT day, document FROM profile_digests WHERE document IS NOT NULL ORDER BY day DESC LIMIT 7').all();
  return rows(result).flatMap(row => {
    if (!object(row) || typeof row['day'] !== 'string' || typeof row['document'] !== 'string') return [];
    let data: unknown;
    try { data = JSON.parse(row['document']); } catch { return []; }
    if (!object(data) || !array(data['repos'])) return [];
    const repos: Repository[] = [];
    for (const item of data['repos']) {
      if (!object(item)) return [];
      const { repo, detail, url } = item;
      if (typeof repo !== 'string' || typeof detail !== 'string' || typeof url !== 'string') return [];
      const path = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(?:commit\/[a-f0-9]+|(?:issues|pull)\/\d+)$/.exec(url);
      if (path?.[1] !== repo || repo.split('/').some(name => name === '.' || name === '..')) return [];
      repos.push({ repo, detail, url });
    }
    const first = repos[0];
    if (!first) return [];
    const post = normalizePost({ source: 'GitHub', date: row['day'] + 'T23:59', title: data['title'],
      summary: data['summary'], url: first.url, image: '' });
    return post ? [{ ...post, repos }] : [];
  });
}
