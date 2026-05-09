import { NextResponse } from "next/server"
import { hexToBytes } from "@/lib/crypto/hash"
import { relayInitializeSeal } from "@/lib/server/relayer"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { passkeyIdHash?: string }
    const hex = body.passkeyIdHash?.trim()
    if (!hex || hex.length !== 64) {
      return NextResponse.json(
        { ok: false, error: "passkeyIdHash must be 32 bytes (64 hex chars)" },
        { status: 400 },
      )
    }
    const bytes = hexToBytes(hex)
    const result = await relayInitializeSeal(bytes)
    return NextResponse.json({ ok: true, ...result, account: serializeAccount(result.account) })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 },
    )
  }
}

function serializeAccount(a: NonNullable<Awaited<ReturnType<typeof relayInitializeSeal>>>["account"]) {
  if (!a) return null
  return {
    passkeyIdHashHex: bufHex(a.passkeyIdHash),
    vcHashHex: bufHex(a.vcHash),
    status: a.status,
    bump: a.bump,
    initializedAt: Number(a.initializedAt),
    verifiedAt: Number(a.verifiedAt),
    revokedAt: Number(a.revokedAt),
    verificationCounter: Number(a.verificationCounter),
    version: a.version,
  }
}
function bufHex(b: Uint8Array): string {
  let s = ""
  for (let i = 0; i < b.length; i++) s += b[i].toString(16).padStart(2, "0")
  return s
}
