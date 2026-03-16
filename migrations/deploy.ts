// Migrations: anchor migrate
// Deploy devnet: anchor deploy --provider.cluster devnet
// Example Devnet tx (replace with actual after first deploy):
// https://explorer.solana.com/tx/<SIGNATURE>?cluster=devnet

import * as anchor from "@coral-xyz/anchor";

export = async function (_provider: anchor.Provider) {
  const programId =
    anchor.workspace.EscrowEngine?.programId ??
    new anchor.web3.PublicKey("Escro11111111111111111111111111111111111111");
  console.log("Escrow Engine program ID:", programId.toBase58());
};
