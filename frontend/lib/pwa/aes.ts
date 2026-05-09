/**
 * Web Crypto AES-GCM helpers for the PWA's local "vault".
 *
 * Design choices:
 *   - The AES key is generated inside the browser as `extractable: false`,
 *     so JS code can encrypt/decrypt with it but never read the raw key bytes.
 *   - The non-extractable CryptoKey is stored as a structured-cloned object
 *     directly inside IndexedDB (browsers support this), so it survives reloads
 *     without ever being serializable.
 *   - Each encryption uses a fresh random 12-byte IV.
 *   - AAD (passkey_id_hash) binds the ciphertext to the user's identity,
 *     defeating cross-user clone attacks.
 */

const AES_PARAMS = { name: "AES-GCM", length: 256 } as const

export type Ciphertext = {
  iv: Uint8Array
  ciphertext: Uint8Array
  /** Hex-encoded passkey_id_hash bound as AAD. */
  aad: string
  /** Schema marker for forward compatibility. */
  v: 1
}

export async function generateVaultKey(): Promise<CryptoKey> {
  return globalThis.crypto.subtle.generateKey(AES_PARAMS, /* extractable */ false, [
    "encrypt",
    "decrypt",
  ])
}

export async function encryptJson(
  key: CryptoKey,
  plaintext: unknown,
  aadHex: string,
): Promise<Ciphertext> {
  const iv = new Uint8Array(12)
  globalThis.crypto.getRandomValues(iv)
  const data = new TextEncoder().encode(JSON.stringify(plaintext))
  const aad = hexToBytes(aadHex)
  const buf = await globalThis.crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad },
    key,
    data,
  )
  return { iv, ciphertext: new Uint8Array(buf), aad: aadHex, v: 1 }
}

export async function decryptJson<T = unknown>(
  key: CryptoKey,
  payload: Ciphertext,
): Promise<T> {
  const aad = hexToBytes(payload.aad)
  const buf = await globalThis.crypto.subtle.decrypt(
    { name: "AES-GCM", iv: payload.iv, additionalData: aad },
    key,
    payload.ciphertext,
  )
  const text = new TextDecoder().decode(new Uint8Array(buf))
  return JSON.parse(text) as T
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith("0x") ? hex.slice(2) : hex
  const out = new Uint8Array(clean.length / 2)
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(clean.substr(i * 2, 2), 16)
  }
  return out
}
