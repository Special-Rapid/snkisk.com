declare module 'virtual:portfolio-motion' {
  export function observe<T>(
    decode: (value: unknown) => T,
    replace: (feed: T | null) => void,
  ): { refresh(): Promise<boolean>; dispose(): void };
}
