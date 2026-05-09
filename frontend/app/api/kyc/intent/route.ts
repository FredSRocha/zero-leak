import { NextResponse } from "next/server"
import { createIntent } from "@/lib/server/store"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * PWA → relayer: register a pending KYC intent so the in-person operator
 * can later anchor the VC against this user's passkey.
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { passkeyIdHash?: string }
    const hex = body.passkeyIdHash?.trim().toLowerCase()
    if (!hex || hex.length !== 64) {
      return NextResponse.json(
        { ok: false, error: "passkeyIdHash must be 64 hex chars" },
        { status: 400 },
      )
    }
    const intent = createIntent(hex)
    return NextResponse.json({
      ok: true,
      intentId: intent.intentId,
      passkeyIdHash: intent.passkeyIdHash,
      createdAt: intent.createdAt,
    })
  } catch (err) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 })
  }
}
