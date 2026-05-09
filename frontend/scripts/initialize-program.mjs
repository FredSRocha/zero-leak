// Initialize program for Devnet deployment
// RUN ONCE: node scripts/initialize-program.mjs
import * as anchor from "@coral-xyz/anchor";
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { Keypair, PublicKey, Connection, clusterApiUrl } from "@solana/web3.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

// --- Config: adjust these paths ---
const IDL_PATH = join(__dirname, "zero_leak.json");
const WALLET_PATH = process.env.HOME + "/.config/solana/id.json";
const PROGRAM_ID = "Gc4gctNHzd8PRA1dpfsc6DyxX3Tg8GefXYs8PNcq7Wa2";

const idl = JSON.parse(readFileSync(IDL_PATH, "utf8"));
const keypairBytes = JSON.parse(readFileSync(WALLET_PATH, "utf8"));
const deployer = Keypair.fromSecretKey(Uint8Array.from(keypairBytes));

const connection = new Connection(clusterApiUrl("devnet"), "confirmed");
const wallet = new anchor.Wallet(deployer);
const provider = new anchor.AnchorProvider(connection, wallet, {
  commitment: "confirmed",
});
anchor.setProvider(provider);

const programId = new PublicKey(PROGRAM_ID);
const program = new anchor.Program(idl, provider);

const [programConfigPda] = PublicKey.findProgramAddressSync(
  [Buffer.from("config")],
  programId,
);

// Check if already initialized
try {
  const existing = await program.account.programConfig.fetch(programConfigPda);
  console.log("✅ program_config already initialized:");
  console.log("   authority:", existing.authority.toBase58());
  console.log("   paused:   ", existing.paused);
  process.exit(0);
} catch {
  console.log("⏳ program_config not found — initializing...");
}

const tx = await program.methods.initializeProgram().rpc();

console.log("✅ Done! Tx:", tx);
console.log("   PDA:", programConfigPda.toBase58());
