import { NextResponse } from "next/server"
import { createSession } from "@/lib/server/store"
import { getRequiredAge } from "@/lib/env"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as { requiredAge?: number; ttlMs?: number }
    const required = (body.requiredAge ?? getRequiredAge()) as 14 | 16 | 18
    if (![14, 16, 18].includes(required)) {
      return NextResponse.json({ ok: false, error: "requiredAge must be 14, 16 or 18" }, { status: 400 })
    }
    const session = createSession({ requiredAge: required, ttlMs: body.ttlMs })
    return NextResponse.json({
      ok: true,
      sessionId: session.sessionId,
      requiredAge: session.requiredAge,
      challenge: session.challenge,
      expiresAt: session.expiresAt,
    })
  } catch (err) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 })
  }
}
