/**
 * Universal SHA-256 + hex helpers. Works in Node.js (server) and browsers (PWA).
 * On the server we use node:crypto for performance; in the browser we fall back
 * to Web Crypto SubtleCrypto.
 */

export async function sha256(input: Uint8Array | string): Promise<Uint8Array> {
  const data = typeof input === "string" ? new TextEncoder().encode(input) : input

  // Prefer Web Crypto when available (browser + modern Node).
  if (typeof globalThis.crypto?.subtle?.digest === "function") {
    const buf = await globalThis.crypto.subtle.digest("SHA-256", data)
    return new Uint8Array(buf)
  }

  // Node fallback (older runtimes).
  const { createHash } = await import("node:crypto")
  const h = createHash("sha256")
  h.update(Buffer.from(data))
  return new Uint8Array(h.digest())
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = ""
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0")
  }
  return out
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith("0x") ? hex.slice(2) : hex
  if (clean.length % 2 !== 0) throw new Error("hex string must have even length")
  const out = new Uint8Array(clean.length / 2)
  for (let i = 0; i < out.length; i++) {
    const byte = Number.parseInt(clean.substr(i * 2, 2), 16)
    if (Number.isNaN(byte)) throw new Error("invalid hex string")
    out[i] = byte
  }
  return out
}

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

/** Short hex preview for UI: first 6 + last 4 chars. */
export function shortHex(bytes: Uint8Array | string): string {
  const hex = typeof bytes === "string" ? bytes : bytesToHex(bytes)
  if (hex.length <= 14) return hex
  return `${hex.slice(0, 6)}…${hex.slice(-4)}`
}
