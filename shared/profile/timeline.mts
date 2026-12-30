import type { ProfilePost } from './model.mts';
import type { copy } from './copy.mts';

export interface Repository { repo: string; detail: string; url: string }
export type Post = ProfilePost & { repos?: Repository[] };

const escape = (text: unknown) => String(text).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

const sourceIcons = new Map([
  ['note', '<path d="M6 2h9l5 5v15H4V2zm9 0v6h5"/>'],
  ['x', '<path d="M3 3h5l13 18h-5zM3 21l7.5-8.5M14 9l7-6"/>'],
  ['instagram', '<rect x="2" y="2" width="20" height="20" rx="6"/><circle cx="12" cy="12" r="5"/><circle cx="18" cy="6" r=".6"/>'],
  ['facebook', '<path d="M14 22V13h3l.5-4H14V7q0-2 2-2h2V2h-3q-5 0-5 5v2H7v4h3v9"/>'],
]);

function sourceIcon(source: string) {
  const icon = sourceIcons.get(source.toLowerCase());
  return icon ? `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round">${icon}</svg>` : '';
}

function repositoryLabel({ repo, detail }: Repository) {
  const name = repo.replace(/^Special-Rapid\//i, '');
  for (const prefix of [repo, name]) {
    if (!detail.startsWith(prefix)) continue;
    const match = detail.slice(prefix.length).match(/^\s*[:：]\s*(.+)$/u);
    if (match) return [name, match[1]];
  }
  return [name, detail];
}

export function timeline(posts: readonly Post[], t: typeof copy[keyof typeof copy], variant: 'A' | 'B' = 'A', preview = false) {
  if (!posts.length) return '';
  const name = (source: string) => source === 'notice' ? t.notice : source;
  const sources = [...new Set(posts.map(item => item.source))].sort((a,b) => a.localeCompare(b, t.locale));
  const days = new Map<string, Post[]>();
  for (const post of [...posts].sort((a,b) => b.date.localeCompare(a.date))) {
    const day = post.date.slice(0,10);
    const group = days.get(day) ?? [];
    group.push(post);
    days.set(day, group);
  }
  const link = (url: string, content: string) => !url || preview ? `<div class="post-body">${content}</div>` :
    `<a class="post-body" href="${escape(url)}" target="_blank" rel="noopener noreferrer" title="${escape(t.newTab)}">${content}<span class="outgoing-icon" aria-hidden="true"></span></a>`;
  function article(post: Post) {
    const digest = post.repos;
    const expanded = digest && variant === 'B';
    const media = expanded ? '' : digest ? '<div class="activity-art" aria-hidden="true"></div>'
      : post.image ? `<img src="${escape(post.image)}" alt="" loading="lazy">` : '';
    const text = `<div class="post-copy"><div class="byline"><strong>${sourceIcon(post.source)}${escape(name(post.source))}</strong>
      <time datetime="${post.date}:00+09:00">${post.date.slice(11)}</time>${digest ? `<small>${t.ai}</small>` : ''}</div>
      <h4>${escape(post.title)}</h4>${post.summary ? `<p>${escape(post.summary)}</p>` : ''}
      ${digest && !expanded ? `<small>${t.projects} ${digest.length}</small>` : ''}</div>`;
    const rows = expanded ? digest.map(repo => {
      const [label, detail] = repositoryLabel(repo);
      return link(repo.url, `<strong>${escape(label)}</strong><span>${escape(detail)}</span>`);
    }) : [];
    const extra = rows.length > 3
      ? `<details><summary>${t.moreRepos(rows.length - 3)}</summary>${rows.slice(3).join('')}</details>` : '';
    const details = expanded ? `<div class="repo-list">${rows.slice(0, 3).join('')}${extra}</div>` : '';
    return `<article class="post${expanded ? ' expanded' : ''}" data-source="${escape(post.source)}"${digest ? ' data-digest' : ''}>
      ${link(expanded ? '' : post.url, media + text)}${details}</article>`;
  }
  return `<section class="timeline"><h2>${t.recent}</h2>
    ${!preview && sources.length > 1 ? `<div class="filters" hidden>
      ${['', ...sources].map(s => `<button type="button" data-filter="${escape(s)}" aria-pressed="${!s}">${s ? escape(name(s)) : t.all}</button>`).join('')}</div>` : ''}
    ${[...days].map(([day, entries]) => {
      const date = new Intl.DateTimeFormat(t.locale, { timeZone: 'Asia/Tokyo', month: 'long', day: 'numeric',
        ...(day.slice(0,4) !== new Date(Date.now()+32400000).toISOString().slice(0,4) && { year: 'numeric' }) });
      return `<section class="post-day"><h3><time datetime="${day}">${date.format(new Date(day))}</time></h3>${entries.map(article).join('')}</section>`;
    }).join('')}
  </section>`;
}
