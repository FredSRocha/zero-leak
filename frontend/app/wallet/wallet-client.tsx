"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { QRCodeSVG } from "qrcode.react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { HashChip } from "@/components/zl/hash-chip";
import { StatusPill } from "@/components/zl/status-pill";
import {
  Fingerprint,
  KeyRound,
  Trash2,
  AlertTriangle,
  RefreshCw,
} from "lucide-react";
import { registerPasskey } from "@/lib/pwa/webauthn";
import { decryptJson, encryptJson, generateVaultKey } from "@/lib/pwa/aes";
import {
  destroyVault,
  loadCiphertext,
  loadMeta,
  loadVaultKey,
  saveCiphertext,
  saveMeta,
  saveVaultKey,
  type VaultMeta,
} from "@/lib/pwa/idb";
import { computeAgeYears, meetsAge } from "@/lib/pwa/age";
import type { VerifiableCredential } from "@/lib/crypto/vc";
import { statusLabel } from "@/lib/solana/idl";

const fetcher = (url: string) => fetch(url).then((r) => r.json());

type Stage =
  | "loading"
  | "empty"
  | "registering"
  | "awaitingKyc"
  | "ready"
  | "error";

export function WalletClient() {
  const [stage, setStage] = useState<Stage>("loading");
  const [meta, setMeta] = useState<VaultMeta | null>(null);
  const [intentId, setIntentId] = useState<string | null>(null);
  const [vc, setVc] = useState<VerifiableCredential | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Load initial state
  useEffect(() => {
    void (async () => {
      try {
        const m = await loadMeta();
        if (!m) {
          setStage("empty");
          return;
        }
        setMeta(m);
        const ct = await loadCiphertext();
        if (!ct) {
          // Passkey registered but no VC yet → resume waiting for KYC
          setStage("awaitingKyc");
          // We need to recreate an intent if the previous one is gone.
          await ensureIntent(m.passkeyIdHash);
          return;
        }
        const key = await loadVaultKey();
        if (!key) {
          setStage("error");
          setError("Vault key missing — re-register required");
          return;
        }
        const decrypted = await decryptJson<VerifiableCredential>(key, ct);
        setVc(decrypted);
        setStage("ready");
      } catch (err) {
        setStage("error");
        setError((err as Error).message);
      }
    })();
  }, []);

  // Poll while waiting for KYC
  const { data: intent } = useSWR<{
    ok: boolean;
    status?: "pending" | "verified" | "consumed";
    vc?: VerifiableCredential;
    vcHash?: string;
    txSignature?: string;
  }>(
    stage === "awaitingKyc" && intentId
      ? `/api/kyc/intent/${intentId}?consume=0`
      : null,
    fetcher,
    {
      refreshInterval: stage === "awaitingKyc" ? 2000 : 0,
    },
  );

  // When the intent flips to "verified", consume + finalise
  useEffect(() => {
    if (stage !== "awaitingKyc" || !intentId || intent?.status !== "verified")
      return;
    void (async () => {
      try {
        await finaliseFromIntent(intentId);
      } catch (err) {
        setStage("error");
        setError((err as Error).message);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intent?.status, stage, intentId]);

  async function ensureIntent(passkeyIdHash: string) {
    const res = await fetch("/api/kyc/intent", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ passkeyIdHash }),
    });
    const json = (await res.json()) as {
      ok: boolean;
      intentId?: string;
      error?: string;
    };
    if (!json.ok || !json.intentId)
      throw new Error(json.error ?? "Failed to create KYC intent");
    setIntentId(json.intentId);
  }

  async function finaliseFromIntent(id: string) {
    // Consume the VC from the relayer mailbox
    const consumeRes = await fetch(`/api/kyc/intent/${id}?consume=1`);
    const consumed = (await consumeRes.json()) as {
      ok: boolean;
      vc?: VerifiableCredential;
      vcHash?: string;
      txSignature?: string;
      error?: string;
    };
    if (!consumed.ok || !consumed.vc)
      throw new Error(consumed.error ?? "VC not available yet");

    const m = await loadMeta();
    if (!m) throw new Error("Wallet meta missing");

    // Generate (or reuse) the vault key
    let key = await loadVaultKey();
    if (!key) {
      key = await generateVaultKey();
      await saveVaultKey(key);
    }

    // Encrypt VC with passkey hash bound as AAD
    const ct = await encryptJson(key, consumed.vc, m.passkeyIdHash);
    await saveCiphertext(ct);

    const updatedMeta: VaultMeta = {
      ...m,
      sealPda: undefined, // refreshed below by SWR
      vcHashHex: consumed.vcHash,
      sealStatus: 1,
      createdAt: m.createdAt,
    };
    await saveMeta(updatedMeta);

    setMeta(updatedMeta);
    setVc(consumed.vc);
    setIntentId(null);
    setStage("ready");
  }

  async function startRegistration() {
    setStage("registering");
    setError(null);
    try {
      const reg = await registerPasskey();
      const m: VaultMeta = {
        id: "self",
        credentialId: reg.credentialId,
        passkeyIdHash: reg.passkeyIdHash,
        userHandle: reg.userHandle,
        rpcUrl: reg.network.rpcUrl,
        programId: reg.network.programId,
        createdAt: Date.now(),
      };
      await saveMeta(m);
      setMeta(m);
      // Seed the seal PDA in PENDING state so the operator only has to anchor.
      await fetch("/api/seal/init", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ passkeyIdHash: reg.passkeyIdHash }),
      });
      // Open a KYC intent
      await ensureIntent(reg.passkeyIdHash);
      setStage("awaitingKyc");
    } catch (err) {
      setStage("empty");
      setError((err as Error).message);
    }
  }

  async function wipe() {
    if (
      !confirm(
        "Wipe the encrypted credential and passkey reference from this device? Your on-chain seal stays.",
      )
    ) {
      return;
    }
    await destroyVault();
    setMeta(null);
    setVc(null);
    setStage("empty");
  }

  if (stage === "loading") {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <Spinner />
      </div>
    );
  }

  if (stage === "empty" || stage === "registering") {
    return (
      <Empty className="rounded-md border border-border bg-card py-16">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <KeyRound className="h-5 w-5" />
          </EmptyMedia>
          <EmptyTitle>No wallet on this device</EmptyTitle>
          <EmptyDescription>
            Create a passkey to bootstrap your Zero Leak wallet. Your
            authenticator (Touch ID, Face ID, Windows Hello, or an Android
            biometric) becomes the sole key holder. The relayer will allocate
            your VerifiedSeal PDA on Solana and an in-person operator will
            anchor your VC.
          </EmptyDescription>
        </EmptyHeader>
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
          <Button
            onClick={startRegistration}
            disabled={stage === "registering"}
            size="lg"
          >
            {stage === "registering" ? (
              <Spinner className="mr-2" />
            ) : (
              <Fingerprint className="w-full sm:w-auto" />
            )}
            Register passkey
          </Button>
          <Button asChild variant="outline" className="w-full h-10 sm:w-auto">
            <Link href="/">How it works</Link>
          </Button>
        </div>
        {error && (
          <div className="mt-4 flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            <AlertTriangle className="h-4 w-4" /> {error}
          </div>
        )}
      </Empty>
    );
  }

  if (stage === "awaitingKyc" && meta && intentId) {
    return <AwaitingKyc meta={meta} intentId={intentId} onWipe={wipe} />;
  }

  if (stage === "ready" && meta && vc) {
    return <ReadyWallet meta={meta} vc={vc} onWipe={wipe} />;
  }

  return (
    <Empty className="rounded-md border border-destructive/30 bg-card py-16">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <AlertTriangle className="h-5 w-5" />
        </EmptyMedia>
        <EmptyTitle>Wallet error</EmptyTitle>
        <EmptyDescription>{error ?? "Unknown error"}</EmptyDescription>
      </EmptyHeader>
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => location.reload()}>
          <RefreshCw className="mr-1 h-3.5 w-3.5" /> Reload
        </Button>
        <Button variant="ghost" onClick={wipe}>
          <Trash2 className="mr-1 h-3.5 w-3.5" /> Wipe device
        </Button>
      </div>
    </Empty>
  );
}

/* -------------------- Awaiting KYC -------------------- */

function AwaitingKyc({
  meta,
  intentId,
  onWipe,
}: {
  meta: VaultMeta;
  intentId: string;
  onWipe: () => void;
}) {
  return (
    <div className="grid gap-8 md:grid-cols-[1.1fr_1fr]">
      <div className="rounded-md border border-border bg-card p-8">
        <div className="mb-6 flex items-center justify-between">
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
            Awaiting operator
          </p>
          <StatusPill status="PENDING" />
        </div>
        <h2 className="text-2xl font-semibold tracking-tight">
          Hand this code to the operator
        </h2>
        <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
          They&apos;ll enter your DOB and submit. Your phone keeps polling until
          the seal lands on Solana — usually a couple of seconds on devnet.
        </p>

        <div className="mt-8 flex flex-col items-center gap-4">
          <div className="rounded-md bg-foreground p-4">
            <QRCodeSVG
              value={intentId}
              size={200}
              bgColor="transparent"
              fgColor="#0a0a0a"
            />
          </div>
          <HashChip value={intentId} full className="max-w-full" />
          <div className="flex items-center gap-2 rounded-md border border-border bg-muted px-3 py-2 font-mono text-xs">
            <Spinner className="h-3 w-3" />
            polling /api/kyc/intent/{intentId.slice(0, 8)}…
          </div>
        </div>
      </div>

      <aside className="flex flex-col gap-6">
        <div className="rounded-md border border-border bg-card p-6">
          <h3 className="mb-4 text-sm font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            This device
          </h3>
          <div className="flex flex-col gap-3 text-sm">
            <Row label="passkey_id_hash" value={meta.passkeyIdHash} />
            <Row label="cluster_rpc" value={meta.rpcUrl} />
            <Row label="program_id" value={meta.programId} />
          </div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={onWipe}
          className="self-start"
        >
          <Trash2 className="mr-1 h-3.5 w-3.5" /> Cancel &amp; wipe
        </Button>
      </aside>
    </div>
  );
}

/* -------------------- Ready Wallet -------------------- */

function ReadyWallet({
  meta,
  vc,
  onWipe,
}: {
  meta: VaultMeta;
  vc: VerifiableCredential;
  onWipe: () => void;
}) {
  const ageYears = computeAgeYears(vc.dateOfBirth);
  const tier = vc.minimumAgeTier;
  const meets = meetsAge(vc.dateOfBirth, tier);

  // Live on-chain seal status
  const { data: seal } = useSWR(`/api/seal/${meta.passkeyIdHash}`, fetcher, {
    refreshInterval: 30_000,
  });

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
            My wallet
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight md:text-4xl">
            Sealed credential
          </h1>
        </div>
        <StatusPill status={(seal?.statusLabel ?? "PENDING") as any} />
      </header>

      <section className="rounded-md border border-border bg-card p-6">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          Local age engine
        </h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Claim label="+14" value={meetsAge(vc.dateOfBirth, 14)} />
          <Claim label="+16" value={meetsAge(vc.dateOfBirth, 16)} />
          <Claim label="+18" value={meetsAge(vc.dateOfBirth, 18)} />
          <Claim label={`+${tier} (issued)`} value={meets} highlight />
        </div>
        <p className="mt-4 text-xs text-muted-foreground">
          Computed locally. Verifiers ever only see the single boolean they ask
          for. Your DOB never goes over the wire.
        </p>
      </section>

      <section className="rounded-md border border-border bg-card p-6">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          On-chain seal
        </h2>
        <div className="flex flex-col gap-3 text-sm">
          <Row label="seal_pda" value={seal?.pda ?? "—"} />
          <Row
            label="vc_hash"
            value={seal?.vcHashHex ?? meta.vcHashHex ?? "—"}
          />
          <Row label="passkey_id_hash" value={meta.passkeyIdHash} />
          <Row
            label="status"
            value={seal?.statusLabel ?? statusLabel(meta.sealStatus ?? 0)}
          />
          {seal?.verifiedAt ? (
            <Row
              label="verified_at"
              value={new Date(seal.verifiedAt * 1000).toISOString()}
            />
          ) : null}
          {seal?.verificationCounter !== undefined ? (
            <Row label="counter" value={String(seal.verificationCounter)} />
          ) : null}
        </div>
      </section>

      <section className="rounded-md border border-border bg-card p-6">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          Local-only credential
        </h2>
        <div className="grid gap-3 md:grid-cols-2">
          <LocalRow label="schema" value={vc.schema} />
          <LocalRow label="issuer" value={vc.issuer} />
          <LocalRow
            label="dateOfBirth"
            value={`${vc.dateOfBirth} (age ${ageYears})`}
          />
          <LocalRow label="minimumAgeTier" value={`+${vc.minimumAgeTier}`} />
          <LocalRow label="issuedAt" value={vc.issuedAt} />
          <LocalRow label="nonce" value={vc.nonce} />
        </div>
        <p className="mt-4 text-xs text-muted-foreground">
          AES-GCM encrypted in IndexedDB with passkey hash as AAD. Decrypted
          only inside the age engine, only after a biometric gesture.
        </p>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-muted/40 p-4">
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <Fingerprint className="h-4 w-4 text-primary" />
          Bound to passkey on this device
        </div>
        <Button variant="ghost" size="sm" onClick={onWipe}>
          <Trash2 className="mr-1 h-3.5 w-3.5" /> Wipe device
        </Button>
      </div>
    </div>
  );
}

function Claim({
  label,
  value,
  highlight = false,
}: {
  label: string;
  value: boolean;
  highlight?: boolean;
}) {
  return (
    <div
      className={`flex flex-col items-start gap-1 rounded-md border p-3 ${
        value
          ? highlight
            ? "border-primary/40 bg-primary/10"
            : "border-primary/30 bg-primary/5"
          : "border-border bg-muted/30"
      }`}
    >
      <span className="font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground">
        {label}
      </span>
      <span
        className={`text-base font-semibold ${value ? "text-primary" : "text-muted-foreground"}`}
      >
        {value ? "true" : "false"}
      </span>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground">
        {label}
      </span>
      <HashChip value={value} className="max-w-[65%]" />
    </div>
  );
}

function LocalRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-md border border-border bg-background p-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="max-w-[60%] whitespace-normal break-all text-right font-mono text-xs">
        {value}
      </span>
    </div>
  );
}
