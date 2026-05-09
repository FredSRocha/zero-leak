import { PublicKey } from "@solana/web3.js"
import { SEED_PROGRAM_CONFIG, SEED_VERIFIED_SEAL } from "./idl"
import { getProgramId } from "../env"

export function getProgramPubkey(): PublicKey {
  return new PublicKey(getProgramId())
}

export function deriveProgramConfigPda(programId: PublicKey = getProgramPubkey()): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([SEED_PROGRAM_CONFIG], programId)
}

/**
 * Derives the VerifiedSeal PDA for a given passkey_id_hash.
 * Seeds = [b"verified-seal", passkey_id_hash]
 */
export function deriveVerifiedSealPda(
  passkeyIdHash: Uint8Array,
  programId: PublicKey = getProgramPubkey(),
): [PublicKey, number] {
  if (passkeyIdHash.length !== 32) {
    throw new Error(`passkey_id_hash must be 32 bytes, got ${passkeyIdHash.length}`)
  }
  return PublicKey.findProgramAddressSync([SEED_VERIFIED_SEAL, passkeyIdHash], programId)
}
