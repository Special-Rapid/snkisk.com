import { flushSync } from 'react-dom';
import { useLayoutEffect, useRef, useState } from 'react';
import type { Catalog } from './index';
import type { Work } from './standard';
import { playReel } from './playback';
import css from './Reel.module.css';

type Props = {
  feed: Catalog;
  locale: 'ja' | 'en';
  refresh: () => Promise<boolean>;
  auto: boolean;
  skip: () => void;
};
const messages = {
  ja: {
    play: '作品映像を再生',
    pause: '一時停止',
    resume: '再開',
    skip: '一覧へ移動',
    loading: '映像を準備しています…',
    error: '映像を再生できませんでした。作品は一覧から開けます。',
    replay: 'もう一度再生',
    title: '作品映像',
  },
  en: {
    play: 'Play showreel',
    pause: 'Pause',
    resume: 'Resume',
    skip: 'Skip to projects',
    loading: 'Preparing the reel…',
    error: 'The reel could not play. You can still open projects below.',
    replay: 'Play again',
    title: 'Showreel',
  },
};

export default function Reel({ feed, locale, auto, refresh, skip }: Props) {
  const text = messages[locale];
  const surface = useRef<HTMLDivElement>(null);
  const caption = useRef<HTMLAnchorElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const paused = useRef(false);
  const [hold, setHold] = useState(false);
  const [run, setRun] = useState(auto ? 1 : 0);
  const [phase, setPhase] = useState<'idle' | 'playing' | 'joining' | 'loading' | 'done' | 'error'>(
    auto ? 'loading' : 'idle',
  );
  const [item, setItem] = useState<Work | null>(null);
  const playing = phase === 'loading' || phase === 'playing' || phase === 'joining';
  const region = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const root = region.current;
    return () => {
      if (root?.contains(document.activeElement)) skip();
    };
  }, [skip]);

  useLayoutEffect(() => {
    if (!run || !surface.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    const finish = (state: 'done' | 'error') => {
      if (signal.aborted) return;
      if (surface.current?.parentElement?.contains(document.activeElement))
        button.current?.focus({ preventScroll: true });
      setItem(null);
      setPhase(state);
      setRun(0);
    };
    void playReel({
      surface: surface.current,
      feed,
      locale,
      signal,
      refresh,
      paused: () => paused.current || (!!caption.current && caption.current === document.activeElement),
      display: (work, mode) => {
        if (!signal.aborted) {
          flushSync(() => {
            setItem(work);
            setPhase(mode);
          });
        }
      },
    }).then(
      () => finish('done'),
      () => finish('error'),
    );
    return () => controller.abort();
  }, [run, feed, locale, refresh]);

  function toggle() {
    paused.current = playing ? !paused.current : false;
    setHold(paused.current);
    if (!playing) {
      setPhase('loading');
      setRun(1);
    }
  }

  return (
    <section ref={region} className={css['reel']} aria-label={text.title}>
      <div className={css['controls']}>
        <button ref={button} type="button" onClick={toggle}>
          {playing ? (hold ? text.resume : text.pause) : phase === 'idle' ? text.play : text.replay}
        </button>
        {(playing || phase === 'done') && (
          <button
            type="button"
            onClick={() => {
              setRun(0);
              setItem(null);
              setPhase('done');
              skip();
            }}
          >
            {text.skip}
          </button>
        )}
        <span role="status">{phase === 'error' ? text.error : ''}</span>
      </div>
      <div
        hidden={!playing}
        className={css['stage']}
        ref={surface}
        data-scene={item?.id}
        data-phase={phase}
      />
      {phase === 'done' && (
        <div className={css['end']} aria-hidden="true">
          snkisk
        </div>
      )}
      {(playing || phase === 'done') && (
        <div className={css['details']}>
          <span role="status">{phase === 'loading' ? text.loading : ''}</span>
          {item && (
            <div className={css['caption']}>
              <a ref={caption} href={item.url} referrerPolicy="no-referrer">
                {item.name[locale]} ↗
              </a>
              <span>{item.description[locale]}</span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
