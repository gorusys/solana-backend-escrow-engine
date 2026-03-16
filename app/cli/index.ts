#!/usr/bin/env node
/**
 * Minimal CLI for Escrow Engine.
 * Usage: npx ts-node app/cli/index.ts <command> [options]
 * Commands: initialize-config | create-escrow | deposit | release | cancel | get-escrow
 */

import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { PublicKey, Keypair } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import * as fs from "fs";
import * as path from "path";

const PROGRAM_ID = new PublicKey("Escro11111111111111111111111111111111111111");

const SEEDS = {
  config: Buffer.from("config"),
  escrow: Buffer.from("escrow"),
  user: Buffer.from("user"),
  vault: Buffer.from("vault"),
};

function getProgram(provider: anchor.Provider): Program {
  const idl = JSON.parse(
    fs.readFileSync(
      path.join(__dirname, "../../target/idl/escrow_engine.json"),
      "utf8"
    )
  );
  return new Program(idl, PROGRAM_ID, provider);
}

function configPda(programId: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([SEEDS.config], programId);
}

function escrowPda(maker: PublicKey, escrowId: PublicKey, programId: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [SEEDS.escrow, maker.toBuffer(), escrowId.toBuffer()],
    programId
  );
}

function userPda(owner: PublicKey, programId: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([SEEDS.user, owner.toBuffer()], programId);
}

function vaultPda(escrow: PublicKey, programId: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync([SEEDS.vault, escrow.toBuffer()], programId);
}

async function getProvider(): Promise<anchor.Provider> {
  const url = process.env.RPC_URL || "https://api.devnet.solana.com";
  const connection = new anchor.web3.Connection(url);
  const walletPath = process.env.ANCHOR_WALLET || path.join(process.env.HOME || "", ".config/solana/id.json");
  let wallet: anchor.Wallet;
  try {
    const keypair = Keypair.fromSecretKey(
      new Uint8Array(JSON.parse(fs.readFileSync(walletPath, "utf8")))
    );
    wallet = new anchor.Wallet(keypair);
  } catch {
    throw new Error("Wallet not found. Set ANCHOR_WALLET or use ~/.config/solana/id.json");
  }
  return new anchor.AnchorProvider(connection, wallet, { commitment: "confirmed" });
}

async function initializeConfig() {
  const provider = await getProvider();
  const program = getProgram(provider);
  const authority = provider.wallet.publicKey;
  const releaseAuthority = Number(process.env.RELEASE_AUTHORITY ?? process.argv[3] ?? "2"); // 0=maker, 1=taker, 2=both
  const [configKey] = configPda(program.programId);

  const tx = await program.methods
    .initializeConfig({ releaseAuthority: releaseAuthority })
    .accounts({
      authority,
      config: configKey,
      systemProgram: anchor.web3.SystemProgram.programId,
    })
    .rpc();

  console.log("initialize-config tx:", tx);
}

async function createEscrow() {
  const provider = await getProvider();
  const program = getProgram(provider);
  const maker = provider.wallet.publicKey;
  const takerStr = process.env.TAKER || process.argv[3];
  const mintStr = process.env.MINT || process.argv[4];
  const amountStr = process.env.AMOUNT || process.argv[5];
  if (!takerStr || !mintStr || !amountStr) {
    console.error("Usage: create-escrow <taker_pubkey> <mint_pubkey> <amount>");
    process.exit(1);
  }
  const taker = new PublicKey(takerStr);
  const mint = new PublicKey(mintStr);
  const amount = Number(amountStr);
  const escrowId = Keypair.generate();
  const [escrowPdaKey] = escrowPda(maker, escrowId.publicKey, program.programId);
  const [makerUser] = userPda(maker, program.programId);
  const [takerUser] = userPda(taker, program.programId);
  const [configKey] = configPda(program.programId);
  const [vaultKey] = vaultPda(escrowPdaKey, program.programId);
  const vaultAta = getAssociatedTokenAddressSync(mint, vaultKey, true);

  const tx = await program.methods
    .createEscrow({ mint, amount })
    .accounts({
      maker,
      escrowId: escrowId.publicKey,
      taker,
      escrow: escrowPdaKey,
      makerUserAccount: makerUser,
      takerUserAccount: takerUser,
      vault: vaultKey,
      vaultAta,
      config: configKey,
      mint,
      systemProgram: anchor.web3.SystemProgram.programId,
      tokenProgram: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"),
      associatedTokenProgram: new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"),
    })
    .signers([escrowId])
    .rpc();

  console.log("create-escrow tx:", tx);
  console.log("escrow PDA:", escrowPdaKey.toBase58());
  console.log("escrow_id (save for deposit/release/cancel):", escrowId.publicKey.toBase58());
  // Example: https://explorer.solana.com/tx/<tx>?cluster=devnet
}

async function deposit() {
  const provider = await getProvider();
  const program = getProgram(provider);
  const maker = provider.wallet.publicKey;
  const escrowIdStr = process.env.ESCROW_ID || process.argv[3];
  const amountStr = process.env.AMOUNT || process.argv[4];
  if (!escrowIdStr || !amountStr) {
    console.error("Usage: deposit <escrow_id_pubkey> <amount>");
    process.exit(1);
  }
  const escrowId = new PublicKey(escrowIdStr);
  const amount = new anchor.BN(amountStr);
  const [escrowPdaKey] = escrowPda(maker, escrowId, program.programId);
  const [vaultKey] = vaultPda(escrowPdaKey, program.programId);
  const mint = (await program.account.escrowAccount.fetch(escrowPdaKey)).mint;
  const makerAta = getAssociatedTokenAddressSync(mint, maker);
  const vaultAta = getAssociatedTokenAddressSync(mint, vaultKey, true);

  const tx = await program.methods
    .deposit(amount)
    .accounts({
      maker,
      escrowId,
      escrow: escrowPdaKey,
      vault: vaultKey,
      makerAta,
      vaultAta,
      tokenProgram: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"),
    })
    .rpc();

  console.log("deposit tx:", tx);
}

async function release() {
  const provider = await getProvider();
  const program = getProgram(provider);
  const releaser = provider.wallet.publicKey;
  const escrowIdStr = process.env.ESCROW_ID || process.argv[3];
  const makerStr = process.env.MAKER || process.argv[4];
  if (!escrowIdStr || !makerStr) {
    console.error("Usage: release <escrow_id_pubkey> <maker_pubkey>");
    process.exit(1);
  }
  const escrowId = new PublicKey(escrowIdStr);
  const maker = new PublicKey(makerStr);
  const [escrowPdaKey] = escrowPda(maker, escrowId, program.programId);
  const escrowData = await program.account.escrowAccount.fetch(escrowPdaKey);
  const taker = (escrowData as { taker: PublicKey }).taker;
  const mint = (escrowData as { mint: PublicKey }).mint;
  const [vaultKey] = vaultPda(escrowPdaKey, program.programId);
  const [configKey] = configPda(program.programId);
  const vaultAta = getAssociatedTokenAddressSync(mint, vaultKey, true);
  const takerAta = getAssociatedTokenAddressSync(mint, taker);

  const tx = await program.methods
    .release()
    .accounts({
      releaser,
      escrowId,
      escrow: escrowPdaKey,
      vault: vaultKey,
      takerAta,
      vaultAta,
      config: configKey,
      tokenProgram: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"),
    })
    .rpc();

  console.log("release tx:", tx);
}

async function cancel() {
  const provider = await getProvider();
  const program = getProgram(provider);
  const maker = provider.wallet.publicKey;
  const escrowIdStr = process.env.ESCROW_ID || process.argv[3];
  if (!escrowIdStr) {
    console.error("Usage: cancel <escrow_id_pubkey>");
    process.exit(1);
  }
  const escrowId = new PublicKey(escrowIdStr);
  const [escrowPdaKey] = escrowPda(maker, escrowId, program.programId);
  const [vaultKey] = vaultPda(escrowPdaKey, program.programId);
  const mint = (await program.account.escrowAccount.fetch(escrowPdaKey)).mint;
  const makerAta = getAssociatedTokenAddressSync(mint, maker);
  const vaultAta = getAssociatedTokenAddressSync(mint, vaultKey, true);

  const tx = await program.methods
    .cancel()
    .accounts({
      maker,
      escrowId,
      escrow: escrowPdaKey,
      vault: vaultKey,
      makerAta,
      vaultAta,
      tokenProgram: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"),
    })
    .rpc();

  console.log("cancel tx:", tx);
}

async function getEscrow() {
  const provider = await getProvider();
  const program = getProgram(provider);
  const makerStr = process.env.MAKER || process.argv[3];
  const escrowIdStr = process.env.ESCROW_ID || process.argv[4];
  if (!makerStr || !escrowIdStr) {
    console.error("Usage: get-escrow <maker_pubkey> <escrow_id_pubkey>");
    process.exit(1);
  }
  const maker = new PublicKey(makerStr);
  const escrowId = new PublicKey(escrowIdStr);
  const [escrowPdaKey] = escrowPda(maker, escrowId, program.programId);
  try {
    const data = await program.account.escrowAccount.fetch(escrowPdaKey);
    console.log("Escrow:", escrowPdaKey.toBase58());
    console.log(JSON.stringify(data, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2));
  } catch (e) {
    console.error("Escrow not found or invalid:", e);
    process.exit(1);
  }
}

async function main() {
  const cmd = process.argv[2];
  if (cmd === "initialize-config") await initializeConfig();
  else if (cmd === "create-escrow") await createEscrow();
  else if (cmd === "deposit") await deposit();
  else if (cmd === "release") await release();
  else if (cmd === "cancel") await cancel();
  else if (cmd === "get-escrow") await getEscrow();
  else {
    console.error("Commands: initialize-config | create-escrow | deposit | release | cancel | get-escrow");
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
