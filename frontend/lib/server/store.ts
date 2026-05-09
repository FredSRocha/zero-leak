import "server-only"
import type { VerifiableCredential } from "../crypto/vc"

/**
 * In-memory ephemeral stores for the demo.
 * In production, replace with Redis / Upstash.
 */

export type KycIntent = {
  intentId: string
  passkeyIdHash: string // hex
  status: "pending" | "verified" | "consumed"
  createdAt: number
  vc?: VerifiableCredential
  vcHash?: string // hex
  txSignature?: string
}

export type VerifySession = {
  sessionId: string
  requiredAge: 14 | 16 | 18
  status: "waiting" | "scanned" | "completed" | "denied" | "expired"
  createdAt: number
  expiresAt: number
  challenge: string // base64url; bound into WebAuthn assertion
  /** Issued JWT after a successful proof. */
  jwt?: string
  /** Pubkey of the seal's PDA, set on success. */
  sealPda?: string
  /** Reason if denied. */
  reason?: string
}

const globalKey = "__zero_leak_store__"

type StoreShape = {
  intents: Map<string, KycIntent>
  sessions: Map<string, VerifySession>
}

const g = globalThis as unknown as Record<string, StoreShape | undefined>

function store(): StoreShape {
  if (!g[globalKey]) {
    g[globalKey] = {
      intents: new Map(),
      sessions: new Map(),
    }
    // Sweep expired entries every minute
    if (typeof setInterval !== "undefined") {
      setInterval(() => sweep(), 60_000).unref?.()
    }
  }
  return g[globalKey]!
}

function sweep(): void {
  const now = Date.now()
  const s = g[globalKey]
  if (!s) return
  for (const [id, intent] of s.intents) {
    if (now - intent.createdAt > 30 * 60_000) s.intents.delete(id)
  }
  for (const [id, sess] of s.sessions) {
    if (now > sess.expiresAt + 5 * 60_000) s.sessions.delete(id)
  }
}

// ---------- KYC intents ----------

export function createIntent(passkeyIdHash: string): KycIntent {
  const intentId = randomId(16)
  const intent: KycIntent = {
    intentId,
    passkeyIdHash,
    status: "pending",
    createdAt: Date.now(),
  }
  store().intents.set(intentId, intent)
  return intent
}

export function getIntent(intentId: string): KycIntent | null {
  return store().intents.get(intentId) ?? null
}

export function updateIntent(intent: KycIntent): void {
  store().intents.set(intent.intentId, intent)
}

export function consumeIntentVc(intentId: string): KycIntent | null {
  const intent = getIntent(intentId)
  if (!intent || intent.status !== "verified") return intent
  intent.status = "consumed"
  store().intents.set(intentId, intent)
  return intent
}

// ---------- Verify sessions (desktop QR) ----------

export function createSession(args: {
  requiredAge: 14 | 16 | 18
  ttlMs?: number
}): VerifySession {
  const sessionId = randomId(16)
  const challenge = randomBase64Url(32)
  const now = Date.now()
  const session: VerifySession = {
    sessionId,
    requiredAge: args.requiredAge,
    status: "waiting",
    createdAt: now,
    expiresAt: now + (args.ttlMs ?? 5 * 60_000),
    challenge,
  }
  store().sessions.set(sessionId, session)
  return session
}

export function getSession(sessionId: string): VerifySession | null {
  const s = store().sessions.get(sessionId)
  if (!s) return null
  if (Date.now() > s.expiresAt && s.status === "waiting") {
    s.status = "expired"
    store().sessions.set(sessionId, s)
  }
  return s
}

export function updateSession(session: VerifySession): void {
  store().sessions.set(session.sessionId, session)
}

// ---------- helpers ----------

function randomId(byteLen: number): string {
  const bytes = new Uint8Array(byteLen)
  crypto.getRandomValues(bytes)
  return base64UrlEncode(bytes)
}

function randomBase64Url(byteLen: number): string {
  const bytes = new Uint8Array(byteLen)
  crypto.getRandomValues(bytes)
  return base64UrlEncode(bytes)
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let s = ""
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i])
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "")
}

export function base64UrlDecode(input: string): Uint8Array {
  const pad = input.length % 4 === 0 ? "" : "=".repeat(4 - (input.length % 4))
  const b64 = input.replace(/-/g, "+").replace(/_/g, "/") + pad
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}
