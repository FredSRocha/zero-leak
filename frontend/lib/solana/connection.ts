import { Connection, type Commitment, type ConnectionConfig } from "@solana/web3.js"
import { getSolanaRpcUrl } from "../env"

let cachedConnection: Connection | null = null
let cachedRpcUrl: string | null = null

/**
 * Returns a singleton Solana Connection resolved from `SOLANA_RPC_URL`.
 * If the env var changes between hot-reloads (dev), the cache is refreshed.
 */
export function getConnection(commitment: Commitment = "confirmed"): Connection {
  const rpcUrl = getSolanaRpcUrl()
  if (!cachedConnection || cachedRpcUrl !== rpcUrl) {
    const config: ConnectionConfig = {
      commitment,
      confirmTransactionInitialTimeout: 60_000,
    }
    cachedConnection = new Connection(rpcUrl, config)
    cachedRpcUrl = rpcUrl
  }
  return cachedConnection
}

export function getActiveRpcUrl(): string {
  return getSolanaRpcUrl()
}
