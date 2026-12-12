import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { onProfile } from '../../server/profile/handler.mjs';

const audience = 'fixture-profile';
const migration = await readFile(new URL('../../migrations/profile/0001_profile.sql', import.meta.url), 'utf8');

export async function profileFixture(mock) {
  const issuer = 'https://profile-' + crypto.randomUUID() + '.cloudflareaccess.com';
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(migration);
  sqlite.exec(await readFile(new URL('../../migrations/profile/0002_timeline.sql', import.meta.url), 'utf8'));
  const env = {
    PROFILE_ACCESS_ISSUER: issuer,
    PROFILE_ACCESS_AUDIENCE: audience,
    PROFILE_DB: {
      prepare(sql) {
        const statement = sqlite.prepare(sql);
        return {
          first: async () => statement.get(),
          all: async () => ({ results: statement.all() }),
          bind: (...bindings) => ({ all: async () => ({ results: statement.all(...bindings) }), run: async () => ({ meta: statement.run(...bindings) }) }),
        };
      },
    },
  };

  const keys = await generateKeyPair('RS256');
  const key = { ...await exportJWK(keys.publicKey), kid: 'profile-fixture', alg: 'RS256' };
  const assertion = await new SignJWT({ email: 'owner@example.test', type: 'app' })
    .setProtectedHeader({ alg: 'RS256', kid: key.kid })
    .setIssuer(issuer).setAudience(audience).setSubject('fixture-owner')
    .setIssuedAt().setExpirationTime('10m').sign(keys.privateKey);

  const fetch = globalThis.fetch;
  mock.method(globalThis, 'fetch', (resource, options) => {
    if (String(resource) === issuer + '/cdn-cgi/access/certs') return Promise.resolve(Response.json({ keys: [key] }));
    return fetch(resource, options);
  });

  return { env, assertion, close: () => sqlite.close() };
}

export async function profileBrowserFixture(mock) {
  const fixture = await profileFixture(mock);
  const server = createServer(async (incoming, outgoing) => {
    try {
      const url = new URL(incoming.url, origin);
      if (url.pathname.startsWith('/profile-assets/')) {
        const name = url.pathname.split('/').at(-1);
        const types = { mjs: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', webp: 'image/webp' };
        const match = /^[a-z0-9-]+\.(mjs|css|svg|webp)$/.exec(name);
        if (!match) {
          outgoing.writeHead(404).end();
          return;
        }
        const data = await readFile(new URL('../../public/profile-assets/' + name, import.meta.url));
        outgoing.writeHead(200, { 'Content-Type': types[match[1]] });
        outgoing.end(data);
        return;
      }
      const headers = new Headers(incoming.headers);
      if (url.pathname.startsWith('/profile/admin')) headers.set('Cf-Access-Jwt-Assertion', fixture.assertion);
      const request = new Request(url, { method: incoming.method, headers,
        ...(incoming.method === 'PUT' ? { body: Readable.toWeb(incoming), duplex: 'half' } : {}) });
      const response = await onProfile({ request, env: fixture.env });
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      outgoing.writeHead(500).end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  return {
    origin, env: fixture.env,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      fixture.close();
    },
  };
}
