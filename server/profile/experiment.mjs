const bytes = new TextEncoder();
const day = 86400000;

async function signingKey(db) {
  const { secret } = await db.prepare('SELECT secret FROM profile_experiment_key WHERE id=1').first();
  return crypto.subtle.importKey('raw', bytes.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function assignment(db, mode = 'ab') {
  if (mode === 'A' || mode === 'B') return { variant: mode };
  const variant = crypto.getRandomValues(new Uint8Array(1))[0] < 128 ? 'A' : 'B';
  const payload = [variant, Date.now(), crypto.randomUUID()].join('.');
  const signature = await crypto.subtle.sign('HMAC', await signingKey(db), bytes.encode(payload));
  return { variant, ticket: payload + '.' + btoa(String.fromCharCode(...new Uint8Array(signature))) };
}

export async function record(db, ticket, event) {
  if (!['view','click'].includes(event) || !/^[AB]\.\d{13}\.[a-f0-9-]{36}\.[a-zA-Z0-9+/]{43}=$/.test(ticket)) return false;
  const [variant, timestamp, nonce, signature] = ticket.split('.');
  const age = Date.now() - Number(timestamp);
  if (age < 0 || age > 3600000) return false;
  const mac = Uint8Array.from(atob(signature), c => c.charCodeAt(0));
  const payload = ticket.slice(0, ticket.lastIndexOf('.'));
  if (!await crypto.subtle.verify('HMAC', await signingKey(db), mac, bytes.encode(payload))) return false;
  // Click implies view even when the two beacons reach the edge in reverse order.
  await db.prepare(`INSERT INTO profile_exposures(nonce,variant,viewed,clicked) VALUES(?,?,?,?)
    ON CONFLICT(nonce) DO UPDATE SET clicked=1 WHERE excluded.clicked=1 AND clicked=0`)
    .bind(nonce, variant, Date.now(), Number(event === 'click')).run();
  return true;
}

export async function totals(db) {
  const result = await db.prepare(`SELECT variant, count(*) AS views, sum(clicked) AS clicks
    FROM profile_exposures WHERE viewed >= ? GROUP BY variant`).bind(Date.now() - 30 * day).all();
  return result.results;
}
