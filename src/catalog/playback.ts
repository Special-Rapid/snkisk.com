import { download, MotionPlayer } from 'virtual:portfolio-motion';
import { mountTransition, type Published } from 'virtual:portfolio-transition';
import { standard, type Work } from './standard';
import type { Catalog } from './index';

type Shot = ReturnType<typeof standard> | { service: string; clip: Published; duration: number };
type Locale = 'ja' | 'en';
type Host = {
  feed: Catalog;
  surface: HTMLElement;
  locale: Locale;
  signal: AbortSignal;
  paused: () => boolean;
  refresh: () => Promise<boolean>;
  display: (work: Work | null, phase: 'loading' | 'playing' | 'joining') => void;
};

async function prepare(item: Work, signal: AbortSignal): Promise<Shot> {
  if (item.motion) {
    try {
      const { bytes, assets, scene } = await download(item.motion, signal);
      return {
        service: item.id,
        duration: scene.duration,
        clip: { publication: item.motion, bytes, assets },
      };
    } catch {
      signal.throwIfAborted();
    }
  }
  return standard(item);
}

function animate(host: Host, duration: number, draw: (ms: number) => void) {
  const { signal, paused } = host;
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    let previous = 0,
      position = 0,
      frame = 0;
    const abort = () => {
      cancelAnimationFrame(frame);
      reject(new Error('Playback cancelled'));
    };
    const done = () => signal.removeEventListener('abort', abort);
    const render = (now: number) => {
      if (signal.aborted) return;
      try {
        if (previous && !paused()) position = Math.min(duration, position + Math.min(100, now - previous));
        if (!previous || !paused()) draw(position);
        previous = now;
        if (position >= duration && !paused()) {
          done();
          resolve();
        } else frame = requestAnimationFrame(render);
      } catch (error) {
        done();
        reject(error);
      }
    };
    signal.addEventListener('abort', abort, { once: true });
    frame = requestAnimationFrame(render);
  });
}

async function playShot(host: Host, shot: Shot, item: Work | null, replace?: () => void) {
  const { surface, locale, signal, display } = host;
  const player = new MotionPlayer({ surface, locale });
  const dispose = () => player.dispose();
  signal.addEventListener('abort', dispose, { once: true });
  try {
    const { clip } = shot;
    const loaded =
      'standard' in clip
        ? await player.load(clip.bytes, clip.version, { autoplay: false })
        : await player.load(clip.bytes, clip.publication.version, { autoplay: false, assets: clip.assets });
    signal.throwIfAborted();
    if (!loaded) throw new Error('Clip unavailable');
    if (host.paused()) await animate(host, 0, () => {});
    signal.throwIfAborted();
    replace?.();
    display(item, 'playing');
    await animate(host, shot.duration, (ms) => player.seek(ms));
    return dispose;
  } catch (error) {
    dispose();
    throw error;
  } finally {
    signal.removeEventListener('abort', dispose);
  }
}

async function prepareBridge(host: Host, previous: Work | null, next: Work | null) {
  const { feed, signal } = host;
  const link =
    previous && next && feed.transitions.find((entry) => entry.from === previous.id && entry.to === next.id);
  let bridge;
  if (link) {
    try {
      const { bytes, assets } = await download(link.motion, signal);
      bridge = { from: link.from, to: link.to, clip: { publication: link.motion, bytes, assets } };
    } catch {
      signal.throwIfAborted();
    }
  }
  return bridge;
}

export async function playReel(host: Host) {
  const { feed, signal, display } = host;
  const ordered = feed.reel.map((id) => {
    const work = feed.items.find((item) => item.id === id);
    if (!work) throw new Error('Missing listing');
    return work;
  });
  let current: Shot = standard('open'),
    previous: Work | null = null;
  let cleanup: (() => void) | undefined;
  const clear = () => cleanup?.();
  signal.addEventListener('abort', clear, { once: true });
  const fresh = async () => {
    signal.throwIfAborted();
    if (!(await host.refresh())) throw new Error('Publication unavailable');
    signal.throwIfAborted();
  };
  try {
    await fresh();
    cleanup = await playShot(host, current, null);
    for (const next of [...ordered, null]) {
      display(previous, 'loading');
      const shot = next ? await prepare(next, signal) : standard('close');
      const bridge = await prepareBridge(host, previous, next);
      await fresh();
      const connection = await mountTransition({
        surface: host.surface,
        signal,
        locale: host.locale,
        from: current,
        to: shot,
        ...(bridge ? { bridge } : {}),
      });
      signal.throwIfAborted();
      clear();
      cleanup = connection.dispose;
      display(previous, 'joining');
      await animate(host, connection.duration, connection.seek);
      await fresh();
      const player = await playShot(host, shot, next, connection.dispose);
      clear();
      cleanup = player;
      current = shot;
      previous = next;
    }
  } finally {
    signal.removeEventListener('abort', clear);
    clear();
  }
}
