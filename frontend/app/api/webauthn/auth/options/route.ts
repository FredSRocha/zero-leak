import { NextResponse } from "next/server"
import { generateAuthenticationOptions } from "@simplewebauthn/server"
import { getRpId } from "@/lib/env"
import { getPasskeyByCredentialId, setAuthChallenge } from "@/lib/server/passkeys"
import { getSession, updateSession } from "@/lib/server/store"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * Mobile PWA requests an authentication challenge bound to a verifier session.
 * The session's pre-generated challenge is used so it cannot be replayed
 * against any other session.
 */
export async function POST(req: Request) {
  try {
    const { sessionId, credentialId } = (await req.json()) as {
      sessionId?: string
      credentialId?: string
    }
    if (!sessionId) {
      return NextResponse.json({ ok: false, error: "sessionId required" }, { status: 400 })
    }
    const session = getSession(sessionId)
    if (!session) {
      return NextResponse.json({ ok: false, error: "session not found" }, { status: 404 })
    }
    if (session.status === "expired") {
      return NextResponse.json({ ok: false, error: "session expired" }, { status: 410 })
    }

    const passkey = credentialId ? getPasskeyByCredentialId(credentialId) : null

    const options = await generateAuthenticationOptions({
      rpID: getRpId(),
      challenge: base64UrlToBytes(session.challenge),
      userVerification: "required",
      allowCredentials: passkey
        ? [{ id: passkey.credentialId, transports: passkey.transports as any }]
        : undefined,
      timeout: 60_000,
    })

    setAuthChallenge(sessionId, options.challenge)

    if (session.status === "waiting") {
      session.status = "scanned"
      updateSession(session)
    }

    return NextResponse.json({ ok: true, options })
  } catch (err) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 })
  }
}

function base64UrlToBytes(s: string): Uint8Array {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4))
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + pad
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}
