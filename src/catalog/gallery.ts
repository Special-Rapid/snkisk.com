import { galleriesFor, type Catalog } from './index';

const limit = 262_144;

export async function readGalleries(current: Catalog, signal: AbortSignal) {
  const response = await fetch('https://motion-cdn.snkisk.com/v2/catalog.json', {
    cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal,
  });
  if (response.status !== 200 || response.headers.get('content-type') !== 'application/json' || !response.body) {
    await response.body?.cancel();
    throw new Error('Gallery unavailable');
  }
  const bytes = new Uint8Array(limit);
  const reader = response.body.getReader();
  let offset = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (offset + value.length > limit) throw new Error('Gallery size');
      bytes.set(value, offset);
      offset += value.length;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
  signal.throwIfAborted();
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, offset));
  const data: unknown = JSON.parse(text);
  // The Registry serializes compact JSON. Reject duplicate keys and noncanonical encodings.
  if (JSON.stringify(data) !== text) throw new Error('Gallery encoding');
  return galleriesFor(current, data);
}
