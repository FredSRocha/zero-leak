/**
 * Server-side environment helpers.
 *
 * The application MUST work seamlessly across:
 *   - localnet  (solana-test-validator, http://127.0.0.1:8899)
 *   - devnet    (Helius / official devnet RPC)
 *   - mainnet   (any production RPC URL)
 *
 * No URL is ever hard-coded: everything flows through env vars.
 */

const FALLBACK_LOCALNET_RPC = "http://127.0.0.1:8899";

export type SolanaEnvironment =
  | "localnet"
  | "devnet"
  | "testnet"
  | "mainnet"
  | "custom";

export function getSolanaRpcUrl(): string {
  // Single source of truth. If unset on the server, default to localnet so dev
  // workflows with `solana-test-validator` keep working.
  return process.env.SOLANA_RPC_URL?.trim() || FALLBACK_LOCALNET_RPC;
}

export function detectSolanaEnvironment(
  rpcUrl: string = getSolanaRpcUrl(),
): SolanaEnvironment {
  const url = rpcUrl.toLowerCase();
  if (url.includes("127.0.0.1") || url.includes("localhost")) return "localnet";
  if (url.includes("devnet")) return "devnet";
  if (url.includes("testnet")) return "testnet";
  if (url.includes("mainnet") || url.includes("mainnet-beta")) return "mainnet";
  return "custom";
}

export function getProgramId(): string {
  // Hard-coded in the Anchor program (declare_id!), but exposed here for transparency.
  // Override via env if redeploying to a different address.
  return (
    process.env.NEXT_PUBLIC_PROGRAM_ID?.trim() ||
    "Gs1VdZFSwAqkyNhTx5nzR4wALsS28qEPZb3SF44cDzpr"
  );
}

export function getRequiredAge(): 14 | 16 | 18 {
  const raw = Number(process.env.REQUIRED_AGE ?? 18);
  if (raw === 14 || raw === 16 || raw === 18) return raw;
  return 18;
}

export function getRpId(): string {
  // WebAuthn Relying Party ID. Falls back to "localhost" for dev.
  return process.env.NEXT_PUBLIC_WEBAUTHN_RP_ID?.trim() || "localhost";
}

export function getRpName(): string {
  return process.env.WEBAUTHN_RP_NAME?.trim() || "Zero Leak";
}

export function getExpectedOrigins(): string[] {
  const raw = process.env.NEXT_PUBLIC_WEBAUTHN_ORIGINS?.trim();
  if (raw)
    return raw
      .split(",")
      .map((o) => o.trim())
      .filter(Boolean);
  // Reasonable dev defaults
  return ["http://localhost:3000", "https://localhost:3000"];
}

export function getJwtSecret(): Uint8Array {
  const raw = process.env.SESSION_JWT_SECRET?.trim();
  if (!raw) {
    // Deterministic dev fallback. NEVER deploy without setting SESSION_JWT_SECRET.
    return new TextEncoder().encode(
      "zero-leak-dev-secret-change-me-in-production",
    );
  }
  return new TextEncoder().encode(raw);
}
