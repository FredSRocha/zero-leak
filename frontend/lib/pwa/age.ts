/**
 * Off-chain age engine.
 *
 * The DOB never leaves the user's device. The PWA computes the age locally,
 * derives a boolean predicate (age >= required), and only that predicate
 * (signed via WebAuthn) is sent over the wire.
 */

export function computeAgeYears(dobIso: string, now: Date = new Date()): number {
  const dob = parseDob(dobIso)
  let age = now.getUTCFullYear() - dob.getUTCFullYear()
  const m = now.getUTCMonth() - dob.getUTCMonth()
  if (m < 0 || (m === 0 && now.getUTCDate() < dob.getUTCDate())) age--
  return age
}

export function meetsAge(dobIso: string, requiredAge: number, now: Date = new Date()): boolean {
  return computeAgeYears(dobIso, now) >= requiredAge
}

export function parseDob(dobIso: string): Date {
  // Accept YYYY-MM-DD only — strict.
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dobIso)
  if (!m) throw new Error(`Invalid DOB: expected YYYY-MM-DD, got "${dobIso}"`)
  const y = Number(m[1])
  const mo = Number(m[2]) - 1
  const d = Number(m[3])
  const date = new Date(Date.UTC(y, mo, d))
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== mo ||
    date.getUTCDate() !== d
  ) {
    throw new Error(`Invalid DOB date: ${dobIso}`)
  }
  return date
}
