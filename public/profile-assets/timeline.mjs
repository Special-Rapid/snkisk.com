const escape = text => String(text).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

export function timeline(posts, t, variant = 'A', preview = false) {
  if (!posts.length) return '';
  const name = source => source === 'notice' ? t.notice : source;
  const sources = [...new Set(posts.map(item => item.source))].sort((a,b) => a.localeCompare(b, t.locale));
  const days = new Map();
  for (const post of [...posts].sort((a,b) => b.date.localeCompare(a.date))) {
    const day = post.date.slice(0,10);
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(post);
  }
  const link = (url, content) => !url || preview ? `<div class="post-body">${content}</div>` :
    `<a class="post-body" href="${escape(url)}" target="_blank" rel="noopener noreferrer" title="${escape(t.newTab)}">${content}<span class="outgoing-icon" aria-hidden="true"></span></a>`;
  function article(post) {
    const digest = Boolean(post.repos);
    const expanded = digest && variant === 'B';
    const media = expanded ? '' : digest ? '<div class="activity-art" aria-hidden="true">GitHub</div>'
      : post.image ? `<img src="${escape(post.image)}" alt="" loading="lazy">` : '';
    const text = `<div class="post-copy"><div class="byline"><strong>${escape(name(post.source))}</strong>
      <time datetime="${post.date}:00+09:00">${post.date.slice(11)}</time>${digest ? `<small>${t.ai}</small>` : ''}</div>
      <h4>${escape(post.title)}</h4>${post.summary ? `<p>${escape(post.summary)}</p>` : ''}
      ${digest && !expanded ? `<small>${t.projects} ${post.repos.length}</small>` : ''}</div>`;
    const details = expanded ? post.repos.map(r => link(r.url,
      `<strong>${escape(r.repo)}</strong><span>${escape(r.detail)}</span>`)).join('') : '';
    return `<article class="post" data-source="${escape(post.source)}"${digest ? ' data-digest' : ''}>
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
