import { NextResponse } from "next/server"
import { verifyRegistrationResponse, type RegistrationResponseJSON } from "@simplewebauthn/server"
import { getExpectedOrigins, getRpId } from "@/lib/env"
import { consumeRegistrationChallenge, savePasskey } from "@/lib/server/passkeys"
import { base64UrlDecode, base64UrlEncode } from "@/lib/server/store"
import { bytesToHex, sha256 } from "@/lib/crypto/hash"
import { getNetworkInfo } from "@/lib/server/relayer"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      userHandle?: string
      attestation?: RegistrationResponseJSON
    }
    if (!body.userHandle || !body.attestation) {
      return NextResponse.json({ ok: false, error: "missing userHandle or attestation" }, { status: 400 })
    }

    const expectedChallenge = consumeRegistrationChallenge(body.userHandle)
    if (!expectedChallenge) {
      return NextResponse.json({ ok: false, error: "no active challenge" }, { status: 400 })
    }

    const verification = await verifyRegistrationResponse({
      response: body.attestation,
      expectedChallenge,
      expectedOrigin: getExpectedOrigins(),
      expectedRPID: getRpId(),
      requireUserVerification: true,
    })

    if (!verification.verified || !verification.registrationInfo) {
      return NextResponse.json({ ok: false, error: "attestation verification failed" }, { status: 400 })
    }

    const { credential } = verification.registrationInfo
    const credentialIdB64 = credential.id // simplewebauthn returns base64url
    const credentialIdBytes = base64UrlDecode(credentialIdB64)
    const passkeyIdHashBytes = await sha256(credentialIdBytes)
    const passkeyIdHashHex = bytesToHex(passkeyIdHashBytes)

    const publicKeyB64 = base64UrlEncode(credential.publicKey)

    savePasskey({
      credentialId: credentialIdB64,
      publicKey: publicKeyB64,
      counter: credential.counter ?? 0,
      transports: credential.transports,
      passkeyIdHash: passkeyIdHashHex,
      userHandle: body.userHandle,
      createdAt: Date.now(),
    })

    return NextResponse.json({
      ok: true,
      credentialId: credentialIdB64,
      passkeyIdHash: passkeyIdHashHex,
      userHandle: body.userHandle,
      network: getNetworkInfo(),
    })
  } catch (err) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 })
  }
}
