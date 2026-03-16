# Solana Backend Escrow Engine

Production-grade **Escrow** backend implemented as an on-chain Solana program using **Anchor** and **Rust**. The design is modular so the same patterns can support other backend systems (RBAC, auction, job queue, etc.).

---

## 1. What this backend does in Web2

In a traditional backend, an **escrow service** would:

- Let a **maker** create an escrow (counterparty + amount + asset).
- Lock funds in a **vault** when the maker deposits.
- **Release** funds to the **taker** when conditions are met (or per policy).
- **Cancel** and return funds to the maker before release.

All state (escrows, vaults, config) would live in a central DB; a single service would enforce permissions and state transitions.

---

## 2. How it works on Solana

The same logic runs **on-chain** as a Solana program:

- **State** is stored in PDAs (Program Derived Addresses): `ConfigAccount`, `EscrowAccount`, `UserAccount`, `VaultAccount`.
- **Instructions** are: `initialize_config`, `create_escrow`, `deposit`, `release`, `cancel`.
- **Permissions** are enforced in the program (e.g. only maker or taker can release, depending on config).
- **Deterministic addresses**: escrow PDA = `f(program_id, "escrow", maker, escrow_id)`; vault PDA = `f(program_id, "vault", escrow_pubkey)`.
- **Events** are emitted for indexers (e.g. `EscrowCreated`, `EscrowDeposited`, `EscrowReleased`, `EscrowCancelled`).

No central server holds custody; the program and SPL Token accounts do.

---

## 3. Account model

| Account          | Purpose                         | PDA seeds                    |
|------------------|----------------------------------|------------------------------|
| **ConfigAccount**| Global config (release policy)   | `["config"]`                 |
| **UserAccount**  | Per-user metadata (escrow count)| `["user", owner]`            |
| **EscrowAccount**| One per escrow                  | `["escrow", maker, escrow_id]` |
| **VaultAccount** | Links escrow → vault            | `["vault", escrow_pubkey]`   |

The **vault** holds tokens in an **Associated Token Account** (ATA) owned by the vault PDA. Only the program can move those tokens (via CPI with PDA signer).

See [docs/account-model.md](docs/account-model.md) for an ASCII diagram and state machine.

---

## 4. Tradeoffs vs Web2

| Aspect           | Web2 escrow service        | This on-chain escrow              |
|-----------------|----------------------------|-----------------------------------|
| Custody         | Central DB + service      | Program + PDAs + SPL Token        |
| Availability    | Depends on one backend    | Depends on Solana validators      |
| Permissions     | In application code       | In program (releaser, state)      |
| Scaling         | Scale the service/DB       | Fixed program; scale by txs      |
| Censorship      | Service can block         | Permissionless once deployed      |
| Cost            | Infra + ops                | Rent + tx fees                   |

---

## 5. Security considerations

- **PDA seeds**: Escrow and vault PDAs use fixed seeds + `maker`/`escrow_id`/`escrow_pubkey` so only the program can derive and use them.
- **State machine**: Only valid transitions (e.g. Created → Deposited → Released, or Created → Cancelled) are allowed; invalid transitions return custom errors.
- **Releaser**: Config defines who may call `release` (maker only / taker only / both); others get `InvalidReleaser`.
- **Token flows**: Deposit = maker → vault ATA; Release = vault ATA → taker ATA; Cancel = vault ATA → maker ATA. All via CPI with vault PDA as signer where needed.
- **No overflow**: Escrow count and amounts use checked arithmetic where relevant.

---

## 6. Devnet deploy steps

1. **Prereqs**: Rust, Solana CLI, Anchor CLI, Node 18+.

2. **Build**:
   ```bash
   anchor build
   ```

3. **Configure** (optional): Set `provider.cluster` and `provider.wallet` in `Anchor.toml` (default: devnet, `~/.config/solana/id.json`).

4. **Deploy**:
   ```bash
   anchor deploy --provider.cluster devnet
   ```
   Note the program ID from the output. If you use a new keypair, update `declare_id!` in `programs/escrow_engine/src/lib.rs` and in `Anchor.toml`, then rebuild and redeploy.

5. **Initialize config** (once per deployment):
   - Use the CLI or a script to call `initialize_config` with the desired `release_authority` (0 = maker only, 1 = taker only, 2 = both).

6. **Devnet tx links**: After running real txs, add them to the repo (e.g. in `docs/account-model.md` or README). Example placeholder:
   - `https://explorer.solana.com/tx/<SIGNATURE>?cluster=devnet`

---

## 7. Example CLI usage

CLI lives under `app/cli`. Build first so the IDL exists: `anchor build`.

```bash
# Ensure RPC and wallet (default: devnet, ~/.config/solana/id.json)
export RPC_URL=https://api.devnet.solana.com  # optional

# 0) Initialize config once after deploy (release_authority: 0=maker, 1=taker, 2=both)
npx ts-node app/cli/index.ts initialize-config 2

# 1) Create escrow (maker = current wallet, taker/mint/amount as args)
#    Save the printed escrow_id for later.
npx ts-node app/cli/index.ts create-escrow <TAKER_PUBKEY> <MINT_PUBKEY> <AMOUNT>

# 2) Deposit (full amount in one shot)
npx ts-node app/cli/index.ts deposit <ESCROW_ID_PUBKEY> <AMOUNT>

# 3) Release (releaser = current wallet; must be maker or taker per config)
npx ts-node app/cli/index.ts release <ESCROW_ID_PUBKEY> <MAKER_PUBKEY>

# 4) Cancel (only in Created state; maker only)
npx ts-node app/cli/index.ts cancel <ESCROW_ID_PUBKEY>

# 5) Get escrow state
npx ts-node app/cli/index.ts get-escrow <MAKER_PUBKEY> <ESCROW_ID_PUBKEY>
```

`ESCROW_ID` is the pubkey of the keypair used as `escrow_id` in `create-escrow`; the client must pass the same `escrow_id` (and maker) for deposit, release, and cancel.

---

## 8. Architecture diagram (ASCII)

```
┌──────────────────────────────────────────────────────────────────────────┐
│                         ESCROW ENGINE (Solana Program)                     │
├──────────────────────────────────────────────────────────────────────────┤
│  Instructions:                                                            │
│    initialize_config  create_escrow  deposit  release  cancel             │
│         │                   │           │        │        │               │
│         ▼                   ▼           ▼        ▼        ▼               │
│  ┌────────────┐  ┌──────────────┐  ┌─────────────────────────────────┐  │
│  │ Config     │  │ Escrow       │  │ State checks & token CPIs        │  │
│  │ (1 global) │  │ (PDA per     │  │ - Deposit: maker_ata → vault_ata │  │
│  │            │  │  maker+id)  │  │ - Release: vault_ata → taker_ata │  │
│  └────────────┘  └──────┬───────┘  │ - Cancel:  vault_ata → maker_ata  │  │
│                        │          └─────────────────────────────────┘  │
│                        │ 1:1                                           │
│                        ▼                                                │
│  ┌────────────┐  ┌──────────────┐  ┌─────────────────────────────────┐  │
│  │ User       │  │ Vault        │  │ Events: ConfigInitialized,       │  │
│  │ (per user) │  │ (PDA per     │  │ EscrowCreated, EscrowDeposited,  │  │
│  │            │  │  escrow)    │  │ EscrowReleased, EscrowCancelled  │  │
│  └────────────┘  └──────────────┘  └─────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────────┘
```

---

## Project structure

```
├── Anchor.toml
├── Cargo.toml
├── package.json
├── tsconfig.json
├── README.md
├── programs/
│   └── escrow_engine/
│       ├── Cargo.toml
│       └── src/
│           ├── lib.rs           # Program entry, accounts, params
│           ├── state/           # ConfigAccount, UserAccount, EscrowAccount, VaultAccount
│           ├── errors.rs
│           ├── events.rs
│           └── instructions/   # initialize_config, create_escrow, deposit, release, cancel
├── app/
│   └── cli/
│       └── index.ts             # Minimal CLI (create-escrow, deposit, release, cancel, get-escrow)
├── tests/
│   └── escrow_engine.ts         # Anchor integration tests
├── migrations/
│   └── deploy.ts
└── docs/
    └── account-model.md        # Account diagram + state machine
```

---

## Tests

```bash
anchor test
```

Runs the full flow: initialize config, create escrow, deposit, release, invalid signer, double release, cancel after release, and cancel new escrow.

---

## License

MIT (or your choice).
