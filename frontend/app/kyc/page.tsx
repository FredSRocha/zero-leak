import { TopNav } from "@/components/zl/top-nav"
import { KycClient } from "./kyc-client"

export const metadata = {
  title: "Operator Console — Zero Leak",
}

export default function KycPage() {
  return (
    <main className="min-h-dvh">
      <TopNav />
      <div className="mx-auto max-w-6xl px-6 py-10 md:py-16">
        <div className="mb-10 flex flex-col gap-2">
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
            Authorized KYC operator
          </p>
          <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">In-person credential issuance</h1>
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Receive the customer&apos;s intent code from their PWA. Confirm their date of birth from a government ID.
            Submit. The relayer will mint a Verifiable Credential, hash it, and call{" "}
            <span className="font-mono">set_verified_seal</span> on Solana.
          </p>
        </div>
        <KycClient />
      </div>
    </main>
  )
}
