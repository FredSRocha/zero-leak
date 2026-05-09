import { NextResponse } from "next/server"
import { consumeIntentVc, getIntent } from "@/lib/server/store"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * PWA polls until the intent has status="verified", at which point the VC
 * payload is returned exactly once and the mailbox is consumed.
 */
export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params
  const url = new URL(req.url)
  const consume = url.searchParams.get("consume") === "1"

  const intent = consume ? consumeIntentVc(id) : getIntent(id)
  if (!intent) {
    return NextResponse.json({ ok: false, error: "intent not found" }, { status: 404 })
  }

  return NextResponse.json({
    ok: true,
    intentId: intent.intentId,
    status: intent.status,
    passkeyIdHash: intent.passkeyIdHash,
    vc: intent.status === "verified" || (consume && intent.vc) ? intent.vc : undefined,
    vcHash: intent.vcHash,
    txSignature: intent.txSignature,
    createdAt: intent.createdAt,
  })
}
