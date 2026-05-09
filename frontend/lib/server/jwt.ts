import "server-only"
import { SignJWT, jwtVerify, type JWTPayload } from "jose"
import { getJwtSecret } from "../env"

export type AgeSessionClaims = JWTPayload & {
  /** "true" if the holder met the required age tier. */
  ageOk: true
  /** Required age tier this session was opened for. */
  tier: 14 | 16 | 18
  /** Verifier session id (matches QR session). */
  sid: string
  /** Solana PDA pubkey of the verified seal. */
  pda: string
  /** Solana program id for cross-checking. */
  programId: string
}

/**
 * Issues a short-lived ephemeral session JWT.
 * Default lifetime: 60 seconds — long enough to redirect, short enough to be safe.
 */
export async function signAgeSession(
  claims: Omit<AgeSessionClaims, "iat" | "exp" | "iss">,
  ttlSeconds = 60,
): Promise<string> {
  const secret = getJwtSecret()
  return await new SignJWT(claims)
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer("zero-leak")
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(secret)
}

export async function verifyAgeSession(token: string): Promise<AgeSessionClaims> {
  const secret = getJwtSecret()
  const { payload } = await jwtVerify(token, secret, { issuer: "zero-leak" })
  return payload as AgeSessionClaims
}
