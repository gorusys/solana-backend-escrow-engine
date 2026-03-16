//! Account state definitions for the escrow engine.
//!
//! All accounts use PDA seeds for deterministic addressing.

use anchor_lang::prelude::*;

/// Global program configuration. Single canonical account per program.
#[account]
#[derive(Debug)]
pub struct ConfigAccount {
    /// Admin who can update config (e.g. pause, change release policy).
    pub authority: Pubkey,
    /// Bump used for config PDA.
    pub bump: u8,
    /// Who may call release: 0 = maker only, 1 = taker only, 2 = both.
    pub release_authority: u8,
    /// Reserved for future use (e.g. allowed mints, fee).
    pub _reserved: [u8; 64],
}

impl Default for ConfigAccount {
    fn default() -> Self {
        Self {
            authority: Pubkey::default(),
            bump: 0,
            release_authority: 0,
            _reserved: [0u8; 64],
        }
    }
}

impl ConfigAccount {
    pub const SEED_PREFIX: &'static [u8] = b"config";
    pub const INIT_SPACE: usize = 8 + 32 + 1 + 1 + 64;
}

/// Per-user metadata (escrow count, etc.). One per user.
#[account]
#[derive(Default, Debug)]
pub struct UserAccount {
    /// Owner pubkey (redundant with PDA but useful for client).
    pub owner: Pubkey,
    /// Number of escrows created by this user (used as nonce for PDA).
    pub escrow_count: u64,
    pub bump: u8,
    pub _reserved: [u8; 32],
}

impl UserAccount {
    pub const SEED_PREFIX: &'static [u8] = b"user";
    pub const INIT_SPACE: usize = 8 + 32 + 8 + 1 + 32;
}

/// Escrow state machine states.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[repr(u8)]
pub enum EscrowState {
    /// Escrow created, no funds deposited yet.
    Created = 0,
    /// Funds deposited, waiting for release or cancel.
    Deposited = 1,
    /// Funds released to taker. Terminal.
    Released = 2,
    /// Escrow cancelled, funds returned. Terminal.
    Cancelled = 3,
}

impl Default for EscrowState {
    fn default() -> Self {
        EscrowState::Created
    }
}

/// Single escrow instance. PDA per (maker, escrow_id_pubkey).
#[account]
#[derive(Debug)]
pub struct EscrowAccount {
    pub maker: Pubkey,
    pub taker: Pubkey,
    pub mint: Pubkey,
    /// Amount to escrow (must be deposited before release).
    pub amount: u64,
    /// Display nonce (from UserAccount.escrow_count at creation; PDA uses escrow_id key).
    pub nonce: u64,
    pub bump: u8,
    pub state: u8, // EscrowState
    pub _reserved: [u8; 32],
}

impl EscrowAccount {
    pub const SEED_PREFIX: &'static [u8] = b"escrow";
    pub const INIT_SPACE: usize = 8 + 32 + 32 + 32 + 8 + 8 + 1 + 1 + 32;
}

/// Vault holding escrowed tokens. One per escrow. PDA = f(escrow_key).
#[account]
#[derive(Debug)]
pub struct VaultAccount {
    pub escrow: Pubkey,
    pub mint: Pubkey,
    pub bump: u8,
    pub _reserved: [u8; 64],
}

impl VaultAccount {
    pub const SEED_PREFIX: &'static [u8] = b"vault";
    pub const INIT_SPACE: usize = 8 + 32 + 32 + 1 + 64;
}

