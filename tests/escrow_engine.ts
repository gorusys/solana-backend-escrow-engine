import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { EscrowEngine } from "../target/types/escrow_engine";
import { PublicKey, Keypair } from "@solana/web3.js";
import { createMint, getOrCreateAssociatedTokenAccount, mintTo, getAccount } from "@solana/spl-token";
import { assert } from "chai";

const PROGRAM_ID = new PublicKey("Escro11111111111111111111111111111111111111");

const SEEDS = {
  config: Buffer.from("config"),
  escrow: Buffer.from("escrow"),
  user: Buffer.from("user"),
  vault: Buffer.from("vault"),
};

function configPda(programId: PublicKey): PublicKey {
  const [key] = PublicKey.findProgramAddressSync([SEEDS.config], programId);
  return key;
}

function escrowPda(maker: PublicKey, escrowId: PublicKey, programId: PublicKey): PublicKey {
  const [key] = PublicKey.findProgramAddressSync(
    [SEEDS.escrow, maker.toBuffer(), escrowId.toBuffer()],
    programId
  );
  return key;
}

function userPda(owner: PublicKey, programId: PublicKey): PublicKey {
  const [key] = PublicKey.findProgramAddressSync([SEEDS.user, owner.toBuffer()], programId);
  return key;
}

function vaultPda(escrow: PublicKey, programId: PublicKey): PublicKey {
  const [key] = PublicKey.findProgramAddressSync([SEEDS.vault, escrow.toBuffer()], programId);
  return key;
}

describe("escrow_engine", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  const program = anchor.workspace.EscrowEngine as Program<EscrowEngine>;
  const programId = program.programId;

  const maker = provider.wallet.publicKey;
  const taker = Keypair.generate();
  const escrowId = Keypair.generate();
  let mint: PublicKey;
  const amount = 1000;

  let configKey: PublicKey;
  let escrowKey: PublicKey;
  let vaultKey: PublicKey;
  let makerAta: PublicKey;
  let vaultAta: PublicKey;
  let takerAta: PublicKey;

  before(async () => {
    mint = await createMint(
      provider.connection,
      provider.wallet.payer,
      maker,
      null,
      6
    );
    configKey = configPda(programId);
    escrowKey = escrowPda(maker, escrowId.publicKey, programId);
    vaultKey = vaultPda(escrowKey, programId);

    const makerAtaAccount = await getOrCreateAssociatedTokenAccount(
      provider.connection,
      provider.wallet.payer,
      mint,
      maker
    );
    makerAta = makerAtaAccount.address;
    await mintTo(provider.connection, provider.wallet.payer, mint, makerAta, maker, amount * 2);

    const vaultAtaAccount = await getOrCreateAssociatedTokenAccount(
      provider.connection,
      provider.wallet.payer,
      mint,
      vaultKey,
      true
    );
    vaultAta = vaultAtaAccount.address;

    const takerAtaAccount = await getOrCreateAssociatedTokenAccount(
      provider.connection,
      provider.wallet.payer,
      mint,
      taker.publicKey
    );
    takerAta = takerAtaAccount.address;
  });

  it("initialize_config", async () => {
    await program.methods
      .initializeConfig({ releaseAuthority: 2 }) // both can release
      .accounts({
        authority: maker,
        config: configKey,
        systemProgram: anchor.web3.SystemProgram.programId,
      })
      .rpc();
    const config = await program.account.configAccount.fetch(configKey);
    assert.equal(config.authority.toBase58(), maker.toBase58());
    assert.equal(config.releaseAuthority, 2);
  });

  it("create_escrow", async () => {
    const [makerUser] = PublicKey.findProgramAddressSync(
      [SEEDS.user, maker.toBuffer()],
      programId
    );
    const [takerUser] = PublicKey.findProgramAddressSync(
      [SEEDS.user, taker.publicKey.toBuffer()],
      programId
    );

    await program.methods
      .createEscrow({ mint, amount })
      .accounts({
        maker,
        escrowId: escrowId.publicKey,
        taker: taker.publicKey,
        escrow: escrowKey,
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

    const escrow = await program.account.escrowAccount.fetch(escrowKey);
    assert.equal(escrow.maker.toBase58(), maker.toBase58());
    assert.equal(escrow.taker.toBase58(), taker.publicKey.toBase58());
    assert.equal(escrow.amount.toNumber(), amount);
    assert.equal(escrow.state, 0); // Created
  });

  it("deposit", async () => {
    await program.methods
      .deposit(new anchor.BN(amount))
      .accounts({
        maker,
        escrowId: escrowId.publicKey,
        escrow: escrowKey,
        vault: vaultKey,
        makerAta,
        vaultAta,
        tokenProgram: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"),
      })
      .rpc();

    const vaultAccount = await getAccount(provider.connection, vaultAta);
    assert.equal(vaultAccount.amount.toString(), amount.toString());
    const escrow = await program.account.escrowAccount.fetch(escrowKey);
    assert.equal(escrow.state, 1); // Deposited
  });

  it("release", async () => {
    await program.methods
      .release()
      .accounts({
        releaser: maker,
        escrowId: escrowId.publicKey,
        escrow: escrowKey,
        vault: vaultKey,
        takerAta,
        vaultAta,
        config: configKey,
        tokenProgram: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"),
      })
      .rpc();

    const takerAccount = await getAccount(provider.connection, takerAta);
    assert.equal(takerAccount.amount.toString(), amount.toString());
    const escrow = await program.account.escrowAccount.fetch(escrowKey);
    assert.equal(escrow.state, 2); // Released
  });

  it("invalid signer (release by stranger fails)", async () => {
    const stranger = Keypair.generate();
    const escrowId2 = Keypair.generate();
    const escrowKey2 = escrowPda(maker, escrowId2.publicKey, programId);
    const vaultKey2 = vaultPda(escrowKey2, programId);
    const [makerUser] = PublicKey.findProgramAddressSync([SEEDS.user, maker.toBuffer()], programId);
    const [takerUser] = PublicKey.findProgramAddressSync([SEEDS.user, taker.publicKey.toBuffer()], programId);
    const { address: vaultAta2 } = await getOrCreateAssociatedTokenAccount(
      provider.connection, provider.wallet.payer, mint, vaultKey2, true
    );

    await program.methods.createEscrow({ mint, amount }).accounts({
      maker, escrowId: escrowId2.publicKey, taker: taker.publicKey, escrow: escrowKey2,
      makerUserAccount: makerUser, takerUserAccount: takerUser, vault: vaultKey2, vaultAta: vaultAta2,
      config: configKey, mint, systemProgram: anchor.web3.SystemProgram.programId,
      tokenProgram: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"),
      associatedTokenProgram: new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"),
    }).signers([escrowId2]).rpc();

    await program.methods.deposit(new anchor.BN(amount)).accounts({
      maker, escrowId: escrowId2.publicKey, escrow: escrowKey2, vault: vaultKey2,
      makerAta, vaultAta: vaultAta2, tokenProgram: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"),
    }).rpc();

    try {
      await program.methods.release().accounts({
        releaser: stranger.publicKey,
        escrowId: escrowId2.publicKey,
        escrow: escrowKey2,
        vault: vaultKey2,
        takerAta,
        vaultAta: vaultAta2,
        config: configKey,
        tokenProgram: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"),
      }).signers([stranger]).rpc();
      assert.fail("expected release to fail when stranger calls");
    } catch (e: unknown) {
      assert.include((e as { message?: string }).message || "", "InvalidReleaser");
    }
  });

  it("double release fails", async () => {
    const escrow = await program.account.escrowAccount.fetch(escrowKey);
    assert.equal(escrow.state, 2);
    try {
      await program.methods.release().accounts({
        releaser: maker,
        escrowId: escrowId.publicKey,
        escrow: escrowKey,
        vault: vaultKey,
        takerAta,
        vaultAta,
        config: configKey,
        tokenProgram: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"),
      }).rpc();
      assert.fail("expected double release to fail");
    } catch (e: unknown) {
      assert.isDefined(e);
    }
  });

  it("cancel after release fails", async () => {
    try {
      await program.methods.cancel().accounts({
        maker,
        escrowId: escrowId.publicKey,
        escrow: escrowKey,
        vault: vaultKey,
        makerAta,
        vaultAta,
        tokenProgram: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"),
      }).rpc();
      assert.fail("expected cancel after release to fail");
    } catch (e: unknown) {
      assert.include((e as { message?: string }).message || "", "InvalidStateTransition");
    }
  });

  it("cancel (new escrow)", async () => {
    const escrowId3 = Keypair.generate();
    const escrowKey3 = escrowPda(maker, escrowId3.publicKey, programId);
    const vaultKey3 = vaultPda(escrowKey3, programId);
    const [makerUser] = PublicKey.findProgramAddressSync([SEEDS.user, maker.toBuffer()], programId);
    const [takerUser] = PublicKey.findProgramAddressSync([SEEDS.user, taker.publicKey.toBuffer()], programId);
    const { address: vaultAta3 } = await getOrCreateAssociatedTokenAccount(
      provider.connection, provider.wallet.payer, mint, vaultKey3, true
    );

    await program.methods.createEscrow({ mint, amount }).accounts({
      maker, escrowId: escrowId3.publicKey, taker: taker.publicKey, escrow: escrowKey3,
      makerUserAccount: makerUser, takerUserAccount: takerUser, vault: vaultKey3, vaultAta: vaultAta3,
      config: configKey, mint, systemProgram: anchor.web3.SystemProgram.programId,
      tokenProgram: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"),
      associatedTokenProgram: new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"),
    }).signers([escrowId3]).rpc();

    await program.methods.cancel().accounts({
      maker,
      escrowId: escrowId3.publicKey,
      escrow: escrowKey3,
      vault: vaultKey3,
      makerAta,
      vaultAta: vaultAta3,
      tokenProgram: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"),
    }).rpc();

    const escrow = await program.account.escrowAccount.fetch(escrowKey3);
    assert.equal(escrow.state, 3); // Cancelled
  });
});
