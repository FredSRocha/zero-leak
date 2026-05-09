"use client"
import { useState } from "react"
import { Check, Copy } from "lucide-react"
import { cn } from "@/lib/utils"

export function HashChip({
  value,
  label,
  full = false,
  className,
}: {
  value: string
  label?: string
  full?: boolean
  className?: string
}) {
  const [copied, setCopied] = useState(false)
  const display = full || value.length <= 18 ? value : `${value.slice(0, 8)}…${value.slice(-6)}`

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1200)
    } catch {
      /* ignore */
    }
  }

  return (
    <div
      className={cn(
        "inline-flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1 font-mono text-xs",
        className,
      )}
    >
      {label ? <span className="text-muted-foreground">{label}</span> : null}
      <span className="text-foreground">{display}</span>
      <button
        type="button"
        onClick={copy}
        className="ml-1 rounded text-muted-foreground transition-colors hover:text-foreground"
        aria-label="Copy"
      >
        {copied ? <Check className="h-3.5 w-3.5 text-primary" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
    </div>
  )
}
