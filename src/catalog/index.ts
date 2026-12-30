/** Decoder for the motion SDK's bounded readCatalog and observe callbacks. */
function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid public catalog');
}

function record(value: unknown, fields: string): Record<string, unknown> {
  check(value !== null && typeof value === 'object' && !Array.isArray(value));
  const names = fields.split(' ');
  check(Object.keys(value).length === names.length &&
    names.every(name => Object.prototype.hasOwnProperty.call(value, name)));
  return Object.fromEntries(Object.entries(value));
}

function list(value: unknown, max = 64): unknown[] {
  check(Array.isArray(value) && value.length <= max);
  return value;
}

function id(value: unknown) {
  check(typeof value === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(value));
  return value;
}

function text(value: unknown, max: number) {
  check(typeof value === 'string' && value.length <= max && value.trim() &&
    !/[<>\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(value));
  return value;
}

function localized(value: unknown, max: number) {
  const { ja, en } = record(value, 'ja en');
  return { ja: text(ja, max), en: text(en, max) };
}

function link(value: unknown) {
  const url = text(value, 2048);
  check(/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.snkisk\.com(?::443)?(?:[/?#]|$)/i.test(url)
    && !/[\s\\]/u.test(url));
  check(new URL(url).protocol === 'https:');
  return url;
}

const fields = 'service revision version engine sha256';
function reference(value: unknown) {
  const { service, revision, version, engine, sha256 } = record(value, fields);
  check(typeof revision === 'string' && /^[a-f0-9]{64}$/.test(revision));
  check(typeof sha256 === 'string' && /^[a-f0-9]{64}$/.test(sha256));
  check(engine === '1.0.0' && typeof version === 'string' && version.length <= 64 &&
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version));
  return { service: id(service), revision, version, engine, sha256 };
}

function picture(value: unknown) {
  const { file, ...ref } = record(value, fields + ' file');
  check(typeof file === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}\.(?:png|webp|jpe?g)$/.test(file));
  return { ...reference(ref), file };
}

function work(value: unknown) {
  const { id: key, name, description, url, accent, featured, motion, preview } =
    record(value, 'id name description url accent featured motion preview');
  check(typeof featured === 'boolean' && (accent === null ||
    (typeof accent === 'string' && /^#[a-f0-9]{6}$/i.test(accent))));
  const clip = motion === null ? null : reference(motion);
  const image = preview === null ? null : picture(preview);
  check(!clip || clip.service === key);
  check(!image || image.service === key);
  check(!image || !clip || (clip.revision === image.revision && clip.version === image.version));
  return { id: id(key), name: localized(name, 320), description: localized(description, 4000),
    url: link(url), accent, featured, motion: clip, preview: image };
}

function parse(value: unknown) {
  const { schemaVersion, epoch, items, reel, transitions } = record(value, 'schemaVersion epoch items reel transitions');
  check(schemaVersion === 1 && typeof epoch === 'number' && Number.isSafeInteger(epoch) && epoch >= 0);
  const works = list(items).map(work);
  const ids = new Set(works.map(item => item.id));
  check(ids.size === works.length);
  const order = list(reel).map(id);
  check(order.every(key => ids.has(key)) && new Set(order).size === order.length);
  const pairs = new Set<string>();
  const bridges = list(transitions, 128).map(entry => {
    const row = record(entry, 'from to motion');
    const from = id(row['from']), to = id(row['to']);
    const motion = reference(row['motion']);
    const pair = from + '/' + to;
    check(from !== to && ids.has(from) && ids.has(to) && !ids.has(motion.service) && !pairs.has(pair));
    pairs.add(pair);
    return { from, to, motion };
  });
  return { schemaVersion, epoch, items: works, reel: order, transitions: bridges };
}

export type Catalog = ReturnType<typeof parse>;

/** Keep one decoder for the page lifetime, including offline and hidden periods.
 * The SDK limits raw responses to 256 KiB before decoding and clears the view on error.
 */
export function createCatalogDecoder() {
  let epoch = -1;
  let signature = '';
  return (value: unknown): Catalog => {
    const next = parse(value);
    const serialized = JSON.stringify(next);
    check(new TextEncoder().encode(serialized).byteLength <= 262_144);
    check(next.epoch > epoch || (next.epoch === epoch && serialized === signature));
    epoch = next.epoch;
    signature = serialized;
    return next;
  };
}

/** The pinned SDK owns the listing. A second response may only supply its ordered images. */
export function galleriesFor(current: Catalog, input: unknown) {
  const { schemaVersion, epoch, items, reel, transitions } =
    record(input, 'schemaVersion epoch items reel transitions');
  check(schemaVersion === 2 && epoch === current.epoch);
  const images = new Map<string, ReturnType<typeof gallery>>();
  const legacy = list(items).map((value) => {
    const { gallery: raw, ...item } = record(value, 'id name description url accent featured motion preview gallery');
    const entry = work(item);
    const photos = gallery(raw, entry);
    if (photos.length) images.set(entry.id, photos);
    return item;
  });
  const snapshot = parse({ schemaVersion: 1, epoch, items: legacy, reel, transitions });
  check(JSON.stringify(snapshot) === JSON.stringify(current));
  return images;
}

function gallery(raw: unknown, entry: ReturnType<typeof work>) {
  const names = new Set<string>();
  let edition = entry.motion;
  return list(raw, 4).map((photo) => {
    const { alt, ...rest } = record(photo, fields + ' file alt');
    const image = picture(rest);
    check(!entry.preview && image.service === entry.id && !names.has(image.file));
    names.add(image.file);
    edition ??= image;
    check(image.revision === edition.revision && image.version === edition.version);
    return { ...image, alt: localized(alt, 320) };
  });
}
