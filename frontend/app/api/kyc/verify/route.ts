import { NextResponse } from "next/server"
import { z } from "zod"
import { computeAgeYears, parseDob } from "@/lib/pwa/age"
import { bytesToHex } from "@/lib/crypto/hash"
import { computeVcHash, generateNonce, type VerifiableCredential } from "@/lib/crypto/vc"
import { getNetworkInfo, getVerifiedSeal, relayInitializeSeal, relaySetVerifiedSeal } from "@/lib/server/relayer"
import { getIntent, updateIntent } from "@/lib/server/store"
import { hexToBytes } from "@/lib/crypto/hash"
import { getRequiredAge } from "@/lib/env"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const Body = z.object({
  intentId: z.string().min(8),
  /** ISO date YYYY-MM-DD. */
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  minimumAgeTier: z.union([z.literal(14), z.literal(16), z.literal(18)]).optional(),
})

/**
 * In-person operator endpoint. Receives the user's DOB, mints a VC,
 * anchors its SHA-256 on Solana via `set_verified_seal`, and parks the
 * VC in the intent mailbox for the PWA to pick up.
 *
 * NEVER stores the DOB anywhere durable; only the in-flight intent.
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
    const { intentId, dateOfBirth, minimumAgeTier } = parsed.data

    // Sanity: ensure DOB is parseable and not in the future.
    const dobDate = parseDob(dateOfBirth)
    if (dobDate.getTime() > Date.now()) {
      return NextResponse.json({ ok: false, error: "DOB in the future" }, { status: 400 })
    }

    const intent = getIntent(intentId)
    if (!intent) {
      return NextResponse.json({ ok: false, error: "intent not found or expired" }, { status: 404 })
    }

    const network = getNetworkInfo()

    // Make sure the seal exists. If it doesn't (PWA forgot to call /api/seal/init),
    // initialize it now — relayer pays.
    const passkeyIdHashBytes = hexToBytes(intent.passkeyIdHash)
    const sealBefore = await getVerifiedSeal(passkeyIdHashBytes)
    if (!sealBefore.account) {
      await relayInitializeSeal(passkeyIdHashBytes)
    }

    const tier = (minimumAgeTier ?? getRequiredAge()) as 14 | 16 | 18
    const ageYears = computeAgeYears(dateOfBirth)

    const vc: VerifiableCredential = {
      schema: "zero-leak.vc/v1",
      issuer: network.authorityPubkey,
      subject: intent.passkeyIdHash,
      dateOfBirth,
      issuedAt: new Date().toISOString(),
      minimumAgeTier: tier,
      nonce: generateNonce(),
    }
    const vcHashBytes = await computeVcHash(vc)
    const vcHashHex = bytesToHex(vcHashBytes)

    const setResult = await relaySetVerifiedSeal(passkeyIdHashBytes, vcHashBytes)

    intent.status = "verified"
    intent.vc = vc
    intent.vcHash = vcHashHex
    intent.txSignature = setResult.signature
    updateIntent(intent)

    return NextResponse.json({
      ok: true,
      intentId,
      pda: setResult.pda,
      vcHash: vcHashHex,
      txSignature: setResult.signature,
      ageYears,
      meetsTier: ageYears >= tier,
      tier,
    })
  } catch (err) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 })
  }
}
