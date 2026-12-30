import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import type { SQLInputValue } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { DatabaseSync } from 'node:sqlite';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { onProfile } from '../../server/profile/handler.mts';

const audience = 'fixture-profile';
const migration = await readFile(new URL('../../migrations/profile/0001_profile.sql', import.meta.url), 'utf8');

export async function profileFixture(mock: TestContext['mock']) {
  const issuer = 'https://profile-' + crypto.randomUUID() + '.cloudflareaccess.com';
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(migration);
  sqlite.exec(await readFile(new URL('../../migrations/profile/0002_timeline.sql', import.meta.url), 'utf8'));
  function prepare(sql: string) {
    const statement = sqlite.prepare(sql);
    function bound(...bindings: SQLInputValue[]) {
      return {
        first: async () => statement.get(...bindings),
        all: async () => ({ results: statement.all(...bindings) }),
        run: async () => ({ meta: statement.run(...bindings) }),
        bind: bound,
      };
    }
    return bound();
  }
  const env: {
    PROFILE_ACCESS_ISSUER: string;
    PROFILE_ACCESS_AUDIENCE: string;
    PROFILE_DB: { prepare: typeof prepare };
    OPENAI_API_KEY?: string;
  } = {
    PROFILE_ACCESS_ISSUER: issuer,
    PROFILE_ACCESS_AUDIENCE: audience,
    PROFILE_DB: { prepare },
  };

  const keys = await generateKeyPair('RS256');
  const key = { ...await exportJWK(keys.publicKey), kid: 'profile-fixture', alg: 'RS256' };
  const assertion = await new SignJWT({ email: 'owner@example.test', type: 'app' })
    .setProtectedHeader({ alg: 'RS256', kid: key.kid })
    .setIssuer(issuer).setAudience(audience).setSubject('fixture-owner')
    .setIssuedAt().setExpirationTime('10m').sign(keys.privateKey);

  const fetch = globalThis.fetch;
  mock.method(globalThis, 'fetch', (...[resource, options]: Parameters<typeof fetch>) => {
    if (String(resource) === issuer + '/cdn-cgi/access/certs') return Promise.resolve(Response.json({ keys: [key] }));
    return fetch(resource, options);
  });

  return { env, assertion, close: () => sqlite.close() };
}

export async function profileBrowserFixture(mock: TestContext['mock']) {
  const fixture = await profileFixture(mock);
  const server = createServer(async (incoming, outgoing) => {
    try {
      assert.ok(incoming.url && incoming.method);
      const url = new URL(incoming.url, origin);
      if (url.pathname.startsWith('/profile-assets/')) {
        const name = url.pathname.split('/').at(-1) ?? '';
        const types: Record<string, string> = { mjs: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', webp: 'image/webp' };
        const match = /^[a-z0-9-]+\.(mjs|css|svg|webp)$/.exec(name);
        if (!match?.[1]) {
          outgoing.writeHead(404).end();
          return;
        }
        const data = await readFile(new URL('../../dist/profile-assets/' + name, import.meta.url));
        outgoing.writeHead(200, { 'Content-Type': types[match[1]] });
        outgoing.end(data);
        return;
      }
      const headers = new Headers();
      for (const [name, value] of Object.entries(incoming.headers)) {
        if (Array.isArray(value)) for (const item of value) headers.append(name, item);
        else if (value !== undefined) headers.set(name, value);
      }
      if (url.pathname.startsWith('/profile/admin')) headers.set('Cf-Access-Jwt-Assertion', fixture.assertion);
      const body: unknown = incoming.method === 'PUT' ? Readable.toWeb(incoming) : null;
      assert.ok(body === null || body instanceof ReadableStream);
      const request = new Request(url, { method: incoming.method, headers,
        ...(body ? { body, duplex: 'half' } : {}) });
      const response = await onProfile({ request, env: fixture.env });
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      outgoing.writeHead(500).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = 'http://127.0.0.1:' + address.port;
  return {
    origin, env: fixture.env,
    async close() {
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      fixture.close();
    },
  };
}
