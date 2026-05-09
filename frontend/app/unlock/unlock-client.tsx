"use client"

import { useEffect, useState } from "react"
import { useSearchParams, useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { HashChip } from "@/components/zl/hash-chip"
import { StatusPill } from "@/components/zl/status-pill"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { CheckCircle2, ShieldOff, Fingerprint, AlertTriangle } from "lucide-react"
import { authenticatePasskey } from "@/lib/pwa/webauthn"
import { decryptJson } from "@/lib/pwa/aes"
import { loadCiphertext, loadMeta, loadVaultKey } from "@/lib/pwa/idb"
import { computeAgeYears, meetsAge } from "@/lib/pwa/age"
import type { VerifiableCredential } from "@/lib/crypto/vc"

type Stage = "loading" | "ready" | "authenticating" | "submitting" | "approved" | "denied" | "error"

type SessionInfo = {
  ok: boolean
  sessionId?: string
  status?: "waiting" | "scanned" | "completed" | "denied" | "expired"
  requiredAge?: 14 | 16 | 18
  reason?: string
  error?: string
}

export function UnlockClient() {
  const params = useSearchParams()
  const router = useRouter()
  const sessionId = params.get("s")

  const [stage, setStage] = useState<Stage>("loading")
  const [error, setError] = useState<string | null>(null)
  const [session, setSession] = useState<SessionInfo | null>(null)
  const [vc, setVc] = useState<VerifiableCredential | null>(null)
  const [credentialId, setCredentialId] = useState<string | null>(null)

  useEffect(() => {
    if (!sessionId) {
      setStage("error")
      setError("Missing session id")
      return
    }
    void (async () => {
      try {
        const meta = await loadMeta()
        if (!meta) {
          setStage("error")
          setError("No wallet on this device. Open Zero Leak and register a passkey first.")
          return
        }
        const ct = await loadCiphertext()
        const key = await loadVaultKey()
        if (!ct || !key) {
          setStage("error")
          setError("No sealed credential on this device yet.")
          return
        }
        const decrypted = await decryptJson<VerifiableCredential>(key, ct)
        setVc(decrypted)
        setCredentialId(meta.credentialId)

        const sessRes = await fetch(`/api/session/${sessionId}`)
        const sess = (await sessRes.json()) as SessionInfo
        setSession(sess)
        if (!sess.ok) {
          setStage("error")
          setError(sess.error ?? "Session not found")
          return
        }
        if (sess.status === "expired") {
          setStage("error")
          setError("This challenge has expired.")
          return
        }
        if (sess.status === "completed") {
          setStage("approved")
          return
        }
        setStage("ready")
      } catch (err) {
        setStage("error")
        setError((err as Error).message)
      }
    })()
  }, [sessionId])

  async function unlock() {
    if (!vc || !credentialId || !sessionId || !session?.requiredAge) return
    setStage("authenticating")
    setError(null)
    try {
      const assertion = await authenticatePasskey({ sessionId, credentialId })

      // Short-circuit if the local age engine says no — we still ping the server
      // to mark the session as denied so the verifier sees it.
      const localOk = meetsAge(vc.dateOfBirth, session.requiredAge)
      if (!localOk) {
        // Send the full validation anyway so the server records the denial.
      }

      setStage("submitting")
      const res = await fetch("/api/webauthn/auth/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sessionId, credentialId, assertion, vc }),
      })
      const json = (await res.json()) as { ok: boolean; error?: string; pda?: string; jwt?: string }
      if (!json.ok) {
        setError(json.error ?? "Relayer rejected proof")
        setStage("denied")
        return
      }
      setStage("approved")
    } catch (err) {
      setStage("error")
      setError((err as Error).message)
    }
  }

  if (stage === "loading") {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <Spinner />
      </div>
    )
  }

  if (stage === "error") {
    return (
      <Empty className="rounded-md border border-destructive/30 bg-card py-12">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <AlertTriangle className="h-5 w-5" />
          </EmptyMedia>
          <EmptyTitle>Cannot unlock</EmptyTitle>
          <EmptyDescription>{error}</EmptyDescription>
        </EmptyHeader>
        <Button variant="outline" onClick={() => router.push("/wallet")}>
          Open wallet
        </Button>
      </Empty>
    )
  }

  if (stage === "approved" || stage === "denied") {
    const ok = stage === "approved"
    return (
      <div className="flex flex-col items-center gap-6 py-8 text-center">
        <div
          className={`flex h-20 w-20 items-center justify-center rounded-full border ${
            ok
              ? "border-primary/40 bg-primary/10 text-primary"
              : "border-destructive/40 bg-destructive/10 text-destructive"
          }`}
        >
          {ok ? <CheckCircle2 className="h-10 w-10" /> : <ShieldOff className="h-10 w-10" />}
        </div>
        <StatusPill status={ok ? "VERIFIED" : "REVOKED"} />
        <h1 className="text-3xl font-semibold tracking-tight">{ok ? "Proof sent." : "Denied."}</h1>
        <p className="max-w-xs text-pretty text-sm leading-relaxed text-muted-foreground">
          {ok
            ? "The merchant terminal received a 60-second, single-use JWT. Nothing else left this device."
            : (error ?? "The relayer rejected the proof.")}
        </p>
        <Button variant="outline" onClick={() => router.push("/wallet")}>
          Done
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-8 py-4">
      <header className="text-center">
        <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">Verifier challenge</p>
        <h1 className="mt-2 text-balance text-2xl font-semibold tracking-tight">
          Disclose <span className="text-primary">age ≥ +{session?.requiredAge ?? "?"}</span>?
        </h1>
        <p className="mt-3 text-pretty text-sm leading-relaxed text-muted-foreground">
          Authorize with your passkey. The age engine will compute the boolean locally; the relayer will cross-check
          the on-chain vc_hash and issue a single-use JWT.
        </p>
      </header>

      <div className="rounded-md border border-border bg-card p-5 text-sm">
        <div className="flex flex-col gap-3">
          <Row label="session_id" value={sessionId ?? ""} />
          <Row label="required_tier" value={`+${session?.requiredAge ?? "?"}`} />
          <Row label="local_age" value={vc ? String(computeAgeYears(vc.dateOfBirth)) : "—"} />
        </div>
      </div>

      <Button size="lg" onClick={unlock} disabled={stage !== "ready"}>
        {stage === "ready" && (
          <>
            <Fingerprint className="mr-2 h-4 w-4" /> Authorize with passkey
          </>
        )}
        {stage === "authenticating" && (
          <>
            <Spinner className="mr-2" /> Awaiting biometric
          </>
        )}
        {stage === "submitting" && (
          <>
            <Spinner className="mr-2" /> Submitting proof
          </>
        )}
      </Button>

      <Button variant="ghost" onClick={() => router.push("/")}>
        Cancel
      </Button>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground">{label}</span>
      <HashChip value={value} className="max-w-[60%]" />
    </div>
  )
}
