import { TopNav } from "@/components/zl/top-nav"
import { WalletClient } from "./wallet-client"

export const metadata = {
  title: "Wallet — Zero Leak",
}

export default function WalletPage() {
  return (
    <main className="min-h-dvh">
      <TopNav />
      <div className="mx-auto max-w-3xl px-6 py-10 md:py-16">
        <WalletClient />
      </div>
    </main>
  )
}
