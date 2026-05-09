"use client"
import {
  startRegistration,
  startAuthentication,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
  type AuthenticationResponseJSON,
} from "@simplewebauthn/browser"

export type RegisterResult = {
  credentialId: string // base64url
  passkeyIdHash: string // hex
  userHandle: string
  network: { rpcUrl: string; programId: string; environment: string; authorityPubkey: string }
}

/**
 * Registers a new passkey for this device. The browser prompts the platform
 * authenticator (Touch ID / Face ID / Windows Hello / Android biometric).
 *
 * Returns the credentialId and the SHA-256(rawId) hex string used as the
 * Solana PDA seed material.
 */
export async function registerPasskey(): Promise<RegisterResult> {
  const optsResp = await fetch("/api/webauthn/register/options", { method: "POST" })
  if (!optsResp.ok) throw new Error(`register/options failed: ${optsResp.status}`)
  const { options, userHandle } = (await optsResp.json()) as {
    options: PublicKeyCredentialCreationOptionsJSON
    userHandle: string
  }

  const att: RegistrationResponseJSON = await startRegistration({ optionsJSON: options })

  const verifyResp = await fetch("/api/webauthn/register/verify", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ userHandle, attestation: att }),
  })
  if (!verifyResp.ok) {
    const txt = await verifyResp.text()
    throw new Error(`register/verify failed: ${verifyResp.status} ${txt}`)
  }
  return (await verifyResp.json()) as RegisterResult
}

/**
 * Authenticates the user against an existing credential to release the seal.
 * The challenge is bound to the verifier's session (sessionId).
 */
export async function authenticatePasskey(args: {
  sessionId: string
  credentialId: string
}): Promise<AuthenticationResponseJSON> {
  const optsResp = await fetch("/api/webauthn/auth/options", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sessionId: args.sessionId, credentialId: args.credentialId }),
  })
  if (!optsResp.ok) throw new Error(`auth/options failed: ${optsResp.status}`)
  const { options } = (await optsResp.json()) as {
    options: PublicKeyCredentialRequestOptionsJSON
  }
  return await startAuthentication({ optionsJSON: options })
}
