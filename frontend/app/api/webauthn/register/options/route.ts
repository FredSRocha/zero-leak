import { NextResponse } from "next/server"
import { generateRegistrationOptions } from "@simplewebauthn/server"
import { getExpectedOrigins, getRpId, getRpName } from "@/lib/env"
import { setRegistrationChallenge } from "@/lib/server/passkeys"
import { base64UrlEncode } from "@/lib/server/store"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST() {
  try {
    const userHandleBytes = new Uint8Array(16)
    crypto.getRandomValues(userHandleBytes)
    const userHandle = base64UrlEncode(userHandleBytes)

    const options = await generateRegistrationOptions({
      rpID: getRpId(),
      rpName: getRpName(),
      userID: userHandleBytes,
      userName: `zl-${userHandle.slice(0, 8)}`,
      userDisplayName: "Zero Leak User",
      attestationType: "none",
      authenticatorSelection: {
        residentKey: "preferred",
        userVerification: "required",
        authenticatorAttachment: "platform",
      },
      supportedAlgorithmIDs: [-7, -257], // ES256, RS256
    })

    setRegistrationChallenge(userHandle, options.challenge)

    return NextResponse.json({
      ok: true,
      options,
      userHandle,
      rpId: getRpId(),
      origins: getExpectedOrigins(),
    })
  } catch (err) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 })
  }
}
