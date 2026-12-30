import { useEffect, useRef, useState } from 'react';
import { updateList } from './focus';
import type { Catalog } from './index';
import styles from './CatalogPage.module.css';

type ImageReference = NonNullable<Catalog['items'][number]['preview']>;

async function load(source: ImageReference, signal: AbortSignal) {
  const { service, version, revision, file, sha256 } = source;
  const type = file.endsWith('.png') ? 'image/png' : file.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
  const response = await fetch(
    'https://motion-cdn.snkisk.com/motion/' + [service, version, revision, file].join('/'),
    {
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      signal,
    },
  );
  if (response.status !== 200 || response.headers.get('Content-Type') !== type || !response.body) {
    await response.body?.cancel();
    return;
  }
  const reader = response.body.getReader();
  const parts: BlobPart[] = [];
  let size = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.byteLength;
    if (size > 1_048_576) {
      await reader.cancel();
      return;
    }
    parts.push(new Uint8Array(chunk.value));
  }
  const blob = new Blob(parts, { type });
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  if (Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('') === sha256)
    return blob;
  return undefined;
}

/** Key this component by the whole approved image reference so a replacement never inherits a URL. */
export default function Preview({ source, alt = '' }: { source: ImageReference; alt?: string }) {
  const container = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [initial] = useState(source);
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    if (typeof IntersectionObserver === 'undefined') {
      setFailed(true);
      return;
    }
    const fail = () => {
      if (element.isConnected) updateList(element.closest('ol'), () => setFailed(true));
    };
    const controller = new AbortController();
    let objectUrl: string | undefined;
    let timeout: number | undefined;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting) || controller.signal.aborted) return;
      observer.disconnect();
      timeout = window.setTimeout(() => {
        controller.abort();
        fail();
      }, 8000);
      void load(initial, controller.signal)
        .then((blob) => {
          if (controller.signal.aborted) return;
          if (!blob) return fail();
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        })
        .catch(() => { if (!controller.signal.aborted) fail(); })
        .finally(() => window.clearTimeout(timeout));
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      controller.abort();
      window.clearTimeout(timeout);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [initial]);
  if (failed) return null;
  return (
    <div className={styles['preview']} ref={container}>
      {url && (
        <img
          alt={alt}
          src={url}
          style={loaded ? undefined : { display: 'none' }}
          onLoad={(event) => updateList(event.currentTarget.closest('ol'), () => setLoaded(true))}
          onError={(event) => updateList(event.currentTarget.closest('ol'), () => setFailed(true))}
        />
      )}
    </div>
  );
}
