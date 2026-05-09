"use client";

import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { QRCodeSVG } from "qrcode.react";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { HashChip } from "@/components/zl/hash-chip";
import { StatusPill } from "@/components/zl/status-pill";
import {
  CheckCircle2,
  ScanLine,
  ShieldOff,
  RotateCcw,
  Timer,
} from "lucide-react";

type Tier = 14 | 16 | 18;

type SessionResp = {
  ok: boolean;
  sessionId?: string;
  status?: "waiting" | "scanned" | "completed" | "denied" | "expired";
  requiredAge?: Tier;
  expiresAt?: number;
  sealPda?: string;
  reason?: string;
  jwt?: string;
  error?: string;
};

const fetcher = (url: string) => fetch(url).then((r) => r.json());

export function VerifyClient() {
  const { data: program } = useSWR("/api/program", fetcher);
  const defaultTier = (program?.requiredAge ?? 18) as Tier;

  const [tier, setTier] = useState<Tier>(defaultTier);
  useEffect(() => {
    if (program?.requiredAge) setTier(program.requiredAge as Tier);
  }, [program?.requiredAge]);

  const [sessionId, setSessionId] = useState<string | null>(null);
  const [createdAt, setCreatedAt] = useState<number | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);

  const { data: session } = useSWR<SessionResp>(
    sessionId ? `/api/session/${sessionId}` : null,
    fetcher,
    {
      refreshInterval: sessionId ? 1000 : 0,
    },
  );

  async function startSession(t: Tier) {
    const res = await fetch("/api/session/create", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ requiredAge: t }),
    });
    const json = (await res.json()) as SessionResp & { challenge?: string };
    if (!json.ok || !json.sessionId) {
      console.log("[v0] verify session error:", json.error);
      return;
    }
    setSessionId(json.sessionId);
    setCreatedAt(Date.now());
    setExpiresAt(json.expiresAt ?? null);
    setTier(t);
  }

  function reset() {
    setSessionId(null);
    setCreatedAt(null);
    setExpiresAt(null);
  }

  const status = session?.status ?? (sessionId ? "waiting" : "idle");

  const url = useMemo(() => {
    if (typeof window === "undefined" || !sessionId) return "";
    return `${window.location.origin}/unlock?s=${sessionId}`;
  }, [sessionId]);

  return (
    <div className="grid gap-10 lg:grid-cols-[1.1fr_1fr]">
      <div className="flex flex-col gap-8">
        <header>
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
            Merchant verifier
          </p>
          <h1 className="mt-2 text-balance text-3xl font-semibold tracking-tight md:text-4xl">
            Request a single, ephemeral age proof.
          </h1>
          <p className="mt-3 text-pretty leading-relaxed text-muted-foreground">
            Pick the required age tier. The customer&apos;s phone signs that
            boolean — and nothing else. The session JWT is HS256, valid for 60
            seconds, single-use.
          </p>
        </header>

        <div>
          <p className="mb-3 text-xs uppercase tracking-[0.18em] text-muted-foreground">
            Required age tier
          </p>
          <ButtonGroup>
            {([14, 16, 18] as const).map((t) => (
              <Button
                key={t}
                variant={tier === t ? "default" : "outline"}
                onClick={() => setTier(t)}
                disabled={!!sessionId}
              >
                +{t}
              </Button>
            ))}
          </ButtonGroup>
          <p className="mt-2 font-mono text-xs text-muted-foreground">
            server default: +{defaultTier} (set via REQUIRED_AGE)
          </p>
        </div>

        {!sessionId && (
          <Button
            size="lg"
            className="self-start"
            onClick={() => startSession(tier)}
          >
            <ScanLine className="ml-1 h-4 w-4" />
            Issue challenge
          </Button>
        )}

        {sessionId && (status === "waiting" || status === "scanned") && (
          <div className="flex flex-col items-start gap-6 rounded-md border border-border bg-card p-8">
            <div className="flex items-center gap-3">
              <StatusPill status="PENDING" />
              <span className="font-mono text-xs text-muted-foreground">
                {status === "scanned"
                  ? "phone connected — awaiting biometric"
                  : "waiting for phone"}
              </span>
            </div>
            <div className="rounded-md bg-foreground p-4">
              <QRCodeSVG
                value={url}
                size={260}
                bgColor="transparent"
                fgColor="#0a0a0a"
              />
            </div>
            <div className="text-sm">
              <p className="font-medium">Customer scans to unlock</p>
              <p className="mt-1 font-mono text-xs text-muted-foreground">
                claim = age &gt;= {tier}
              </p>
            </div>
            <div className="flex w-full items-center justify-between gap-3">
              <Countdown from={createdAt} expiresAt={expiresAt} />
              <Button variant="ghost" size="sm" onClick={reset}>
                <RotateCcw className="mr-1 h-3.5 w-3.5" /> Cancel
              </Button>
            </div>
          </div>
        )}

        {sessionId && status === "completed" && session && (
          <div className="flex flex-col gap-4 rounded-md border border-primary/40 bg-primary/5 p-8">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-5 w-5 text-primary" />
              <StatusPill status="VERIFIED" />
              <span className="text-sm text-muted-foreground">
                age ≥ +{session.requiredAge}
              </span>
            </div>
            <p className="text-2xl font-semibold tracking-tight">Verified.</p>
            <p className="text-sm text-muted-foreground">
              The relayer cross-checked the on-chain vc_hash and the WebAuthn
              signature on this nonce. A 60-second JWT was issued; the merchant
              terminal forgets it after redemption.
            </p>
            <div className="grid gap-2 text-sm">
              <Row label="seal_pda" value={session.sealPda ?? "—"} />
              <Row label="session_id" value={sessionId} />
              <Row label="jwt (single-use)" value={session.jwt ?? "—"} />
            </div>
            <Button variant="outline" onClick={reset} className="self-start">
              <RotateCcw className="mr-1 h-3.5 w-3.5" /> Next customer
            </Button>
          </div>
        )}

        {sessionId && status === "denied" && (
          <div className="flex flex-col gap-3 rounded-md border border-destructive/40 bg-destructive/5 p-8">
            <div className="flex items-center gap-3">
              <ShieldOff className="h-5 w-5 text-destructive" />
              <StatusPill status="REVOKED" />
            </div>
            <p className="text-2xl font-semibold tracking-tight">Denied.</p>
            <p className="text-sm text-muted-foreground">
              {session?.reason ?? "The relayer rejected the proof."} No PII was
              disclosed.
            </p>
            <Button variant="outline" onClick={reset} className="self-start">
              <RotateCcw className="mr-1 h-3.5 w-3.5" /> Next customer
            </Button>
          </div>
        )}

        {sessionId && status === "expired" && (
          <div className="flex flex-col gap-3 rounded-md border border-border bg-card p-8">
            <StatusPill status="UNKNOWN" />
            <p className="text-sm text-muted-foreground">
              Challenge expired without a response.
            </p>
            <Button variant="outline" onClick={reset} className="self-start">
              <RotateCcw className="mr-1 h-3.5 w-3.5" /> New challenge
            </Button>
          </div>
        )}
      </div>

      <aside className="rounded-md border border-border bg-card p-6 lg:sticky lg:top-24 lg:self-start">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          What the verifier sees
        </h2>
        <ul className="space-y-4 text-sm text-muted-foreground">
          <Bullet
            label="Boolean only"
            body="A single ageOk: true value. No name, no DOB, no document."
          />
          <Bullet
            label="Solana anchor"
            body="The relayer fetches the seal PDA bound to the customer's passkey hash and confirms the vc_hash matches."
          />
          <Bullet
            label="WebAuthn proof"
            body="The customer's authenticator signs over this session's challenge. Replay is impossible."
          />
          <Bullet
            label="60-second JWT"
            body="HS256, includes seal PDA, tier, and the session id. Single use."
          />
        </ul>
      </aside>
    </div>
  );
}

function Bullet({ label, body }: { label: string; body: string }) {
  return (
    <li>
      <div className="text-foreground">{label}</div>
      <div className="mt-0.5 leading-relaxed">{body}</div>
    </li>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground">
        {label}
      </span>
      <HashChip value={value} className="max-w-[60%]" />
    </div>
  );
}

function Countdown({
  from,
  expiresAt,
}: {
  from: number | null;
  expiresAt: number | null;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  if (!from || !expiresAt) return null;
  const remaining = Math.max(0, Math.floor((expiresAt - now) / 1000));
  return (
    <div className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
      <Timer className="h-3.5 w-3.5" /> challenge expires in {remaining}s
    </div>
  );
}
