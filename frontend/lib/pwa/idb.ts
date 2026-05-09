"use client"
import type { Ciphertext } from "./aes"

/**
 * Tiny IndexedDB wrapper for the Zero Leak PWA vault.
 *
 * Object stores:
 *   - "meta"        : { id: "self", credentialId, passkeyIdHash, userHandle, network, createdAt }
 *   - "keys"        : { id: "vault-key", key: CryptoKey (non-extractable) }
 *   - "credentials" : { id: "vc", payload: Ciphertext }
 */

const DB_NAME = "zero-leak-vault"
const DB_VERSION = 1

export type VaultMeta = {
  id: "self"
  credentialId: string // base64url
  passkeyIdHash: string // hex
  userHandle: string
  rpcUrl: string
  programId: string
  createdAt: number
  sealPda?: string
  sealStatus?: number
  vcHashHex?: string
}

export type StoredKey = { id: "vault-key"; key: CryptoKey }
export type StoredCiphertext = { id: "vc"; payload: Ciphertext }

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "id" })
      if (!db.objectStoreNames.contains("keys")) db.createObjectStore("keys", { keyPath: "id" })
      if (!db.objectStoreNames.contains("credentials")) {
        db.createObjectStore("credentials", { keyPath: "id" })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function withStore<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(storeName, mode)
    const store = tx.objectStore(storeName)
    const req = fn(store)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
    tx.oncomplete = () => db.close()
    tx.onerror = () => {
      db.close()
      reject(tx.error)
    }
  })
}

// ----- meta -----

export async function saveMeta(meta: VaultMeta): Promise<void> {
  await withStore("meta", "readwrite", (s) => s.put(meta))
}

export async function loadMeta(): Promise<VaultMeta | null> {
  return (await withStore<VaultMeta | undefined>("meta", "readonly", (s) => s.get("self"))) ?? null
}

// ----- vault key -----

export async function saveVaultKey(key: CryptoKey): Promise<void> {
  await withStore("keys", "readwrite", (s) => s.put({ id: "vault-key", key } as StoredKey))
}

export async function loadVaultKey(): Promise<CryptoKey | null> {
  const stored = await withStore<StoredKey | undefined>("keys", "readonly", (s) => s.get("vault-key"))
  return stored?.key ?? null
}

// ----- encrypted VC -----

export async function saveCiphertext(payload: Ciphertext): Promise<void> {
  await withStore("credentials", "readwrite", (s) =>
    s.put({ id: "vc", payload } as StoredCiphertext),
  )
}

export async function loadCiphertext(): Promise<Ciphertext | null> {
  const stored = await withStore<StoredCiphertext | undefined>("credentials", "readonly", (s) =>
    s.get("vc"),
  )
  return stored?.payload ?? null
}

export async function clearCiphertext(): Promise<void> {
  await withStore("credentials", "readwrite", (s) => s.delete("vc"))
}

// ----- nuke entire vault (e.g. on revoke) -----

export async function destroyVault(): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME)
    req.onsuccess = () => resolve()
    req.onerror = () => reject(req.error)
    req.onblocked = () => resolve()
  })
}
