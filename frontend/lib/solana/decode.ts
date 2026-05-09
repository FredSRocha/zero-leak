import { ZERO_LEAK_IDL, type SealStatus } from "./idl"

export type VerifiedSealAccount = {
  passkeyIdHash: Uint8Array
  vcHash: Uint8Array
  status: SealStatus
  bump: number
  initializedAt: bigint
  verifiedAt: bigint
  revokedAt: bigint
  verificationCounter: bigint
  version: number
}

export type ProgramConfigAccount = {
  authority: Uint8Array // 32 bytes
  paused: boolean
  bump: number
  version: number
}

const VERIFIED_SEAL_DISC = Uint8Array.from(
  ZERO_LEAK_IDL.accounts.find((a) => a.name === "VerifiedSeal")!.discriminator as readonly number[],
)

const PROGRAM_CONFIG_DISC = Uint8Array.from(
  ZERO_LEAK_IDL.accounts.find((a) => a.name === "ProgramConfig")!.discriminator as readonly number[],
)

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/**
 * Decodes a VerifiedSeal account (Borsh, Anchor account layout).
 * Layout: [8 disc][32 passkey_id_hash][32 vc_hash][1 status][1 bump]
 *         [8 initialized_at i64 LE][8 verified_at i64 LE][8 revoked_at i64 LE]
 *         [8 verification_counter u64 LE][1 version] = 107 bytes
 */
export function decodeVerifiedSeal(data: Uint8Array): VerifiedSealAccount {
  if (data.length < 107) {
    throw new Error(`VerifiedSeal account too small: ${data.length} bytes`)
  }
  const disc = data.subarray(0, 8)
  if (!bytesEqual(disc, VERIFIED_SEAL_DISC)) {
    throw new Error("VerifiedSeal discriminator mismatch")
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  let off = 8
  const passkeyIdHash = data.slice(off, off + 32); off += 32
  const vcHash = data.slice(off, off + 32); off += 32
  const status = data[off] as SealStatus; off += 1
  const bump = data[off]; off += 1
  const initializedAt = view.getBigInt64(off, true); off += 8
  const verifiedAt = view.getBigInt64(off, true); off += 8
  const revokedAt = view.getBigInt64(off, true); off += 8
  const verificationCounter = view.getBigUint64(off, true); off += 8
  const version = data[off]

  return {
    passkeyIdHash,
    vcHash,
    status,
    bump,
    initializedAt,
    verifiedAt,
    revokedAt,
    verificationCounter,
    version,
  }
}

export function decodeProgramConfig(data: Uint8Array): ProgramConfigAccount {
  if (data.length < 8 + 32 + 1 + 1 + 1) {
    throw new Error(`ProgramConfig account too small: ${data.length} bytes`)
  }
  const disc = data.subarray(0, 8)
  if (!bytesEqual(disc, PROGRAM_CONFIG_DISC)) {
    throw new Error("ProgramConfig discriminator mismatch")
  }
  let off = 8
  const authority = data.slice(off, off + 32); off += 32
  const paused = data[off] !== 0; off += 1
  const bump = data[off]; off += 1
  const version = data[off]

  return { authority, paused, bump, version }
}

/** True if the seal's vc_hash is the zero-hash (i.e. not anchored). */
export function isVcHashZero(seal: VerifiedSealAccount): boolean {
  for (let i = 0; i < seal.vcHash.length; i++) if (seal.vcHash[i] !== 0) return false
  return true
}
