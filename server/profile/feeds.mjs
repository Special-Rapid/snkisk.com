import { japanMinute, normalizePost } from '../../public/profile-assets/model.mjs';

const note = 'https://note.com/sinkaisoku_';
const maxBytes = 768 * 1024;

// Only fixed public feeds are fetched. Never follow a URL supplied by a post.
async function readFeed(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'snkisk.com-profile' },
    redirect: 'manual', signal: AbortSignal.timeout(1800),
    cf: { cacheEverything: true, cacheTtlByStatus: { '200': 900, '400-599': -1 } },
  });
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

function plain(text) {
  return text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/<[^>]*>/g, ' ')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ').trim();
}

export function notePosts(xml) {
  return xml.split('<item>').slice(1, 9).map(part => {
    const item = part.split('</item>')[0];
    const field = tag => plain(item.split('<' + tag + '>')[1]?.split('</' + tag + '>')[0] ?? '');
    const time = Date.parse(field('pubDate'));
    const url = field('link');
    if (!Number.isFinite(time) || !url.startsWith(note + '/n/')) return null;
    const image = field('media:thumbnail') || plain(item.match(/<media:thumbnail\s+url="([^"]+)"/)?.[1] ?? '');
    return normalizePost({
      source: 'note', date: japanMinute(time), url, title: field('title').slice(0, 120),
      summary: field('description').slice(0, 100),
      image: /^https:\/\/assets\.st-note\.com\//.test(image) ? image : '',
    });
  }).filter(Boolean);
}

export async function automaticPosts(links) {
  const urls = new Set(links.filter(link => link.visible).map(link => link.url.replace(/\/$/, '')));
  const jobs = [];
  if (urls.has(note)) jobs.push(readFeed(note + '/rss').then(notePosts));
  const results = await Promise.allSettled(jobs);
  return results.flatMap(result => result.status === 'fulfilled' ? result.value : []);
}

export async function digestPosts(db, links) {
  if (!links.some(link => link.visible && /^https:\/\/github\.com\/Special-Rapid\/?$/i.test(link.url))) return [];
  const rows = await db.prepare('SELECT day, document FROM profile_digests WHERE document IS NOT NULL ORDER BY day DESC LIMIT 7').all();
  return rows.results.flatMap(({ day, document }) => {
    const { title, summary, repos } = JSON.parse(document);
    if (!repos.length || !repos.every(r => /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/(commit|issues|pull)\/[a-f0-9]+$/.test(r.url))) return [];
    const post = normalizePost({ source: 'GitHub', date: day + 'T23:59', title, summary, url: repos[0].url, image: '' });
    return post ? [{ ...post, repos }] : [];
  });
}
