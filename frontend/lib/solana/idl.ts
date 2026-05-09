/**
 * IDL for the deployed Anchor program "zero_leak".
 * Address is duplicated in lib/env.getProgramId() for runtime overrides.
 */
export const ZERO_LEAK_IDL = {
  address: "Gs1VdZFSwAqkyNhTx5nzR4wALsS28qEPZb3SF44cDzpr",
  metadata: {
    name: "zero_leak",
    version: "0.1.0",
    spec: "0.1.0",
    description: "Static Anchor of Trust for off-chain age verification.",
  },
  instructions: [
    {
      name: "initialize_seal",
      discriminator: [46, 253, 182, 25, 233, 178, 29, 102],
      accounts: [
        { name: "verified_seal", writable: true },
        { name: "program_config" },
        { name: "payer", writable: true, signer: true },
        { name: "system_program" },
      ],
      args: [{ name: "passkey_id_hash", type: { array: ["u8", 32] } }],
    },
    {
      name: "set_verified_seal",
      discriminator: [174, 111, 118, 213, 42, 210, 212, 198],
      accounts: [
        { name: "verified_seal", writable: true },
        { name: "program_config" },
        { name: "authority", signer: true },
      ],
      args: [{ name: "vc_hash", type: { array: ["u8", 32] } }],
    },
    {
      name: "revoke_seal",
      discriminator: [188, 60, 180, 173, 242, 76, 128, 31],
      accounts: [
        { name: "verified_seal", writable: true },
        { name: "program_config" },
        { name: "authority", signer: true },
      ],
      args: [],
    },
  ],
  accounts: [
    { name: "VerifiedSeal", discriminator: [230, 131, 57, 24, 41, 183, 87, 147] },
    { name: "ProgramConfig", discriminator: [196, 210, 90, 231, 144, 149, 140, 63] },
  ],
} as const

export const SEED_VERIFIED_SEAL = new TextEncoder().encode("verified-seal")
export const SEED_PROGRAM_CONFIG = new TextEncoder().encode("config")

export const STATUS_PENDING = 0
export const STATUS_VERIFIED = 1
export const STATUS_REVOKED = 2

export type SealStatus = 0 | 1 | 2

export function statusLabel(status: number): string {
  switch (status) {
    case STATUS_PENDING:
      return "PENDING"
    case STATUS_VERIFIED:
      return "VERIFIED"
    case STATUS_REVOKED:
      return "REVOKED"
    default:
      return "UNKNOWN"
  }
}
