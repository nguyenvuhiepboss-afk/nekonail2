import { createRemoteJWKSet, errors, jwtVerify } from 'jose';
import type { JWTVerifyGetKey } from 'jose';

interface AccessIdentity {
  issuer: string;
  subject: string;
  email: string;
  emailVerified: boolean;
}

export type IdentityVerifier = (request: Request) => Promise<AccessIdentity | null>;

// Cache public keys only. User identity and authorization are evaluated per request.
let publicKeys: { issuer: string; resolve: JWTVerifyGetKey } | undefined;

export function cloudflareAccessVerifier(issuer?: string, audience?: string): IdentityVerifier {
  if (!issuer || !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer) || !audience?.trim()) {
    throw new Error('Access issuer and audience are required');
  }
  if (publicKeys?.issuer !== issuer) {
    publicKeys = {
      issuer,
      resolve: createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer), { timeoutDuration: 2_000 }),
    };
  }
  const keys = publicKeys.resolve;
  return (request) => verifyAccessToken(request, issuer, audience, keys);
}

export async function verifyAccessToken(
  request: Request,
  issuer: string,
  audience: string,
  keys: JWTVerifyGetKey,
): Promise<AccessIdentity | null> {
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token || token.length > 16_384) return null;

  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer,
      audience,
      algorithms: ['RS256'],
      requiredClaims: ['exp', 'sub', 'email'],
    });
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    if (payload.type !== 'app' || !payload.sub?.trim() || payload.email_verified === false
      || email.length > 254 || !/^[^@\s]+@[^@\s]+$/.test(email)) {
      return null;
    }
    return { issuer, subject: payload.sub, email, emailVerified: payload.email_verified === true };
  } catch (error) {
    if (error instanceof errors.JWTExpired || error instanceof errors.JWTClaimValidationFailed
      || error instanceof errors.JWTInvalid || error instanceof errors.JWSInvalid
      || error instanceof errors.JWSSignatureVerificationFailed || error instanceof errors.JOSEAlgNotAllowed
      || error instanceof errors.JWKSNoMatchingKey) {
      return null;
    }
    // A key provider failure is a service outage and is handled by the request boundary.
    throw error;
  }
}
