import Reel from './Reel';
import { useMedia } from '../components/motion-led/preferences';
import { readGalleries } from './gallery';
import Preview from './Preview';
import { useCallback, createElement, useEffect, useRef, useState } from 'react';
import { updateList } from './focus';
import { usePreferences, savePreference } from '../components/motion-led/preferences';
import { createCatalogDecoder, type Catalog } from './index';
import site from '../App.module.css';
import styles from './CatalogPage.module.css';

type Subscription = { refresh(): Promise<boolean>; dispose(): void };
type Observe = (
  decode: ReturnType<typeof createCatalogDecoder>,
  replace: (feed: Catalog | null) => void,
) => Subscription;

const messages = {
  ja: {
    theme: 'テーマ',
    language: '言語',
    system: 'システム',
    light: 'ライト',
    dark: 'ダーク',
    title: '作品一覧',
    profile: 'プロフィール',
    pending: '作品を読み込んでいます…',
    failed: '作品一覧を読み込めませんでした。',
    retry: '再読み込み',
    empty: '現在、公開中の作品はありません。',
    status: '稼働状況',
    top: '先頭へ戻る',
  },
  en: {
    theme: 'Theme',
    language: 'Language',
    system: 'System',
    light: 'Light',
    dark: 'Dark',
    title: 'Selected work',
    profile: 'Profile',
    pending: 'Loading projects…',
    failed: 'Could not load projects.',
    retry: 'Try again',
    empty: 'No projects are currently published.',
    status: 'Service status',
    top: 'Back to top',
  },
};

export default function CatalogPage({ observe }: { observe: Observe }) {
  const prefs = usePreferences();
  const { locale, resolvedTheme } = prefs;
  const text = messages[locale];
  const [feed, setFeed] = useState<Catalog | null>();
  // Only the first pending request for an edition reserves space. A failed response releases it.
  const [galleries, setGalleries] = useState<Awaited<ReturnType<typeof readGalleries>> | null>();
  const [decode] = useState(createCatalogDecoder);
  const subscription = useRef<Subscription | null>(null);
  const reduced = useMedia('(prefers-reduced-motion: reduce)');
  const skip = useCallback(() => heading.current?.focus(), []);
  const refresh = useCallback(() => subscription.current?.refresh() ?? Promise.resolve(false), []);
  const [opening, setOpening] = useState<number>();
  const [initial, setInitial] = useState(true);
  const reel = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (opening !== undefined) setOpening(undefined);
  }, [opening]);

  useEffect(() => {
    void import('../status/managed').catch(() => undefined);
    let active = true;
    const initialHash = window.location.hash;
    let first = true;
    let pending: AbortController | undefined;
    let timer: number | undefined;
    let epoch: number | undefined;
    const cancel = () => {
      pending?.abort();
      window.clearTimeout(timer);
    };
    const session = observe(decode, (next) => {
      if (!active) return;
      cancel();
      const changed = !next || next.epoch !== epoch;
      epoch = next?.epoch;
      const focused = document.activeElement;
      const inside = list.current?.contains(focused) || reel.current?.contains(focused);
      updateList(list.current, () => {
        if (changed) setGalleries(undefined);
        setInitial(false);
        if (first && next && !initialHash && !matchMedia('(prefers-reduced-motion: reduce)').matches)
          setOpening(next.epoch);
        if (!next) setOpening(undefined);
        setFeed((old) => (old && next && old.epoch === next.epoch ? old : next));
      });
      if (inside && !focused?.isConnected) heading.current?.focus();
      if (first && next && initialHash === window.location.hash && focused === document.body) {
        const target = document.getElementById(initialHash.slice(1));
        if (target && list.current?.contains(target)) target.focus();
      }
      first = false;
      if (!next?.items.length) return;
      const controller = new AbortController();
      pending = controller;
      const timeout = window.setTimeout(() => {
        controller.abort();
        updateList(list.current, () => setGalleries(null));
      }, 8000);
      timer = timeout;
      void readGalleries(next, controller.signal)
        .then((photos) => {
          if (!controller.signal.aborted) updateList(list.current, () => setGalleries(photos));
        })
        .catch(() => {
          if (!controller.signal.aborted) updateList(list.current, () => setGalleries(null));
        })
        .finally(() => window.clearTimeout(timeout));
    });
    subscription.current = session;
    return () => {
      active = false;
      cancel();
      subscription.current = null;
      session.dispose();
    };
  }, [observe, decode]);

  return (
    <main className={site['site']} data-theme={resolvedTheme} id="top">
      <div className={styles['page']}>
        <header className={styles['bar']}>
          <strong>snkisk</strong>
          <a href="/profile">{text.profile}</a>
          <div className={site['preferences']}>
            <label>
              {text.theme}
              <select
                value={prefs.theme}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value === 'system' || value === 'dark' || value === 'light') {
                    prefs.setTheme(value);
                    savePreference('snkisk-site-theme-v1', value);
                  }
                }}
              >
                <option value="system">{text.system}</option>
                <option value="light">{text.light}</option>
                <option value="dark">{text.dark}</option>
              </select>
            </label>
            <label>
              {text.language}
              <select
                value={prefs.language}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value === 'system' || value === 'ja' || value === 'en') {
                    prefs.setLanguage(value);
                    savePreference('snkisk-site-language-v1', value);
                  }
                }}
              >
                <option value="system">{text.system}</option>
                <option value="ja">日本語</option>
                <option value="en">English</option>
              </select>
            </label>
          </div>
        </header>
        <div ref={reel}>
          {feed && feed.reel.length > 0 && !reduced && (
            <Reel
              key={feed.epoch + locale}
              feed={feed}
              locale={locale}
              refresh={refresh}
              auto={opening === feed.epoch}
              skip={skip}
            />
          )}
        </div>
        <h1 hidden={initial} id="projects" ref={heading} tabIndex={-1}>
          {text.title}
          {feed && <span className={styles['count']}> ({feed.items.length})</span>}
        </h1>
        <div role="status">
          {feed === undefined
            ? text.pending
            : feed === null
              ? text.failed
              : feed.items.length === 0
                ? text.empty
                : ''}
        </div>
        {feed === null && (
          <button
            type="button"
            onClick={() => {
              heading.current?.focus();
              setFeed(undefined);
              void subscription.current?.refresh();
            }}
          >
            {text.retry}
          </button>
        )}
        {feed && feed.items.length > 0 && (
          <ol ref={list} className={styles['works']}>
            {feed.items.map((item, index) => (
              <li key={item.id}>
                <span aria-hidden="true" className={styles['number']}>
                  <i style={{ backgroundColor: item.accent ?? 'var(--signal)' }} />
                  {String(index + 1).padStart(2, '0')}
                </span>
                <h2 id={item.id + '-title'} tabIndex={-1}>
                  <a href={item.url} referrerPolicy="no-referrer">
                    {item.name[locale]} <span aria-hidden="true">↗</span>
                  </a>
                </h2>
                <div>
                  <p>{item.description[locale]}</p>
                  {!item.preview && (galleries === undefined || galleries?.has(item.id)) && (
                    <div className={styles['gallery']} data-pending={galleries === undefined || undefined}>
                      {galleries?.get(item.id)?.map(({ alt, ...source }) => (
                        <Preview key={JSON.stringify(source)} source={source} alt={alt[locale]} />
                      ))}
                    </div>
                  )}
                  {item.preview && <Preview key={JSON.stringify(item.preview)} source={item.preview} />}
                </div>
              </li>
            ))}
          </ol>
        )}
        {!initial && (
          <footer className={styles['bar']}>
            <a href="#top">{text.top}</a>
            {createElement('snkisk-status', {
              managed: '',
              service: 'home',
              variant: 'compact',
              lang: locale,
              theme: resolvedTheme,
            })}
            <a rel="noreferrer" href="https://status.snkisk.com/#check-home">
              {text.status}
            </a>
          </footer>
        )}
      </div>
    </main>
  );
}
