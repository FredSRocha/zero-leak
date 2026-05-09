import { TopNav } from "@/components/zl/top-nav"
import { VerifyClient } from "./verify-client"

export const metadata = { title: "Verifier — Zero Leak" }

export default function VerifyPage() {
  return (
    <main className="min-h-dvh">
      <TopNav />
      <div className="mx-auto max-w-5xl px-6 py-10 md:py-16">
        <VerifyClient />
      </div>
    </main>
  )
}
