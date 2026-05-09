import "server-only"
import {
  ComputeBudgetProgram,
  type Keypair,
  PublicKey,
  Transaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js"
import { getConnection, getActiveRpcUrl } from "../solana/connection"
import { loadAuthorityKeypair, tryLoadAuthorityKeypair } from "../solana/keypair"
import {
  buildInitializeSealIx,
  buildRevokeSealIx,
  buildSetVerifiedSealIx,
} from "../solana/instructions"
import {
  decodeProgramConfig,
  decodeVerifiedSeal,
  type VerifiedSealAccount,
} from "../solana/decode"
import { deriveProgramConfigPda, deriveVerifiedSealPda, getProgramPubkey } from "../solana/pdas"
import { detectSolanaEnvironment } from "../env"

let cachedAuthority: Keypair | null = null
function getAuthority(): Keypair {
  if (!cachedAuthority) cachedAuthority = loadAuthorityKeypair()
  return cachedAuthority
}

export type NetworkInfo = {
  rpcUrl: string
  environment: ReturnType<typeof detectSolanaEnvironment>
  programId: string
  authorityPubkey: string | null
  authorityConfigured: boolean
}

export function getNetworkInfo(): NetworkInfo {
  const rpcUrl = getActiveRpcUrl()
  // Use the non-throwing variant so the route still resolves even when
  // AUTHORITY_KEYPAIR has not been configured yet.
  const authority = tryLoadAuthorityKeypair()
  return {
    rpcUrl,
    environment: detectSolanaEnvironment(rpcUrl),
    programId: getProgramPubkey().toBase58(),
    authorityPubkey: authority?.publicKey.toBase58() ?? null,
    authorityConfigured: !!authority,
  }
}

/**
 * Sends a transaction signed by the relayer authority.
 * Includes a small priority fee to play nicely on devnet/mainnet.
 */
async function sendWithAuthority(
  ixs: Parameters<Transaction["add"]>,
  label: string,
): Promise<string> {
  const conn = getConnection("confirmed")
  const authority = getAuthority()
  const tx = new Transaction()
  tx.add(
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1_000 }),
    ...ixs,
  )
  try {
    const sig = await sendAndConfirmTransaction(conn, tx, [authority], {
      commitment: "confirmed",
      skipPreflight: false,
      maxRetries: 3,
    })
    return sig
  } catch (err) {
    const message = (err as Error).message ?? String(err)
    throw new Error(`Solana ${label} failed: ${message}`)
  }
}

/**
 * Phase 1 — Relayer pays to create the user's VerifiedSeal PDA in PENDING state.
 * Idempotent: if the PDA already exists, returns its current state without throwing.
 */
export async function relayInitializeSeal(passkeyIdHash: Uint8Array): Promise<{
  signature: string | null
  pda: string
  alreadyInitialized: boolean
  account: VerifiedSealAccount | null
}> {
  const conn = getConnection()
  const authority = getAuthority()
  const [sealPda] = deriveVerifiedSealPda(passkeyIdHash)

  const existing = await conn.getAccountInfo(sealPda, "confirmed")
  if (existing) {
    let account: VerifiedSealAccount | null = null
    try {
      account = decodeVerifiedSeal(new Uint8Array(existing.data))
    } catch {
      /* corrupt account; fall through */
    }
    return {
      signature: null,
      pda: sealPda.toBase58(),
      alreadyInitialized: true,
      account,
    }
  }

  const ix = buildInitializeSealIx({
    passkeyIdHash,
    payer: authority.publicKey,
  })
  const sig = await sendWithAuthority([ix], "initialize_seal")

  const accountInfo = await conn.getAccountInfo(sealPda, "confirmed")
  const account = accountInfo ? decodeVerifiedSeal(new Uint8Array(accountInfo.data)) : null
  return { signature: sig, pda: sealPda.toBase58(), alreadyInitialized: false, account }
}

/**
 * Phase 1 — Anchors the VC SHA-256 hash on-chain.
 */
export async function relaySetVerifiedSeal(
  passkeyIdHash: Uint8Array,
  vcHash: Uint8Array,
): Promise<{ signature: string; pda: string; account: VerifiedSealAccount | null }> {
  const conn = getConnection()
  const authority = getAuthority()
  const ix = buildSetVerifiedSealIx({
    passkeyIdHash,
    vcHash,
    authority: authority.publicKey,
  })
  const sig = await sendWithAuthority([ix], "set_verified_seal")
  const [sealPda] = deriveVerifiedSealPda(passkeyIdHash)
  const accountInfo = await conn.getAccountInfo(sealPda, "confirmed")
  const account = accountInfo ? decodeVerifiedSeal(new Uint8Array(accountInfo.data)) : null
  return { signature: sig, pda: sealPda.toBase58(), account }
}

export async function relayRevokeSeal(passkeyIdHash: Uint8Array): Promise<string> {
  const authority = getAuthority()
  const ix = buildRevokeSealIx({ passkeyIdHash, authority: authority.publicKey })
  return sendWithAuthority([ix], "revoke_seal")
}

/**
 * Reads the current state of a VerifiedSeal PDA via RPC.
 * Returns null if the PDA does not exist.
 */
export async function getVerifiedSeal(
  passkeyIdHash: Uint8Array,
): Promise<{ pda: string; account: VerifiedSealAccount | null }> {
  const [sealPda] = deriveVerifiedSealPda(passkeyIdHash)
  const conn = getConnection()
  const info = await conn.getAccountInfo(sealPda, "confirmed")
  if (!info) return { pda: sealPda.toBase58(), account: null }
  try {
    const account = decodeVerifiedSeal(new Uint8Array(info.data))
    return { pda: sealPda.toBase58(), account }
  } catch {
    return { pda: sealPda.toBase58(), account: null }
  }
}

export async function getProgramConfigState(): Promise<{
  pda: string
  exists: boolean
  authority: string | null
  paused: boolean | null
  reachable: boolean
  rpcError?: string
}> {
  const [configPda] = deriveProgramConfigPda()
  const conn = getConnection()
  let info
  try {
    info = await conn.getAccountInfo(configPda, "confirmed")
  } catch (err) {
    // RPC unreachable (e.g. localnet without solana-test-validator running) —
    // this is expected during early bring-up, so we surface it without throwing.
    return {
      pda: configPda.toBase58(),
      exists: false,
      authority: null,
      paused: null,
      reachable: false,
      rpcError: (err as Error).message,
    }
  }
  if (!info) {
    return { pda: configPda.toBase58(), exists: false, authority: null, paused: null, reachable: true }
  }
  try {
    const cfg = decodeProgramConfig(new Uint8Array(info.data))
    return {
      pda: configPda.toBase58(),
      exists: true,
      authority: new PublicKey(cfg.authority).toBase58(),
      paused: cfg.paused,
      reachable: true,
    }
  } catch {
    return {
      pda: configPda.toBase58(),
      exists: true,
      authority: null,
      paused: null,
      reachable: true,
    }
  }
}
