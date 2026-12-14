import { changes, natural, object, rows, type Database } from './bindings.mts';
const bytes = new TextEncoder();
const day = 86400000;

async function signingKey(db: Database) {
  const row = await db.prepare('SELECT secret FROM profile_experiment_key WHERE id=1').first();
  if (!object(row) || typeof row['secret'] !== 'string' || !/^[a-f0-9]{64}$/i.test(row['secret'])) throw new Error('Missing key');
  const secret = row['secret'];
  return crypto.subtle.importKey('raw', bytes.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function assignment(db: Database, mode: 'ab' | 'A' | 'B' = 'ab'): Promise<{ variant: 'A' | 'B'; ticket?: string }> {
  if (mode === 'A' || mode === 'B') return { variant: mode };
  const variant = new DataView(crypto.getRandomValues(new Uint8Array(1)).buffer).getUint8(0) < 128 ? 'A' : 'B';
  const payload = [variant, Date.now(), crypto.randomUUID()].join('.');
  const signature = await crypto.subtle.sign('HMAC', await signingKey(db), bytes.encode(payload));
  return { variant, ticket: payload + '.' + btoa(String.fromCharCode(...new Uint8Array(signature))) };
}

export async function record(db: Database, ticket: string, event: string) {
  if (!['view','click'].includes(event) || !/^[AB]\.\d{13}\.[a-f0-9-]{36}\.[a-zA-Z0-9+/]{43}=$/.test(ticket)) return false;
  const [variant, timestamp, nonce, signature] = ticket.split('.');
  if (!variant || !nonce || !signature) return false;
  const age = Date.now() - Number(timestamp);
  if (age < 0 || age > 3600000) return false;
  const mac = Uint8Array.from(atob(signature), c => c.charCodeAt(0));
  const payload = ticket.slice(0, ticket.lastIndexOf('.'));
  if (!await crypto.subtle.verify('HMAC', await signingKey(db), mac, bytes.encode(payload))) return false;
  // Click implies view even when the two beacons reach the edge in reverse order.
  const result = await db.prepare(`INSERT INTO profile_exposures(nonce,variant,viewed,clicked) VALUES(?,?,?,?)
    ON CONFLICT(nonce) DO UPDATE SET clicked=1 WHERE excluded.clicked=1 AND clicked=0`)
    .bind(nonce, variant, Date.now(), Number(event === 'click')).run();
  changes(result);
  return true;
}

export async function totals(db: Database) {
  const result = await db.prepare(`SELECT variant, count(*) AS views, sum(clicked) AS clicks
    FROM profile_exposures WHERE viewed >= ? GROUP BY variant`).bind(Date.now() - 30 * day).all();
  return rows(result).map(row => {
    if (!object(row)) throw new Error('Invalid report');
    const { variant, views, clicks } = row;
    if ((variant !== 'A' && variant !== 'B') || !natural(views) || !natural(clicks) || clicks > views) {
      throw new Error('Invalid counts');
    }
    return { variant, views, clicks };
  });
}
