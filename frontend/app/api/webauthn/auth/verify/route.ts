import { NextResponse } from "next/server"
import { verifyAuthenticationResponse, type AuthenticationResponseJSON } from "@simplewebauthn/server"
import { z } from "zod"
import { getExpectedOrigins, getRpId } from "@/lib/env"
import {
  consumeAuthChallenge,
  getPasskeyByCredentialId,
  updatePasskeyCounter,
} from "@/lib/server/passkeys"
import { getSession, updateSession, base64UrlDecode } from "@/lib/server/store"
import { computeVcHash, type VerifiableCredential } from "@/lib/crypto/vc"
import { bytesToHex, hexToBytes, bytesEqual } from "@/lib/crypto/hash"
import { getVerifiedSeal, getNetworkInfo } from "@/lib/server/relayer"
import { signAgeSession } from "@/lib/server/jwt"
import { computeAgeYears } from "@/lib/pwa/age"
import { STATUS_VERIFIED } from "@/lib/solana/idl"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const Body = z.object({
  sessionId: z.string().min(8),
  credentialId: z.string().min(8),
  assertion: z.any(),
  vc: z.object({
    schema: z.literal("zero-leak.vc/v1"),
    issuer: z.string(),
    subject: z.string(),
    dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    issuedAt: z.string(),
    minimumAgeTier: z.union([z.literal(14), z.literal(16), z.literal(18)]),
    nonce: z.string(),
  }),
})

/**
 * THE VALIDATOR.
 *
 * Cross-checks 4 independent things before issuing the ephemeral session JWT:
 *
 *   1. WebAuthn signature is valid against the stored credential public key,
 *      and the challenge matches the verifier session.
 *   2. SHA-256 of the supplied VC matches the on-chain `vc_hash` for the seal
 *      derived from `passkey_id_hash = SHA-256(credentialId)`.
 *   3. The seal is in `STATUS_VERIFIED`.
 *   4. The DOB inside the VC, computed off-chain, satisfies the requested
 *      age tier of the verifier session.
 */
export async function POST(req: Request) {
  try {
    const parsed = Body.safeParse(await req.json())
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "invalid body", issues: parsed.error.issues },
        { status: 400 },
      )
    }
    const { sessionId, credentialId, assertion, vc } = parsed.data

    const session = getSession(sessionId)
    if (!session) {
      return NextResponse.json({ ok: false, error: "session not found" }, { status: 404 })
    }
    if (session.status === "expired") {
      return NextResponse.json({ ok: false, error: "session expired" }, { status: 410 })
    }
    if (session.status === "completed") {
      return NextResponse.json({ ok: true, alreadyCompleted: true, jwt: session.jwt }, { status: 200 })
    }

    const passkey = getPasskeyByCredentialId(credentialId)
    if (!passkey) {
      return denySession(sessionId, "unknown credential", 404)
    }

    const expectedChallenge = consumeAuthChallenge(sessionId)
    if (!expectedChallenge) {
      return denySession(sessionId, "no active challenge", 400)
    }

    // ------- (1) WebAuthn -------
    const verification = await verifyAuthenticationResponse({
      response: assertion as AuthenticationResponseJSON,
      expectedChallenge,
      expectedOrigin: getExpectedOrigins(),
      expectedRPID: getRpId(),
      requireUserVerification: true,
      credential: {
        id: passkey.credentialId,
        publicKey: base64UrlDecode(passkey.publicKey),
        counter: passkey.counter,
        transports: passkey.transports as any,
      },
    })
    if (!verification.verified) {
      return denySession(sessionId, "WebAuthn signature invalid", 401)
    }
    updatePasskeyCounter(passkey.credentialId, verification.authenticationInfo.newCounter)

    // ------- (2) VC hash matches on-chain anchor -------
    if (vc.subject.toLowerCase() !== passkey.passkeyIdHash.toLowerCase()) {
      return denySession(sessionId, "VC subject does not match credential", 403)
    }
    const vcHashBytes = await computeVcHash(vc as VerifiableCredential)
    const passkeyIdHashBytes = hexToBytes(passkey.passkeyIdHash)
    const { account, pda } = await getVerifiedSeal(passkeyIdHashBytes)
    if (!account) {
      return denySession(sessionId, "seal not found on-chain", 404)
    }
    if (account.status !== STATUS_VERIFIED) {
      return denySession(sessionId, `seal status is ${account.status}, expected VERIFIED`, 403)
    }
    if (!bytesEqual(account.vcHash, vcHashBytes)) {
      return denySession(
        sessionId,
        `vc hash mismatch (on-chain=${bytesToHex(account.vcHash)}, computed=${bytesToHex(vcHashBytes)})`,
        403,
      )
    }

    // ------- (3) Off-chain age engine -------
    const ageYears = computeAgeYears(vc.dateOfBirth)
    if (ageYears < session.requiredAge) {
      return denySession(sessionId, `under age (${ageYears} < ${session.requiredAge})`, 403)
    }

    // ------- (4) Issue ephemeral session JWT -------
    const network = getNetworkInfo()
    const jwt = await signAgeSession({
      ageOk: true,
      tier: session.requiredAge,
      sid: session.sessionId,
      pda,
      programId: network.programId,
    })

    session.status = "completed"
    session.jwt = jwt
    session.sealPda = pda
    updateSession(session)

    return NextResponse.json({
      ok: true,
      jwt,
      pda,
      tier: session.requiredAge,
      verifiedAt: Number(account.verifiedAt),
    })
  } catch (err) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 })
  }
}

function denySession(sessionId: string, reason: string, status: number) {
  const s = getSession(sessionId)
  if (s) {
    s.status = "denied"
    s.reason = reason
    updateSession(s)
  }
  return NextResponse.json({ ok: false, error: reason }, { status })
}
