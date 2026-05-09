import "server-only"

/**
 * In-memory passkey registry.
 *
 * Maps the WebAuthn credentialId (base64url) and the derived passkey_id_hash
 * (hex SHA-256 of the rawId) to the credential's public key + metadata.
 *
 * In production this MUST be backed by a durable store (Postgres / KV / Redis).
 * For the demo we keep a singleton on the Node module scope.
 */

export type StoredPasskey = {
  credentialId: string // base64url encoded
  publicKey: string // base64url encoded COSE public key
  counter: number
  transports?: string[]
  passkeyIdHash: string // hex(SHA-256(rawId))
  userHandle: string // random opaque user identifier (no PII)
  createdAt: number
}

type Registry = {
  byCredentialId: Map<string, StoredPasskey>
  byPasskeyHash: Map<string, StoredPasskey>
  /** Active registration challenges: userHandle -> challenge */
  registrationChallenges: Map<string, string>
  /** Active authentication challenges: sessionId -> challenge */
  authChallenges: Map<string, { challenge: string; createdAt: number }>
}

const globalKey = "__zero_leak_passkey_registry__"
const g = globalThis as unknown as Record<string, Registry | undefined>

function getRegistry(): Registry {
  if (!g[globalKey]) {
    g[globalKey] = {
      byCredentialId: new Map(),
      byPasskeyHash: new Map(),
      registrationChallenges: new Map(),
      authChallenges: new Map(),
    }
  }
  return g[globalKey]!
}

export function savePasskey(passkey: StoredPasskey): void {
  const reg = getRegistry()
  reg.byCredentialId.set(passkey.credentialId, passkey)
  reg.byPasskeyHash.set(passkey.passkeyIdHash, passkey)
}

export function getPasskeyByCredentialId(credentialId: string): StoredPasskey | null {
  return getRegistry().byCredentialId.get(credentialId) ?? null
}

export function getPasskeyByHash(passkeyIdHash: string): StoredPasskey | null {
  return getRegistry().byPasskeyHash.get(passkeyIdHash) ?? null
}

export function setRegistrationChallenge(userHandle: string, challenge: string): void {
  getRegistry().registrationChallenges.set(userHandle, challenge)
}

export function consumeRegistrationChallenge(userHandle: string): string | null {
  const reg = getRegistry()
  const c = reg.registrationChallenges.get(userHandle) ?? null
  if (c) reg.registrationChallenges.delete(userHandle)
  return c
}

export function setAuthChallenge(sessionId: string, challenge: string): void {
  getRegistry().authChallenges.set(sessionId, { challenge, createdAt: Date.now() })
}

export function consumeAuthChallenge(sessionId: string): string | null {
  const reg = getRegistry()
  const entry = reg.authChallenges.get(sessionId)
  if (!entry) return null
  reg.authChallenges.delete(sessionId)
  // Expire after 5 minutes
  if (Date.now() - entry.createdAt > 5 * 60_000) return null
  return entry.challenge
}

export function updatePasskeyCounter(credentialId: string, counter: number): void {
  const pk = getPasskeyByCredentialId(credentialId)
  if (pk) {
    pk.counter = counter
    savePasskey(pk)
  }
}
