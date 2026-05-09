import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js"
import { ZERO_LEAK_IDL } from "./idl"
import { deriveProgramConfigPda, deriveVerifiedSealPda, getProgramPubkey } from "./pdas"

function discriminatorFor(name: string): Uint8Array {
  const ix = ZERO_LEAK_IDL.instructions.find((i) => i.name === name)
  if (!ix) throw new Error(`Unknown instruction: ${name}`)
  return Uint8Array.from(ix.discriminator as readonly number[])
}

function encodeHashArg(disc: Uint8Array, hash: Uint8Array): Buffer {
  if (hash.length !== 32) throw new Error("hash arg must be exactly 32 bytes")
  const out = new Uint8Array(8 + 32)
  out.set(disc, 0)
  out.set(hash, 8)
  return Buffer.from(out)
}

/**
 * Builds the `initialize_seal` instruction.
 * The payer (= relayer's authority keypair) covers the rent for the new PDA.
 */
export function buildInitializeSealIx(args: {
  passkeyIdHash: Uint8Array
  payer: PublicKey
}): TransactionInstruction {
  const programId = getProgramPubkey()
  const [verifiedSealPda] = deriveVerifiedSealPda(args.passkeyIdHash, programId)
  const [programConfigPda] = deriveProgramConfigPda(programId)

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: verifiedSealPda, isSigner: false, isWritable: true },
      { pubkey: programConfigPda, isSigner: false, isWritable: false },
      { pubkey: args.payer, isSigner: true, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: encodeHashArg(discriminatorFor("initialize_seal"), args.passkeyIdHash),
  })
}

/**
 * Builds the `set_verified_seal` instruction (anchors VC SHA-256 on-chain).
 * The authority must match `program_config.authority`.
 */
export function buildSetVerifiedSealIx(args: {
  passkeyIdHash: Uint8Array
  vcHash: Uint8Array
  authority: PublicKey
}): TransactionInstruction {
  const programId = getProgramPubkey()
  const [verifiedSealPda] = deriveVerifiedSealPda(args.passkeyIdHash, programId)
  const [programConfigPda] = deriveProgramConfigPda(programId)

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: verifiedSealPda, isSigner: false, isWritable: true },
      { pubkey: programConfigPda, isSigner: false, isWritable: false },
      { pubkey: args.authority, isSigner: true, isWritable: false },
    ],
    data: encodeHashArg(discriminatorFor("set_verified_seal"), args.vcHash),
  })
}

/**
 * Builds the `revoke_seal` instruction.
 */
export function buildRevokeSealIx(args: {
  passkeyIdHash: Uint8Array
  authority: PublicKey
}): TransactionInstruction {
  const programId = getProgramPubkey()
  const [verifiedSealPda] = deriveVerifiedSealPda(args.passkeyIdHash, programId)
  const [programConfigPda] = deriveProgramConfigPda(programId)

  return new TransactionInstruction({
    programId,
    keys: [
      { pubkey: verifiedSealPda, isSigner: false, isWritable: true },
      { pubkey: programConfigPda, isSigner: false, isWritable: false },
      { pubkey: args.authority, isSigner: true, isWritable: false },
    ],
    data: Buffer.from(discriminatorFor("revoke_seal")),
  })
}
