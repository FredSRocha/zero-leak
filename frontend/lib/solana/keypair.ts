import { Keypair } from "@solana/web3.js"
import bs58 from "bs58"

/**
 * Loads the program authority's Keypair from the AUTHORITY_KEYPAIR env var.
 *
 * Accepted formats (auto-detected):
 *   1. JSON byte array, e.g. "[12, 34, 56, ...]" (the Solana CLI default)
 *   2. Base58 encoded secret key (88 chars typically)
 *   3. Base64 encoded 64-byte secret key
 *
 * The keypair acts as BOTH:
 *   - the program authority (for set_verified_seal / revoke_seal)
 *   - the payer/relayer for initialize_seal (pays rent on user's behalf)
 *
 * NEVER commit this key. Always keep it in environment variables / secret store.
 */
export function loadAuthorityKeypair(): Keypair {
  const raw = process.env.AUTHORITY_KEYPAIR?.trim()
  if (!raw) {
    throw new Error(
      "AUTHORITY_KEYPAIR is not set. Provide a JSON byte array, base58, or base64 encoded 64-byte secret key.",
    )
  }
  return parseAuthorityKeypair(raw)
}

export function tryLoadAuthorityKeypair(): Keypair | null {
  try {
    return loadAuthorityKeypair()
  } catch {
    return null
  }
}

export function parseAuthorityKeypair(raw: string): Keypair {
  const trimmed = raw.trim()

  // Format 1: JSON byte array
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch (err) {
      throw new Error(`AUTHORITY_KEYPAIR looks like JSON but failed to parse: ${(err as Error).message}`)
    }
    if (!Array.isArray(parsed)) {
      throw new Error("AUTHORITY_KEYPAIR JSON must be an array of bytes.")
    }
    const bytes = Uint8Array.from(parsed as number[])
    return keypairFromSecret(bytes, "json-array")
  }

  // Format 2: Base58
  // Format 3: Base64
  // Heuristic: try base58 first (Solana CLI compatible), then base64.
  const fromBase58 = tryDecodeBase58(trimmed)
  if (fromBase58 && (fromBase58.length === 64 || fromBase58.length === 32)) {
    return keypairFromSecret(fromBase58, "base58")
  }

  const fromBase64 = tryDecodeBase64(trimmed)
  if (fromBase64 && (fromBase64.length === 64 || fromBase64.length === 32)) {
    return keypairFromSecret(fromBase64, "base64")
  }

  throw new Error(
    "AUTHORITY_KEYPAIR could not be decoded. Expected JSON byte array, base58, or base64 64-byte secret key.",
  )
}

function tryDecodeBase58(value: string): Uint8Array | null {
  try {
    return bs58.decode(value)
  } catch {
    return null
  }
}

function tryDecodeBase64(value: string): Uint8Array | null {
  try {
    if (typeof Buffer !== "undefined") {
      const buf = Buffer.from(value, "base64")
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
    }
    const binary = atob(value)
    const out = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
    return out
  } catch {
    return null
  }
}

function keypairFromSecret(secret: Uint8Array, source: string): Keypair {
  if (secret.length === 64) {
    return Keypair.fromSecretKey(secret)
  }
  if (secret.length === 32) {
    return Keypair.fromSeed(secret)
  }
  throw new Error(`AUTHORITY_KEYPAIR (${source}) has invalid length ${secret.length}, expected 32 or 64 bytes.`)
}
