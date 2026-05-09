import { NextResponse } from "next/server"
import { getSession } from "@/lib/server/store"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params
  const session = getSession(id)
  if (!session) {
    return NextResponse.json({ ok: false, error: "session not found" }, { status: 404 })
  }
  return NextResponse.json({
    ok: true,
    sessionId: session.sessionId,
    status: session.status,
    requiredAge: session.requiredAge,
    expiresAt: session.expiresAt,
    sealPda: session.sealPda,
    reason: session.reason,
    // jwt only returned once status === completed
    jwt: session.status === "completed" ? session.jwt : undefined,
  })
}
