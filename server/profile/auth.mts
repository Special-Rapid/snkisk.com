import type { Environment } from './bindings.mts';
import { createRemoteJWKSet, jwtVerify } from 'jose';

let keySet: ReturnType<typeof createRemoteJWKSet> | undefined;
let cachedIssuer: string | undefined;

export async function isAdministrator(request: Request, env: Environment) {
  const issuer = env.PROFILE_ACCESS_ISSUER;
  const audience = env.PROFILE_ACCESS_AUDIENCE;
  const assertion = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!assertion || !issuer || !audience || !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer ?? '')) {
    return false;
  }
  if (!keySet || cachedIssuer !== issuer) {
    keySet = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer), { timeoutDuration: 3500 });
    cachedIssuer = issuer;
  }
  try {
    const { payload } = await jwtVerify(assertion, keySet, {
      issuer,
      audience,
      algorithms: ['RS256'],
      requiredClaims: ['exp', 'iat', 'sub', 'email', 'type'],
    });
    return payload['type'] === 'app' && typeof payload['email'] === 'string' && payload['email'].length > 0;
  } catch {
    return false;
  }
}
