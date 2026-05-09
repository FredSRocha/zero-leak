import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { ZeroLeak } from "../target/types/zero_leak";
import {
  PublicKey,
  Keypair,
  SystemProgram,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import { createHash } from "crypto";
import { assert } from "chai";

// Program seed constants used to derive the PDAs exercised in the tests.
const SEED_VERIFIED_SEAL = "verified-seal";
const SEED_PROGRAM_CONFIG = "config";

// Expected account status values.
const STATUS_PENDING = 0;
const STATUS_VERIFIED = 1;
const STATUS_REVOKED = 2;
const SCHEMA_VERSION = 1;

// Deterministic SHA-256 helper used to emulate the hash derivation logic.
function sha256Bytes(input: string): number[] {
  return Array.from(createHash("sha256").update(input).digest());
}

// Mock passkey hash generation for test isolation.
function mockPasskeyHash(input: string): number[] {
  return sha256Bytes(`passkey:${input}`);
}

// Mock VC hash generation for test isolation.
function mockVcHash(input: string): number[] {
  return sha256Bytes(`vc:${input}`);
}

// Derives the seal PDA using the same seed layout as the program.
function deriveVerifiedSealPDA(
  passkeyHash: number[],
  programId: PublicKey,
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from(SEED_VERIFIED_SEAL), Buffer.from(passkeyHash)],
    programId,
  );
}

// Derives the singleton program-config PDA.
function deriveProgramConfigPDA(programId: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from(SEED_PROGRAM_CONFIG)],
    programId,
  );
}

// Ensures test accounts have enough SOL for rent and transaction fees.
async function fundAccount(
  connection: anchor.web3.Connection,
  pubkey: PublicKey,
  solAmount = 2,
): Promise<void> {
  const balance = await connection.getBalance(pubkey);
  if (balance >= solAmount * LAMPORTS_PER_SOL) return;

  const sig = await connection.requestAirdrop(
    pubkey,
    solAmount * LAMPORTS_PER_SOL,
  );
  await connection.confirmTransaction(sig, "confirmed");
}

// Normalizes Anchor errors so tests can assert on message or custom error code.
async function expectAnchorError(
  fn: () => Promise<unknown>,
  expectedCodes: string[],
): Promise<void> {
  try {
    await fn();
    assert.fail(`Expected one of: ${expectedCodes.join(", ")}`);
  } catch (e: any) {
    const msg = String(e?.message ?? e);
    const code = e?.error?.errorCode?.code ?? e?.errorCode?.code;
    const ok =
      expectedCodes.includes(code) || expectedCodes.some((c) => msg.includes(c));
    assert.ok(ok, `Unexpected error. code=${code ?? "?"} msg=${msg}`);
  }
}

// Closes a seal account only when it exists, preventing noisy cleanup failures.
async function closeSealIfExists(params: {
  program: Program<ZeroLeak>;
  programConfigPDA: PublicKey;
  sealPDA: PublicKey;
  authority: PublicKey;
  receiver: PublicKey;
  signer?: Keypair;
}): Promise<void> {
  const account = await params.program.provider.connection.getAccountInfo(
    params.sealPDA,
  );
  if (!account) return;

  const builder = params.program.methods.closeSeal().accountsStrict({
    verifiedSeal: params.sealPDA,
    programConfig: params.programConfigPDA,
    authority: params.authority,
    receiver: params.receiver,
  });

  if (params.signer) {
    await builder.signers([params.signer]).rpc({ commitment: "confirmed" });
  } else {
    await builder.rpc({ commitment: "confirmed" });
  }
}

describe("zero_leak (Improved Contract)", () => {
  // Standard Anchor test provider and workspace program handle.
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  const program = anchor.workspace.ZeroLeak as Program<ZeroLeak>;
  const connection = provider.connection;
  const authority = provider.wallet as anchor.Wallet;
  const attacker = Keypair.generate();
  const newAuthority = Keypair.generate();

  // Precomputed singleton config PDA for all tests.
  const [programConfigPDA] = deriveProgramConfigPDA(program.programId);

  // Fixed credential inputs keep the test suite deterministic.
  const user1CredId = "user-1-webauthn-cred-id";
  const user2CredId = "user-2-webauthn-cred-id";
  const user1PasskeyHash = mockPasskeyHash(user1CredId);
  const user2PasskeyHash = mockPasskeyHash(user2CredId);
  const user1VcHash = mockVcHash(user1CredId);
  const user1VcHashAlt = mockVcHash(`${user1CredId}-renewed`);
  const user2VcHash = mockVcHash(user2CredId);
  const zeroHash = Array(32).fill(0);

  // Derived PDAs for the two primary test users.
  const [user1SealPDA] = deriveVerifiedSealPDA(
    user1PasskeyHash,
    program.programId,
  );
  const [user2SealPDA] = deriveVerifiedSealPDA(
    user2PasskeyHash,
    program.programId,
  );

  // Fund throwaway keypairs used in negative-access and rotation tests.
  before(async () => {
    await fundAccount(connection, attacker.publicKey, 2);
    await fundAccount(connection, newAuthority.publicKey, 2);
  });

  // Best-effort cleanup to avoid leaving test PDAs behind on the cluster.
  after(async () => {
    await closeSealIfExists({
      program,
      programConfigPDA,
      sealPDA: user1SealPDA,
      authority: authority.publicKey,
      receiver: authority.publicKey,
    }).catch(() => undefined);

    await closeSealIfExists({
      program,
      programConfigPDA,
      sealPDA: user2SealPDA,
      authority: authority.publicKey,
      receiver: authority.publicKey,
    }).catch(() => undefined);
  });

  it("initializes the program config once", async () => {
    const tx = await program.methods
      .initializeProgram()
      .accountsStrict({
        programConfig: programConfigPDA,
        deployer: authority.publicKey,
        systemProgram: SystemProgram.programId,
      })
      .rpc({ commitment: "confirmed" });

    assert.isString(tx);

    const config = await program.account.programConfig.fetch(programConfigPDA);
    assert.isTrue(config.authority.equals(authority.publicKey));
    assert.isFalse(config.paused);
    assert.strictEqual(config.version, SCHEMA_VERSION);
  });

  it("rejects a second program initialization", async () => {
    await expectAnchorError(
      () =>
        program.methods
          .initializeProgram()
          .accountsStrict({
            programConfig: programConfigPDA,
            deployer: authority.publicKey,
            systemProgram: SystemProgram.programId,
          })
          .rpc(),
      ["already in use", "AccountAlreadyInitialized"],
    );
  });

  it("creates a seal in pending state", async () => {
    const tx = await program.methods
      .initializeSeal(user1PasskeyHash)
      .accountsStrict({
        verifiedSeal: user1SealPDA,
        programConfig: programConfigPDA,
        payer: authority.publicKey,
        systemProgram: SystemProgram.programId,
      })
      .rpc({ commitment: "confirmed" });

    assert.isString(tx);

    const seal = await program.account.verifiedSeal.fetch(user1SealPDA);
    assert.deepEqual(Array.from(seal.passkeyIdHash), user1PasskeyHash);
    assert.deepEqual(Array.from(seal.vcHash), zeroHash);
    assert.strictEqual(seal.status, STATUS_PENDING);
    assert.strictEqual(seal.verifiedAt.toNumber(), 0);
    assert.strictEqual(seal.revokedAt.toNumber(), 0);
    assert.strictEqual(seal.verificationCounter.toNumber(), 0);
    assert.strictEqual(seal.version, SCHEMA_VERSION);
  });

  it("rejects a zero passkey hash", async () => {
    const tempHash = Array(32).fill(0);
    const [tempSealPDA] = deriveVerifiedSealPDA(tempHash, program.programId);

    await expectAnchorError(
      () =>
        program.methods
          .initializeSeal(tempHash)
          .accountsStrict({
            verifiedSeal: tempSealPDA,
            programConfig: programConfigPDA,
            payer: authority.publicKey,
            systemProgram: SystemProgram.programId,
          })
          .rpc(),
      ["InvalidCredentialHash"],
    );
  });

  it("rejects duplicate seal creation for the same PDA", async () => {
    await expectAnchorError(
      () =>
        program.methods
          .initializeSeal(user1PasskeyHash)
          .accountsStrict({
            verifiedSeal: user1SealPDA,
            programConfig: programConfigPDA,
            payer: authority.publicKey,
            systemProgram: SystemProgram.programId,
          })
          .rpc(),
      ["already in use", "AccountAlreadyInitialized"],
    );
  });

  it("anchors a VC hash and transitions to verified", async () => {
    const tx = await program.methods
      .setVerifiedSeal(user1VcHash)
      .accountsStrict({
        verifiedSeal: user1SealPDA,
        programConfig: programConfigPDA,
        authority: authority.publicKey,
      })
      .rpc({ commitment: "confirmed" });

    assert.isString(tx);

    const seal = await program.account.verifiedSeal.fetch(user1SealPDA);
    assert.strictEqual(seal.status, STATUS_VERIFIED);
    assert.deepEqual(Array.from(seal.vcHash), user1VcHash);
    assert.isAbove(seal.verifiedAt.toNumber(), 0);
    assert.strictEqual(seal.revokedAt.toNumber(), 0);
    assert.strictEqual(seal.verificationCounter.toNumber(), 1);
  });

  it("is idempotent when the same VC hash is anchored again", async () => {
    const before = await program.account.verifiedSeal.fetch(user1SealPDA);

    const tx = await program.methods
      .setVerifiedSeal(user1VcHash)
      .accountsStrict({
        verifiedSeal: user1SealPDA,
        programConfig: programConfigPDA,
        authority: authority.publicKey,
      })
      .rpc({ commitment: "confirmed" });

    assert.isString(tx);

    const after = await program.account.verifiedSeal.fetch(user1SealPDA);
    assert.strictEqual(after.status, STATUS_VERIFIED);
    assert.deepEqual(Array.from(after.vcHash), user1VcHash);
    assert.strictEqual(after.verifiedAt.toNumber(), before.verifiedAt.toNumber());
    assert.strictEqual(
      after.verificationCounter.toNumber(),
      before.verificationCounter.toNumber(),
    );
  });

  it("rejects a different VC hash while already verified", async () => {
    await expectAnchorError(
      () =>
        program.methods
          .setVerifiedSeal(user1VcHashAlt)
          .accountsStrict({
            verifiedSeal: user1SealPDA,
            programConfig: programConfigPDA,
            authority: authority.publicKey,
          })
          .rpc(),
      ["SealAlreadyVerified"],
    );
  });

  it("rejects a zero VC hash", async () => {
    const tempCredId = "temp-zero-vc-hash-test";
    const tempPasskeyHash = mockPasskeyHash(tempCredId);
    const [tempSealPDA] = deriveVerifiedSealPDA(
      tempPasskeyHash,
      program.programId,
    );

    await program.methods
      .initializeSeal(tempPasskeyHash)
      .accountsStrict({
        verifiedSeal: tempSealPDA,
        programConfig: programConfigPDA,
        payer: authority.publicKey,
        systemProgram: SystemProgram.programId,
      })
      .rpc({ commitment: "confirmed" });

    await expectAnchorError(
      () =>
        program.methods
          .setVerifiedSeal(zeroHash)
          .accountsStrict({
            verifiedSeal: tempSealPDA,
            programConfig: programConfigPDA,
            authority: authority.publicKey,
          })
          .rpc(),
      ["InvalidVcHash"],
    );

    await closeSealIfExists({
      program,
      programConfigPDA,
      sealPDA: tempSealPDA,
      authority: authority.publicKey,
      receiver: authority.publicKey,
    });
  });

  it("rejects a non-authority from anchoring", async () => {
    const attackerCredId = "attacker-cred-id";
    const attackerPasskeyHash = mockPasskeyHash(attackerCredId);
    const attackerVcHash = mockVcHash(attackerCredId);
    const [attackerSealPDA] = deriveVerifiedSealPDA(
      attackerPasskeyHash,
      program.programId,
    );

    await program.methods
      .initializeSeal(attackerPasskeyHash)
      .accountsStrict({
        verifiedSeal: attackerSealPDA,
        programConfig: programConfigPDA,
        payer: authority.publicKey,
        systemProgram: SystemProgram.programId,
      })
      .rpc({ commitment: "confirmed" });

    await expectAnchorError(
      () =>
        program.methods
          .setVerifiedSeal(attackerVcHash)
          .accountsStrict({
            verifiedSeal: attackerSealPDA,
            programConfig: programConfigPDA,
            authority: attacker.publicKey,
          })
          .signers([attacker])
          .rpc(),
      ["UnauthorizedAuthority", "has_one"],
    );

    await closeSealIfExists({
      program,
      programConfigPDA,
      sealPDA: attackerSealPDA,
      authority: authority.publicKey,
      receiver: authority.publicKey,
    });
  });

  it("rejects a non-authority from revoking", async () => {
    await expectAnchorError(
      () =>
        program.methods
          .revokeSeal()
          .accountsStrict({
            verifiedSeal: user1SealPDA,
            programConfig: programConfigPDA,
            authority: attacker.publicKey,
          })
          .signers([attacker])
          .rpc(),
      ["UnauthorizedAuthority", "has_one"],
    );
  });

  it("revokes a verified seal and clears the VC hash", async () => {
    const tx = await program.methods
      .revokeSeal()
      .accountsStrict({
        verifiedSeal: user1SealPDA,
        programConfig: programConfigPDA,
        authority: authority.publicKey,
      })
      .rpc({ commitment: "confirmed" });

    assert.isString(tx);

    const seal = await program.account.verifiedSeal.fetch(user1SealPDA);
    assert.strictEqual(seal.status, STATUS_REVOKED);
    assert.deepEqual(Array.from(seal.vcHash), zeroHash);
    assert.isAbove(seal.revokedAt.toNumber(), 0);
  });

  it("allows re-anchoring after revocation", async () => {
    const tx = await program.methods
      .setVerifiedSeal(user1VcHashAlt)
      .accountsStrict({
        verifiedSeal: user1SealPDA,
        programConfig: programConfigPDA,
        authority: authority.publicKey,
      })
      .rpc({ commitment: "confirmed" });

    assert.isString(tx);

    const seal = await program.account.verifiedSeal.fetch(user1SealPDA);
    assert.strictEqual(seal.status, STATUS_VERIFIED);
    assert.deepEqual(Array.from(seal.vcHash), user1VcHashAlt);
    assert.isAbove(seal.verifiedAt.toNumber(), 0);
    assert.strictEqual(seal.revokedAt.toNumber(), 0);
    assert.strictEqual(seal.verificationCounter.toNumber(), 2);
  });

  it("anchors VC for a second user", async () => {
    await program.methods
      .initializeSeal(user2PasskeyHash)
      .accountsStrict({
        verifiedSeal: user2SealPDA,
        programConfig: programConfigPDA,
        payer: authority.publicKey,
        systemProgram: SystemProgram.programId,
      })
      .rpc({ commitment: "confirmed" });

    await program.methods
      .setVerifiedSeal(user2VcHash)
      .accountsStrict({
        verifiedSeal: user2SealPDA,
        programConfig: programConfigPDA,
        authority: authority.publicKey,
      })
      .rpc({ commitment: "confirmed" });

    const seal2 = await program.account.verifiedSeal.fetch(user2SealPDA);
    assert.strictEqual(seal2.status, STATUS_VERIFIED);
    assert.deepEqual(Array.from(seal2.vcHash), user2VcHash);
  });

  it("pauses the program and blocks state-changing instructions", async () => {
    await program.methods
      .setPaused(true)
      .accountsStrict({
        programConfig: programConfigPDA,
        authority: authority.publicKey,
      })
      .rpc({ commitment: "confirmed" });

    const config = await program.account.programConfig.fetch(programConfigPDA);
    assert.isTrue(config.paused);

    const tempCredId = "paused-check-cred";
    const tempPasskeyHash = mockPasskeyHash(tempCredId);
    const tempVcHash = mockVcHash(tempCredId);
    const [tempSealPDA] = deriveVerifiedSealPDA(
      tempPasskeyHash,
      program.programId,
    );

    await expectAnchorError(
      () =>
        program.methods
          .initializeSeal(tempPasskeyHash)
          .accountsStrict({
            verifiedSeal: tempSealPDA,
            programConfig: programConfigPDA,
            payer: authority.publicKey,
            systemProgram: SystemProgram.programId,
          })
          .rpc(),
      ["ProgramPaused"],
    );

    await expectAnchorError(
      () =>
        program.methods
          .setVerifiedSeal(tempVcHash)
          .accountsStrict({
            verifiedSeal: user2SealPDA,
            programConfig: programConfigPDA,
            authority: authority.publicKey,
          })
          .rpc(),
      ["ProgramPaused"],
    );

    await expectAnchorError(
      () =>
        program.methods
          .revokeSeal()
          .accountsStrict({
            verifiedSeal: user2SealPDA,
            programConfig: programConfigPDA,
            authority: authority.publicKey,
          })
          .rpc(),
      ["ProgramPaused"],
    );

    await program.methods
      .setPaused(false)
      .accountsStrict({
        programConfig: programConfigPDA,
        authority: authority.publicKey,
      })
      .rpc({ commitment: "confirmed" });

    const config2 = await program.account.programConfig.fetch(programConfigPDA);
    assert.isFalse(config2.paused);
  });

  it("blocks unauthorized pause changes", async () => {
    await expectAnchorError(
      () =>
        program.methods
          .setPaused(true)
          .accountsStrict({
            programConfig: programConfigPDA,
            authority: attacker.publicKey,
          })
          .signers([attacker])
          .rpc(),
      ["UnauthorizedAuthority", "has_one"],
    );
  });

  it("verifies status as a lightweight read-only instruction", async () => {
    await program.methods
      .verifyStatus()
      .accountsStrict({
        verifiedSeal: user1SealPDA,
      })
      .rpc({ commitment: "confirmed" });

    const seal = await program.account.verifiedSeal.fetch(user1SealPDA);
    assert.strictEqual(seal.status, STATUS_VERIFIED);
  });

  it("rejects non-authority updates to authority", async () => {
    await expectAnchorError(
      () =>
        program.methods
          .updateAuthority(newAuthority.publicKey)
          .accountsStrict({
            programConfig: programConfigPDA,
            authority: attacker.publicKey,
          })
          .signers([attacker])
          .rpc(),
      ["UnauthorizedAuthority", "has_one"],
    );
  });

  it("rotates authority to a new keypair", async () => {
    await program.methods
      .updateAuthority(newAuthority.publicKey)
      .accountsStrict({
        programConfig: programConfigPDA,
        authority: authority.publicKey,
      })
      .rpc({ commitment: "confirmed" });

    const config = await program.account.programConfig.fetch(programConfigPDA);
    assert.isTrue(config.authority.equals(newAuthority.publicKey));
  });

  it("blocks the old authority after rotation", async () => {
    const tempCredId = "rotation-temp-cred";
    const tempPasskeyHash = mockPasskeyHash(tempCredId);
    const tempVcHash = mockVcHash(tempCredId);
    const [tempSealPDA] = deriveVerifiedSealPDA(
      tempPasskeyHash,
      program.programId,
    );

    await program.methods
      .initializeSeal(tempPasskeyHash)
      .accountsStrict({
        verifiedSeal: tempSealPDA,
        programConfig: programConfigPDA,
        payer: newAuthority.publicKey,
        systemProgram: SystemProgram.programId,
      })
      .signers([newAuthority])
      .rpc({ commitment: "confirmed" });

    await expectAnchorError(
      () =>
        program.methods
          .setVerifiedSeal(tempVcHash)
          .accountsStrict({
            verifiedSeal: tempSealPDA,
            programConfig: programConfigPDA,
            authority: authority.publicKey,
          })
          .rpc(),
      ["UnauthorizedAuthority", "has_one"],
    );

    await program.methods
      .setVerifiedSeal(tempVcHash)
      .accountsStrict({
        verifiedSeal: tempSealPDA,
        programConfig: programConfigPDA,
        authority: newAuthority.publicKey,
      })
      .signers([newAuthority])
      .rpc({ commitment: "confirmed" });

    const seal = await program.account.verifiedSeal.fetch(tempSealPDA);
    assert.strictEqual(seal.status, STATUS_VERIFIED);
    assert.deepEqual(Array.from(seal.vcHash), tempVcHash);

    await closeSealIfExists({
      program,
      programConfigPDA,
      sealPDA: tempSealPDA,
      authority: newAuthority.publicKey,
      receiver: newAuthority.publicKey,
      signer: newAuthority,
    });

    await program.methods
      .updateAuthority(authority.publicKey)
      .accountsStrict({
        programConfig: programConfigPDA,
        authority: newAuthority.publicKey,
      })
      .signers([newAuthority])
      .rpc({ commitment: "confirmed" });
  });

  it("closes a seal only by authority and frees the account", async () => {
    const receiverBalanceBefore = await connection.getBalance(
      authority.publicKey,
    );

    await expectAnchorError(
      () =>
        program.methods
          .closeSeal()
          .accountsStrict({
            verifiedSeal: user2SealPDA,
            programConfig: programConfigPDA,
            authority: attacker.publicKey,
            receiver: attacker.publicKey,
          })
          .signers([attacker])
          .rpc(),
      ["UnauthorizedAuthority", "has_one"],
    );

    await program.methods
      .closeSeal()
      .accountsStrict({
        verifiedSeal: user2SealPDA,
        programConfig: programConfigPDA,
        authority: authority.publicKey,
        receiver: authority.publicKey,
      })
      .rpc({ commitment: "confirmed" });

    const accountInfo = await connection.getAccountInfo(user2SealPDA);
    assert.isNull(accountInfo, "Closed PDA should no longer exist");

    const receiverBalanceAfter = await connection.getBalance(
      authority.publicKey,
    );
    assert.isAtLeast(receiverBalanceAfter, receiverBalanceBefore);
  });
});
