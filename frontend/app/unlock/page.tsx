import { Suspense } from "react"
import { TopNav } from "@/components/zl/top-nav"
import { Spinner } from "@/components/ui/spinner"
import { UnlockClient } from "./unlock-client"

export const metadata = { title: "Unlock — Zero Leak" }

export default function UnlockPage() {
  return (
    <main className="min-h-dvh">
      <TopNav />
      <div className="mx-auto max-w-md px-6 py-10">
        <Suspense
          fallback={
            <div className="flex min-h-[40vh] items-center justify-center">
              <Spinner />
            </div>
          }
        >
          <UnlockClient />
        </Suspense>
      </div>
    </main>
  )
}
