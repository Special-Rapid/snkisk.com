import { natural, object, type Environment } from './bindings.mts';
import type { Post } from '../../shared/profile/timeline.mts';
import { automaticPosts, digestPosts } from './feeds.mts';
import { assignment, record, totals } from './experiment.mts';
import { resolveLocale } from '../../shared/profile/copy.mts';
import { normalizeProfile } from '../../shared/profile/model.mts';
import { isAdministrator } from './auth.mts';
import { publishSnapshot, readSnapshot } from './storage.mts';
import { renderEditor, renderPublic } from './view.mts';

const responseHeaders = {
  'Cache-Control': 'private, no-store',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https: data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
};

const maxRequestBytes = 448 * 1024;

function reply(request: Request, body: string, status: number, type: string, moreHeaders: Record<string, string> = {}) {
  return new Response(request.method === 'HEAD' ? null : body, {
    status,
    headers: { ...responseHeaders, 'Content-Type': type, ...moreHeaders },
  });
}

async function readPublication(request: Request): Promise<unknown> {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxRequestBytes) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    const value: unknown = JSON.parse(text + decoder.decode());
    return value;
  } catch {
    await reader.cancel().catch(() => {});
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function onProfile({ request, env }: { request: Request; env: Environment }) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/$/, '');
  const api = path === '/profile/admin/api';
  const method = request.method;
  const json = (value: unknown, status = 200, headers?: Record<string, string>) => reply(request, JSON.stringify(value), status, 'application/json; charset=utf-8', headers);
  const plain = (text: string, status: number, headers?: Record<string, string>) => reply(request, text, status, 'text/plain; charset=utf-8', headers);
  const html = (text: string, status = 200) => reply(request, text, status, 'text/html; charset=utf-8', { Vary: 'Accept-Language' });
  const locale = resolveLocale(request.headers.get('Accept-Language')?.split(',')[0]?.split(';')[0]?.trim());
  const measure = /^\/profile\/measure\/(view|click)$/.exec(path);
  if (measure?.[1]) {
    if (method !== 'POST' || request.headers.get('Origin') !== url.origin) return plain('', 403);
    try {
      const saved = await record(env.PROFILE_DB, request.headers.get('X-Profile-View') ?? '', measure[1]);
      return plain('', saved ? 200 : 400);
    } catch { return plain('', 503); }
  }
  if (path === '/profile') {
    if (method !== 'GET' && method !== 'HEAD') return plain('Method not allowed', 405, { Allow: 'GET, HEAD' });
    try {
      const { profile } = await readSnapshot(env.PROFILE_DB);
      if (!profile || method === 'HEAD' || profile.timelineEnabled === false) return html(renderPublic(locale, profile));
      const [notes, digests] = await Promise.all([
        automaticPosts(profile.links).catch(() => []),
        profile.githubDigestEnabled === false ? [] : digestPosts(env.PROFILE_DB, profile.links).catch(() => []),
      ]);
      const posts: Post[] = [...(profile.posts ?? [])];
      for (const item of [...notes, ...digests]) {
        if (!posts.some(post => post.url === item.url)) posts.push(item);
      }
      const experiment = posts.some(post => post.repos) ? await assignment(env.PROFILE_DB, profile.githubDigestMode).catch(() => ({})) : {};
      return html(renderPublic(locale, profile, undefined, posts, experiment));
    } catch {
      return html(renderPublic(locale, null, 'unavailable'), 503);
    }
  }

  if (path !== '/profile/admin' && !api) return plain('Not found', 404);
  if (!await isAdministrator(request, env)) {
    return api ? json({ error: 'unauthorized' }, 403) : plain('Open the authorized profile editor to sign in.', 403);
  }
  if (!api) {
    if (method !== 'GET' && method !== 'HEAD') return plain('Method not allowed', 405, { Allow: 'GET, HEAD' });
    return html(renderEditor(locale));
  }

  if (method !== 'GET' && method !== 'PUT') return json({ error: 'method' }, 405, { Allow: 'GET, PUT' });
  try {
    if (method === 'GET') {
      const snapshot = await readSnapshot(env.PROFILE_DB);
      if (url.searchParams.has('report')) {
        return json({ ...snapshot, report: await totals(env.PROFILE_DB).catch(() => null) });
      }
      return json(snapshot);
    }
    if (request.headers.get('Origin') !== url.origin) return json({ error: 'origin' }, 403);
    if (request.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
      return json({ error: 'content-type' }, 415);
    }
    const publication = await readPublication(request);
    if (!object(publication)) return json({ error: 'validation' }, 400);
    const expected = publication['revision'];
    const profile = normalizeProfile(publication['profile']);
    if (!natural(expected) || expected >= Number.MAX_SAFE_INTEGER || !profile) {
      return json({ error: 'validation' }, 400);
    }
    const revision = await publishSnapshot(env.PROFILE_DB, expected, profile);
    return revision === null ? json({ error: 'conflict' }, 409) : json({ revision, profile });
  } catch {
    return json({ error: 'unavailable' }, 503);
  }
}
