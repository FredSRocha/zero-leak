import { NextResponse } from "next/server"
import { hexToBytes } from "@/lib/crypto/hash"
import { getVerifiedSeal } from "@/lib/server/relayer"
import { statusLabel } from "@/lib/solana/idl"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ passkeyHash: string }> },
) {
  try {
    const { passkeyHash } = await ctx.params
    if (!passkeyHash || passkeyHash.length !== 64) {
      return NextResponse.json(
        { ok: false, error: "passkeyHash must be 64 hex chars" },
        { status: 400 },
      )
    }
    const bytes = hexToBytes(passkeyHash)
    const { pda, account } = await getVerifiedSeal(bytes)
    if (!account) {
      return NextResponse.json({ ok: true, pda, exists: false })
    }
    return NextResponse.json({
      ok: true,
      pda,
      exists: true,
      status: account.status,
      statusLabel: statusLabel(account.status),
      passkeyIdHashHex: hex(account.passkeyIdHash),
      vcHashHex: hex(account.vcHash),
      initializedAt: Number(account.initializedAt),
      verifiedAt: Number(account.verifiedAt),
      revokedAt: Number(account.revokedAt),
      verificationCounter: Number(account.verificationCounter),
      version: account.version,
    })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 },
    )
  }
}

function hex(b: Uint8Array): string {
  let s = ""
  for (let i = 0; i < b.length; i++) s += b[i].toString(16).padStart(2, "0")
  return s
}
