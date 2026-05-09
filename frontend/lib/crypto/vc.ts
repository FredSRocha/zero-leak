import { sha256 } from "./hash"

/**
 * Verifiable Credential issued in-person by the KYC operator.
 * Contains DOB plaintext (only ever stored encrypted on the user's device).
 *
 * The on-chain anchor is the SHA-256 of the canonical JSON of this object.
 */
export type VerifiableCredential = {
  /** Schema/version tag. */
  schema: "zero-leak.vc/v1"
  /** Issuer = the relayer/authority pubkey (base58). */
  issuer: string
  /** Subject = passkey_id_hash hex (the on-chain PDA seed material). */
  subject: string
  /** ISO date string YYYY-MM-DD. */
  dateOfBirth: string
  /** ISO timestamp of issuance. */
  issuedAt: string
  /** Required age tier this VC was issued for (14 / 16 / 18). */
  minimumAgeTier: 14 | 16 | 18
  /** Random nonce so two VCs for the same person never collide. */
  nonce: string
}

/**
 * Canonicalizes a VC to a deterministic JSON string before hashing.
 * Keys are sorted lexicographically; whitespace is removed.
 *
 * Both server and client MUST use this exact function so the resulting
 * vc_hash matches across boundaries.
 */
export function canonicalizeVc(vc: VerifiableCredential): string {
  return canonicalize(vc as unknown as Record<string, unknown>)
}

function canonicalize(value: unknown): string {
  if (value === null) return "null"
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("non-finite number not allowed in canonical JSON")
    return JSON.stringify(value)
  }
  if (typeof value === "string" || typeof value === "boolean") {
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    return "[" + value.map(canonicalize).join(",") + "]"
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>
    const keys = Object.keys(obj).sort()
    return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalize(obj[k])).join(",") + "}"
  }
  throw new Error(`Unsupported value type in canonical JSON: ${typeof value}`)
}

export async function computeVcHash(vc: VerifiableCredential): Promise<Uint8Array> {
  return sha256(canonicalizeVc(vc))
}

export function generateNonce(): string {
  const bytes = new Uint8Array(16)
  globalThis.crypto.getRandomValues(bytes)
  let out = ""
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, "0")
  return out
}
