"use client"

import { useState } from "react"
import useSWR from "swr"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldSet, FieldLegend } from "@/components/ui/field"
import { ButtonGroup } from "@/components/ui/button-group"
import { Spinner } from "@/components/ui/spinner"
import { HashChip } from "@/components/zl/hash-chip"
import { StatusPill } from "@/components/zl/status-pill"
import { Fingerprint, Shield, ScanLine, ArrowRight, RotateCcw, AlertTriangle, CheckCircle2 } from "lucide-react"

type Tier = 14 | 16 | 18

type IssueResponse = {
  ok: boolean
  intentId?: string
  pda?: string
  vcHash?: string
  txSignature?: string
  ageYears?: number
  meetsTier?: boolean
  tier?: Tier
  error?: string
}

type IntentInfo = {
  ok: boolean
  intentId?: string
  status?: "pending" | "verified" | "consumed"
  passkeyIdHash?: string
  vcHash?: string
  txSignature?: string
  error?: string
}

const fetcher = (url: string) => fetch(url).then((r) => r.json())

export function KycClient() {
  const [intentId, setIntentId] = useState("")
  const [dob, setDob] = useState("")
  const [tier, setTier] = useState<Tier>(18)
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<IssueResponse | null>(null)

  const { data: program } = useSWR("/api/program", fetcher)
  const { data: lookup } = useSWR<IntentInfo>(
    intentId.trim().length >= 8 ? `/api/kyc/intent/${intentId.trim()}` : null,
    fetcher,
    { refreshInterval: result?.ok ? 0 : 2000, revalidateOnFocus: false },
  )

  async function handleIssue() {
    setSubmitting(true)
    setResult(null)
    try {
      const res = await fetch("/api/kyc/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ intentId: intentId.trim(), dateOfBirth: dob, minimumAgeTier: tier }),
      })
      const json = (await res.json()) as IssueResponse
      setResult(json)
    } catch (err) {
      setResult({ ok: false, error: (err as Error).message })
    } finally {
      setSubmitting(false)
    }
  }

  function reset() {
    setIntentId("")
    setDob("")
    setTier(18)
    setResult(null)
  }

  const intentValid = !!lookup?.ok && lookup?.status === "pending"
  const intentVerified = !!lookup?.ok && lookup?.status === "verified"
  const intentConsumed = !!lookup?.ok && lookup?.status === "consumed"
  const canSubmit = intentValid && /^\d{4}-\d{2}-\d{2}$/.test(dob) && !submitting

  return (
    <div className="grid gap-8 md:grid-cols-[1.15fr_1fr]">
      <div className="rounded-md border border-border bg-card p-8">
        {!result?.ok && (
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="intentId">Intent code</FieldLabel>
              <Input
                id="intentId"
                value={intentId}
                onChange={(e) => setIntentId(e.target.value)}
                placeholder="paste from customer's phone"
                className="font-mono"
                autoComplete="off"
              />
              <FieldDescription>
                The PWA generated this when the customer registered their passkey. It expires after 30 minutes.
              </FieldDescription>
              {intentId.length >= 8 && (
                <div className="mt-1">
                  {lookup?.ok && lookup.status === "pending" && (
                    <StatusPill status="PENDING" />
                  )}
                  {lookup?.ok && lookup.status === "verified" && (
                    <StatusPill status="VERIFIED" />
                  )}
                  {lookup?.ok && lookup.status === "consumed" && (
                    <span className="font-mono text-xs text-muted-foreground">consumed by PWA</span>
                  )}
                  {!lookup?.ok && lookup?.error && (
                    <span className="font-mono text-xs text-destructive">{lookup.error}</span>
                  )}
                </div>
              )}
            </Field>

            {intentValid && (
              <Field>
                <FieldLabel>Bound passkey hash</FieldLabel>
                <HashChip value={lookup?.passkeyIdHash ?? ""} />
                <FieldDescription>
                  The relayer will derive the VerifiedSeal PDA from this hash.
                </FieldDescription>
              </Field>
            )}

            <Field>
              <FieldLabel htmlFor="dob">Date of birth</FieldLabel>
              <Input
                id="dob"
                type="date"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
                disabled={!intentValid}
                max={new Date().toISOString().slice(0, 10)}
              />
              <FieldDescription>
                Captured from a government ID. Stored only inside the encrypted VC on the customer&apos;s device.
              </FieldDescription>
            </Field>

            <FieldSet>
              <FieldLegend>Required age tier</FieldLegend>
              <ButtonGroup>
                {([14, 16, 18] as const).map((t) => (
                  <Button
                    key={t}
                    type="button"
                    variant={tier === t ? "default" : "outline"}
                    onClick={() => setTier(t)}
                    disabled={!intentValid}
                  >
                    +{t}
                  </Button>
                ))}
              </ButtonGroup>
            </FieldSet>

            <div className="mt-4 flex items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">
                Submitting will sign and broadcast a Solana transaction.
              </p>
              <Button onClick={handleIssue} disabled={!canSubmit}>
                {submitting ? <Spinner className="mr-2" /> : <ArrowRight className="mr-1 h-4 w-4" />}
                Issue &amp; anchor
              </Button>
            </div>

            {result && !result.ok && (
              <div className="mt-2 flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
                <AlertTriangle className="mt-0.5 h-4 w-4" />
                <span>{result.error ?? "Issuance failed"}</span>
              </div>
            )}

            {intentConsumed && (
              <div className="mt-2 rounded-md border border-border bg-muted p-3 text-xs text-muted-foreground">
                The customer&apos;s PWA has already collected the VC for this intent.
              </div>
            )}

            {intentVerified && (
              <div className="mt-2 rounded-md border border-primary/30 bg-primary/5 p-3 text-xs text-primary">
                Already verified at vc_hash {lookup?.vcHash?.slice(0, 12)}…
              </div>
            )}
          </FieldGroup>
        )}

        {result?.ok && (
          <div className="flex flex-col gap-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-full border border-primary/40 bg-primary/10 text-primary">
                  <CheckCircle2 className="h-5 w-5" />
                </span>
                <div>
                  <div className="font-semibold">Sealed on Solana</div>
                  <div className="text-xs text-muted-foreground">
                    age {result.ageYears} · tier +{result.tier} · {result.meetsTier ? "meets" : "BELOW"} threshold
                  </div>
                </div>
              </div>
              <Button variant="ghost" size="sm" onClick={reset}>
                <RotateCcw className="mr-1 h-3.5 w-3.5" /> New customer
              </Button>
            </div>
            <div className="flex flex-col gap-3 text-sm">
              <Row label="seal_pda" value={result.pda ?? ""} />
              <Row label="vc_hash" value={result.vcHash ?? ""} />
              <Row label="signature" value={result.txSignature ?? ""} />
              <Row label="intent_id" value={intentId} />
            </div>
            <p className="rounded-md border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
              Hand the device back to the customer. Their PWA is polling and will pick up the VC, encrypt it locally,
              and finalise the wallet within seconds.
            </p>
          </div>
        )}
      </div>

      <aside className="flex flex-col gap-6">
        <div className="rounded-md border border-border bg-card p-6">
          <h3 className="mb-4 text-sm font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            Program
          </h3>
          <div className="flex flex-col gap-3 text-sm">
            <Row label="cluster" value={program?.network?.environment ?? "—"} />
            <Row label="rpc" value={program?.network?.rpcUrl ?? "—"} />
            <Row label="program_id" value={program?.network?.programId ?? "—"} />
            <Row
              label="authority"
              value={program?.network?.authorityPubkey ?? "AUTHORITY_KEYPAIR not set"}
            />
            {program?.programConfig?.reachable === false && (
              <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 font-mono text-xs text-amber-200">
                Relayer cannot reach the RPC endpoint. Start <code>solana-test-validator</code> for localnet, or set
                <code> SOLANA_RPC_URL</code> for devnet/mainnet.
              </div>
            )}
            {program?.programConfig?.reachable && program?.programConfig?.exists && (
              <Row label="config_pda" value={program.programConfig.pda ?? "—"} />
            )}
            {program?.programConfig?.reachable && program?.programConfig?.exists === false && (
              <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 font-mono text-xs text-amber-200">
                program_config not found — run <code>initialize_program</code> first.
              </div>
            )}
            {program?.network?.authorityConfigured === false && (
              <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 font-mono text-xs text-amber-200">
                <code>AUTHORITY_KEYPAIR</code> not set — issuance will fail. Provide a JSON byte array, base58, or
                base64 64-byte secret key.
              </div>
            )}
          </div>
        </div>
        <div className="rounded-md border border-border bg-card p-6">
          <h3 className="mb-3 text-sm font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            What gets anchored
          </h3>
          <ul className="space-y-3 text-sm text-muted-foreground">
            <li className="flex items-start gap-2">
              <Shield className="mt-0.5 h-4 w-4 text-primary" />
              <span>Only the SHA-256 of the canonical VC. The DOB never leaves the relayer&apos;s memory.</span>
            </li>
            <li className="flex items-start gap-2">
              <Fingerprint className="mt-0.5 h-4 w-4 text-primary" />
              <span>The customer&apos;s passkey hash, binding the seal to a single authenticator on a single device.</span>
            </li>
            <li className="flex items-start gap-2">
              <ScanLine className="mt-0.5 h-4 w-4 text-primary" />
              <span>The signing authority — so verifiers know a trusted operator stood behind this seal.</span>
            </li>
          </ul>
        </div>
      </aside>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 text-sm">
      <span className="font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground">{label}</span>
      <HashChip value={value} className="max-w-[60%]" />
    </div>
  )
}
