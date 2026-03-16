//! Custom error codes for the escrow engine.

use anchor_lang::prelude::*;

#[error_code]
pub enum EscrowError {
    #[msg("Unauthorized: signer is not the authority")]
    Unauthorized,

    #[msg("Invalid maker: signer does not match escrow maker")]
    InvalidMaker,

    #[msg("Invalid state transition for this instruction")]
    InvalidStateTransition,

    #[msg("Invalid token account: owner or mint mismatch")]
    InvalidTokenAccount,

    #[msg("Mint mismatch between account and escrow")]
    MintMismatch,

    #[msg("Invalid amount: must be greater than zero")]
    InvalidAmount,

    #[msg("Deposit amount does not match escrow amount")]
    DepositAmountMismatch,

    #[msg("Only maker or taker may call release per config")]
    InvalidReleaser,

    #[msg("Taker ATA must be for escrow mint and taker owner")]
    InvalidTakerAta,

    #[msg("Config already initialized")]
    ConfigAlreadyInitialized,

    #[msg("Arithmetic overflow")]
    Overflow,
}
