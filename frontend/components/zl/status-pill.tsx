import { cn } from "@/lib/utils"

type Status = "PENDING" | "VERIFIED" | "REVOKED" | "UNKNOWN" | "NOT_INITIALIZED"

const styles: Record<Status, string> = {
  VERIFIED: "border-primary/50 bg-primary/10 text-primary",
  PENDING: "border-amber-400/40 bg-amber-400/10 text-amber-300",
  REVOKED: "border-destructive/50 bg-destructive/10 text-destructive",
  UNKNOWN: "border-border bg-muted text-muted-foreground",
  NOT_INITIALIZED: "border-border bg-muted text-muted-foreground",
}

export function StatusPill({ status, className }: { status: Status; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-xs uppercase tracking-wide",
        styles[status],
        className,
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {status.replace("_", " ")}
    </span>
  )
}
