import type { Catalog } from './index';

export type Work = Catalog['items'][number];

export function standard(work: Work | 'open' | 'close') {
  const project = typeof work === 'object' ? work : null;
  const duration = project ? 3000 : 1400;
  const reverse = work === 'close';
  const title = project?.name ?? { ja: 'snkisk', en: 'snkisk' };
  const short = (text: string) =>
    Array.from(text).length <= 26 ? text : Array.from(text).slice(0, 25).join('') + '…';
  const text = { ja: short(title.ja), en: short(title.en) };
  const chars = Math.max(Array.from(text.ja).length, Array.from(text.en).length);
  const fill = project?.accent ?? '#FF7854';
  const stroke = '#EDECE5';
  const shape = { type: 'circle', radius: 23, fill, y: 104 };
  const geometry = [0, 1, 2, 3].map((i) => ({
    ...shape,
    id: 'disc' + i,
    x: 230 + i * 60,
    transitionKey: 'disc' + i,
    fill: i === 0 ? fill : ['#F6E493', '#86CCEB', '#F9AECD'][i - 1],
  }));
  const keys = geometry.map((item) => item.id);
  const scene = {
    id: 'standard',
    schemaVersion: 1,
    version: '1.0.0',
    duration,
    viewport: { width: 640, height: 360 },
    elements: [
      { id: 'canvas', type: 'rect', width: 640, height: 360, x: 320, y: 180, fill: '#171919' },
      ...geometry,
      {
        id: 'title',
        type: 'text',
        text,
        fontSize: Math.min(66, Math.floor(520 / Math.max(1, chars))),
        fill: stroke,
        x: 320,
        y: 220,
      },
      { id: 'rail', type: 'rect', width: 480, height: 2, x: 320, y: 280, fill: '#454947' },
      { id: 'cursor', type: 'rect', width: 24, height: 6, radius: 3, x: 92, y: 280, fill },
    ],
    timeline: [
      ...geometry.map((item, i) => {
        const point = { x: 320, y: 104, scale: 0.05 },
          position = { x: item.x, y: 104, scale: 1 };
        return {
          target: item.id,
          start: (reverse ? 400 : 0) + i * 85,
          duration: 650,
          easing: 'easeInOutCubic',
          from: reverse ? position : point,
          to: reverse ? point : position,
        };
      }),
      {
        target: 'title',
        start: reverse ? 850 : 200,
        duration: 500,
        easing: 'easeOutCubic',
        from: { opacity: reverse ? 1 : 0, y: reverse ? 220 : 240 },
        to: { opacity: reverse ? 0 : 1, y: reverse ? 240 : 220 },
      },
      { target: 'cursor', start: 0, duration, easing: 'linear', from: { x: 92 }, to: { x: 548 } },
    ],
    transitions: { enter: keys, exit: keys },
  };
  return {
    service: project?.id ?? (reverse ? 'end' : 'start'),
    duration,
    clip: {
      standard: true as const,
      version: scene.version,
      bytes: new TextEncoder().encode(JSON.stringify(scene)),
    },
  };
}
