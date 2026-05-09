import { NextResponse } from "next/server"
import { getNetworkInfo, getProgramConfigState } from "@/lib/server/relayer"
import { getRequiredAge } from "@/lib/env"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET() {
  try {
    const info = getNetworkInfo()
    const requiredAge = getRequiredAge()
    let configState: Awaited<ReturnType<typeof getProgramConfigState>> | null = null
    let configError: string | null = null
    try {
      configState = await getProgramConfigState()
    } catch (err) {
      configError = (err as Error).message
    }
    return NextResponse.json({
      ok: true,
      network: info,
      requiredAge,
      programConfig: configState,
      programConfigError: configError,
    })
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: (err as Error).message },
      { status: 500 },
    )
  }
}
