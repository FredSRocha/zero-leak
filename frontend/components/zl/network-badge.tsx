"use client"
import useSWR from "swr"
import { cn } from "@/lib/utils"
import { Circle } from "lucide-react"

type NetworkResp = {
  ok: boolean
  network?: {
    rpcUrl: string
    environment: "localnet" | "devnet" | "testnet" | "mainnet" | "custom"
    programId: string
    authorityPubkey: string | null
    authorityConfigured: boolean
  }
  programConfig?: { reachable: boolean }
  error?: string
}

const fetcher = (url: string) => fetch(url).then((r) => r.json())

export function NetworkBadge() {
  const { data } = useSWR<NetworkResp>("/api/program", fetcher, { refreshInterval: 30_000 })

  const env = data?.network?.environment ?? "…"
  const ok = data?.ok ?? false
  const reachable = data?.programConfig?.reachable ?? true
  const authorityConfigured = data?.network?.authorityConfigured ?? false

  // Healthy = relayer keypair set AND RPC reachable
  const healthy = ok && reachable && authorityConfigured

  const dotClass = !ok
    ? "text-muted-foreground"
    : !reachable || !authorityConfigured
      ? "text-amber-400"
      : env === "localnet"
        ? "text-amber-400"
        : env === "devnet" || env === "mainnet"
          ? "text-primary"
          : "text-muted-foreground"

  const title = !ok
    ? "Relayer error"
    : !authorityConfigured
      ? "AUTHORITY_KEYPAIR is not set on the relayer"
      : !reachable
        ? "Relayer cannot reach the RPC endpoint"
        : `Connected to ${env}`

  return (
    <div
      className="flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-mono"
      title={title}
      aria-label={title}
    >
      <Circle className={cn("h-2 w-2 fill-current", dotClass)} aria-hidden="true" />
      <span className="uppercase tracking-wider text-muted-foreground">solana</span>
      <span className="text-foreground">{env}</span>
      {!healthy && ok ? (
        <span className="text-amber-400">{!authorityConfigured ? "no key" : "rpc"}</span>
      ) : null}
    </div>
  )
}
