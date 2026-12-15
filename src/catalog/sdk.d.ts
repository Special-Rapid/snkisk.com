declare module 'virtual:portfolio-motion' {
  export function observe<T>(
    decode: (value: unknown) => T,
    replace: (feed: T | null) => void,
  ): { refresh(): Promise<boolean>; dispose(): void };
}

declare module 'virtual:portfolio-motion' {
  type Publication = NonNullable<import('./index').Catalog['items'][number]['motion']>;
  export type Assets = ReadonlyMap<string, { bytes: Uint8Array; mediaType: string }>;
  export function download(
    ref: Publication,
    signal: AbortSignal,
  ): Promise<{
    bytes: Uint8Array;
    assets: Assets;
    scene: { duration: number };
  }>;
  export class MotionPlayer {
    constructor(options: { surface: HTMLElement; locale: 'ja' | 'en' });
    load(
      bytes: Uint8Array,
      version: string,
      options: { assets?: Assets; autoplay: boolean },
    ): Promise<boolean>;
    seek(ms: number): void;
    dispose(): void;
  }
}

declare module 'virtual:portfolio-transition' {
  type Reference = NonNullable<import('./index').Catalog['items'][number]['motion']>;
  export type Published = {
    bytes: Uint8Array;
    assets: import('virtual:portfolio-motion').Assets;
    publication: Reference;
  };
  type Source = { service: string; clip: Published | { bytes: Uint8Array; standard: true; version: string } };
  export function mountTransition(options: {
    surface: HTMLElement;
    locale: 'ja' | 'en';
    signal: AbortSignal;
    from: Source;
    to: Source;
    bridge?: { from: string; to: string; clip: Published };
  }): Promise<{ duration: number; seek(ms: number): void; dispose(): void; signal: AbortSignal }>;
}
