# Escrow Engine — Account Model

## Account diagram (ASCII)

```
                    ┌─────────────────────────────────────────────────────────────┐
                    │                     ESCROW ENGINE PROGRAM                     │
                    └─────────────────────────────────────────────────────────────┘
                                                      │
         ┌────────────────────────────────────────────┼────────────────────────────────────────────┐
         │                                            │                                            │
         ▼                                            ▼                                            ▼
┌─────────────────┐                      ┌─────────────────────┐                      ┌─────────────────┐
│  ConfigAccount  │                      │   EscrowAccount      │                      │   UserAccount   │
│  (global, 1)    │                      │   (per escrow)       │                      │   (per user)    │
├─────────────────┤                      ├─────────────────────┤                      ├─────────────────┤
│ PDA: ["config"]  │                      │ PDA: ["escrow",     │                      │ PDA: ["user",   │
│ authority       │                      │   maker, escrow_id] │                      │   owner]        │
│ bump            │                      │ maker               │                      │ owner           │
│ release_authority│                     │ taker               │                      │ escrow_count    │
└────────┬────────┘                      │ mint, amount        │                      │ bump            │
         │                               │ nonce, bump, state  │                      └────────┬────────┘
         │                               └──────────┬──────────┘                               │
         │                                          │                                          │
         │                                          │ 1:1                                      │
         │                                          ▼                                          │
         │                               ┌─────────────────────┐                              │
         │                               │   VaultAccount      │                               │
         │                               │   (per escrow)      │                               │
         │                               ├─────────────────────┤                              │
         │                               │ PDA: ["vault",      │                              │
         │                               │   escrow_key]       │                              │
         │                               │ escrow, mint, bump  │                              │
         │                               └──────────┬──────────┘                              │
         │                                          │                                          │
         │                                          │ owns                                      │
         │                                          ▼                                          │
         │                               ┌─────────────────────┐                              │
         │                               │  Vault ATA          │  (SPL Token Account)          │
         │                               │  (holds escrowed    │                              │
         │                               │   tokens)           │                              │
         │                               └─────────────────────┘                              │
         │                                                                                     │
         └─────────────────────────────── used by Release for permission ──────────────────────┘
```

## State machine

```
    ┌─────────┐     deposit      ┌───────────┐    release     ┌──────────┐
    │ Created │ ───────────────►  │ Deposited │ ─────────────► │ Released │
    └────┬────┘                   └───────────┘                └──────────┘
         │                              │
         │ cancel                        │ (no cancel in Deposited)
         ▼                              │
    ┌──────────┐                        │
    │Cancelled │                        │
    └──────────┘                        │
```

## PDA seeds summary

| Account         | Seeds                           | Notes                          |
|----------------|----------------------------------|--------------------------------|
| ConfigAccount  | `["config"]`                     | Single global config           |
| UserAccount    | `["user", owner]`                | One per user, escrow_count     |
| EscrowAccount  | `["escrow", maker, escrow_id]`   | escrow_id = client keypair     |
| VaultAccount   | `["vault", escrow_pubkey]`       | One per escrow                 |

## Devnet explorer (placeholder)

After deploy, replace with real tx links:

- Initialize config: `https://explorer.solana.com/tx/<SIGNATURE>?cluster=devnet`
- Create escrow: `https://explorer.solana.com/tx/<SIGNATURE>?cluster=devnet`
- Deposit: `https://explorer.solana.com/tx/<SIGNATURE>?cluster=devnet`
- Release: `https://explorer.solana.com/tx/<SIGNATURE>?cluster=devnet`
- Cancel: `https://explorer.solana.com/tx/<SIGNATURE>?cluster=devnet`
