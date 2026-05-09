import Link from "next/link";
import {
  ArrowRight,
  Fingerprint,
  Shield,
  ScanLine,
  KeyRound,
  QrCode,
  Lock,
} from "lucide-react";
import { TopNav } from "@/components/zl/top-nav";
import { Button } from "@/components/ui/button";
import { getRequiredAge } from "@/lib/env";

export default function LandingPage() {
  const requiredAge = getRequiredAge();

  return (
    <main className="min-h-dvh">
      <TopNav />

      {/* Hero */}
      <section className="relative border-b border-border">
        <div
          className="absolute inset-0 -z-10 bg-grid opacity-30"
          aria-hidden
        />
        <div
          className="absolute inset-0 -z-10 opacity-[0.18]"
          style={{
            backgroundImage:
              "radial-gradient(circle at 20% 10%, oklch(0.82 0.19 142 / 0.18), transparent 45%), radial-gradient(circle at 85% 85%, oklch(0.82 0.19 142 / 0.10), transparent 45%)",
          }}
          aria-hidden
        />
        <div className="mx-auto flex max-w-6xl flex-col items-start gap-8 px-6 py-24 md:py-32">
          <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-primary" />
            Brazilian Law 15.211/2025
          </span>
          <h1 className="max-w-4xl text-balance text-5xl font-semibold leading-[1.04] tracking-tight md:text-7xl">
            Prove your age.
            <br />
            <span className="text-primary">Reveal nothing else.</span>
          </h1>
          <p className="max-w-2xl text-pretty text-lg leading-relaxed text-muted-foreground md:text-xl">
            Zero Leak anchors a SHA-256 hash of your verifiable credential to
            Solana. The credential itself stays AES-GCM 256 encrypted on your
            phone. A passkey signs a single ephemeral boolean — and that&apos;s
            all the verifier ever sees. Also in accordance with Law No.
            13.709/2018 🇧🇷, Regulation (EU) 2016/679 🌍 ​​(GDPR) and the Online
            Safety Act 2023 🇬🇧
          </p>
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
            <Button asChild size="lg" className="w-full sm:w-auto">
              <Link href="/wallet">
                Register my age <ArrowRight className="ml-1 h-4 w-4" />
              </Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="w-full sm:w-auto"
            >
              <Link href="/verify">For digital platforms</Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="ghost"
              className="w-full sm:w-auto"
            >
              <Link href="/kyc">Operator console</Link>
            </Button>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-4 font-mono text-xs text-muted-foreground">
            <span>tier in service: +{requiredAge}</span>
            <span className="text-border">/</span>
            <span>chain: solana</span>
            <span className="text-border">/</span>
            <span>auth: webauthn platform key</span>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="border-b border-border">
        <div className="mx-auto grid max-w-6xl gap-px bg-border md:grid-cols-3">
          <Step
            n="01"
            icon={<Fingerprint className="h-5 w-5" />}
            title="In-person KYC"
            body="A licensed operator captures your date of birth in a controlled and secure environment. The relay generates a Verifiable Credential and links only a mathematical value (military-grade SHA-256 hash) to a record on the Solana blockchain (PDA - initialized with the hash of your access key)."
          />
          <Step
            n="02"
            icon={<Shield className="h-5 w-5" />}
            title="Sealed on-chain"
            body="This digital signature (PDA) stores only three things: your key code, the verification code, and whether it's valid (VerifiedSeal [passkey_id_hash, vc_hash, status]). No date of birth required. No tax document needed. No financial data required. No facial recognition required. Free, revocable, and auditable."
          />
          <Step
            n="03"
            icon={<ScanLine className="h-5 w-5" />}
            title="One-shot proof"
            body={`Imagine you need to prove you're a certain age to access a Discord server. You scan a QR code on the screen. Your phone asks for your biometrics and performs the calculation: "Phone owner was born on X, today is Y, therefore they are the required age to access." The validation (JWT) expires in 60 seconds and can be used "on each access" (Art. 9, § 1, Law No. 15.211/2025)."`}
          />
        </div>
      </section>

      {/* What's anchored vs. what's local */}
      <section className="border-b border-border">
        <div className="mx-auto max-w-6xl px-6 py-20">
          <div className="grid gap-10 md:grid-cols-2">
            <div className="rounded-md border border-border bg-card p-8">
              <div className="mb-6 flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-muted-foreground">
                <Lock className="h-3.5 w-3.5" /> On Solana
              </div>
              <h3 className="mb-4 text-2xl font-semibold">
                Anchored, never revealing
              </h3>
              <ul className="space-y-3 font-mono text-sm">
                <Kv k="passkey_id_hash" v="SHA-256(credentialId)" />
                <Kv k="vc_hash" v="SHA-256(canonical VC)" />
                <Kv k="status" v="PENDING / VERIFIED / REVOKED" />
                <Kv k="initialized_at" v="i64 unix" />
                <Kv k="verification_counter" v="u64" />
              </ul>
            </div>
            <div className="rounded-md border border-border bg-card p-8">
              <div className="mb-6 flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-muted-foreground">
                <KeyRound className="h-3.5 w-3.5" /> On your device only
              </div>
              <h3 className="mb-4 text-2xl font-semibold">
                Encrypted, never leaving
              </h3>
              <ul className="space-y-3 font-mono text-sm">
                <Kv k="dateOfBirth" v="AES-GCM, AAD = passkey hash" />
                <Kv k="vc.issuer" v="signed by relayer authority" />
                <Kv k="vc.nonce" v="random per issuance" />
                <Kv k="passkey privkey" v="Secure Enclave / TPM" />
                <Kv k="age boolean" v="computed at unlock time" highlight />
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Verification flow */}
      <section className="border-b border-border">
        <div className="mx-auto max-w-6xl px-6 py-20">
          <h2 className="mb-12 max-w-2xl text-balance text-3xl font-semibold tracking-tight md:text-4xl">
            A verification round-trip in under three seconds.
          </h2>
          <ol className="grid gap-px bg-border md:grid-cols-4">
            <Flow
              icon={<QrCode className="h-4 w-4" />}
              label="Venue presents QR"
              detail="sessionId + 32-byte challenge, 5-min TTL"
            />
            <Flow
              icon={<Fingerprint className="h-4 w-4" />}
              label="Phone unlocks"
              detail="WebAuthn assertion over the venue nonce"
            />
            <Flow
              icon={<Shield className="h-4 w-4" />}
              label="Relayer validates"
              detail="signature + on-chain vc_hash + DOB tier"
            />
            <Flow
              icon={<ScanLine className="h-4 w-4" />}
              label="JWT issued"
              detail="HS256, 60s, single boolean: ageOk"
            />
          </ol>
        </div>
      </section>

      {/* CTA */}
      <section>
        <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 px-6 py-20 md:py-28">
          <h2 className="max-w-3xl text-balance text-4xl font-semibold tracking-tight md:text-5xl">
            Compliance without surveillance.
          </h2>
          <p className="max-w-2xl text-pretty text-lg leading-relaxed text-muted-foreground">
            Built for jurisdictions that require age gating but forbid the
            silent retention of customer identity data.
          </p>
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
            <Button asChild size="lg" className="w-full sm:w-auto">
              <Link href="/verify">Try a live verification</Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="w-full sm:w-auto"
            >
              <Link href="/kyc">Issue a credential</Link>
            </Button>
          </div>
        </div>
      </section>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-6 py-10 text-sm text-muted-foreground md:flex-row md:items-center">
          <span>&copy; 2026 Zero Leak. Solana-anchored age verification.</span>
          <span className="font-mono text-xs">
            {"// Real protection, zero exposure."}
          </span>
        </div>
      </footer>
    </main>
  );
}

function Step({
  n,
  icon,
  title,
  body,
}: {
  n: string;
  icon: React.ReactNode;
  title: string;
  body: string;
}) {
  return (
    <div className="flex flex-col gap-4 bg-background p-8">
      <div className="flex items-center justify-between">
        <span className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
          {n}
        </span>
        <span className="rounded-full border border-border p-1.5 text-muted-foreground">
          {icon}
        </span>
      </div>
      <h3 className="text-xl font-semibold tracking-tight">{title}</h3>
      <p className="text-pretty text-sm leading-relaxed text-muted-foreground">
        {body}
      </p>
    </div>
  );
}

function Flow({
  icon,
  label,
  detail,
}: {
  icon: React.ReactNode;
  label: string;
  detail: string;
}) {
  return (
    <li className="flex flex-col gap-2 bg-background p-6">
      <div className="flex items-center gap-2 text-primary">{icon}</div>
      <div className="text-sm font-medium">{label}</div>
      <div className="text-xs leading-relaxed text-muted-foreground">
        {detail}
      </div>
    </li>
  );
}

function Kv({
  k,
  v,
  highlight = false,
}: {
  k: string;
  v: string;
  highlight?: boolean;
}) {
  return (
    <li className="flex items-start justify-between gap-4">
      <span className="text-muted-foreground">{k}</span>
      <span className={highlight ? "text-primary" : "text-foreground"}>
        {v}
      </span>
    </li>
  );
}
