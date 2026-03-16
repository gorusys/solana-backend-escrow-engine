//! # Escrow Engine
//!
//! Production-grade escrow state machine on Solana.
//! Modular design to support extension (RBAC, auction, job queue, etc.).

pub mod errors;
pub mod events;
pub mod instructions;
pub mod state;

use anchor_lang::prelude::*;

pub use errors::*;
pub use events::*;
pub use state::*;

declare_id!("Escro11111111111111111111111111111111111111");

#[program]
pub mod escrow_engine {
    use super::*;

    /// Initialize global config (admin only). Run once per deployment.
    pub fn initialize_config(
        ctx: Context<InitializeConfig>,
        params: InitializeConfigParams,
    ) -> Result<()> {
        instructions::initialize_config::handler(ctx, params)
    }

    /// Create a new escrow. Maker specifies taker, mint, and amount.
    pub fn create_escrow(
        ctx: Context<CreateEscrow>,
        params: CreateEscrowParams,
    ) -> Result<()> {
        instructions::create_escrow::handler(ctx, params)
    }

    /// Maker deposits funds into the escrow vault.
    pub fn deposit(ctx: Context<Deposit>, amount: u64) -> Result<()> {
        instructions::deposit::handler(ctx, amount)
    }

    /// Release funds to taker. Callable by maker or taker per config.
    pub fn release(ctx: Context<Release>) -> Result<()> {
        instructions::release::handler(ctx)
    }

    /// Cancel escrow and return funds to maker. Only before release.
    pub fn cancel(ctx: Context<Cancel>) -> Result<()> {
        instructions::cancel::handler(ctx)
    }
}

// ---------- Params (IDL + handlers) ----------

#[derive(AnchorSerialize, AnchorDeserialize)]
pub struct InitializeConfigParams {
    /// 0 = maker only, 1 = taker only, 2 = both
    pub release_authority: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize)]
pub struct CreateEscrowParams {
    pub mint: Pubkey,
    pub amount: u64,
}

// ---------- Context structs (re-export for IDL; handlers use their own) ----------

#[derive(Accounts)]
pub struct InitializeConfig<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,

    #[account(
        init,
        payer = authority,
        space = ConfigAccount::INIT_SPACE,
        seeds = [ConfigAccount::SEED_PREFIX],
        bump
    )]
    pub config: Account<'info, ConfigAccount>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct CreateEscrow<'info> {
    #[account(mut)]
    pub maker: Signer<'info>,

    /// Unique signer per escrow (client-generated keypair). Seeds the escrow PDA.
    pub escrow_id: Signer<'info>,

    /// CHECK: Taker pubkey; validated in handler (must not be default).
    pub taker: UncheckedAccount<'info>,

    #[account(
        init,
        payer = maker,
        space = EscrowAccount::INIT_SPACE,
        seeds = [
            EscrowAccount::SEED_PREFIX,
            maker.key().as_ref(),
            escrow_id.key().as_ref()
        ],
        bump
    )]
    pub escrow: Account<'info, EscrowAccount>,

    #[account(
        init_if_needed,
        payer = maker,
        space = UserAccount::INIT_SPACE,
        seeds = [UserAccount::SEED_PREFIX, maker.key().as_ref()],
        bump
    )]
    pub maker_user_account: Account<'info, UserAccount>,

    #[account(
        init_if_needed,
        payer = maker,
        space = UserAccount::INIT_SPACE,
        seeds = [UserAccount::SEED_PREFIX, taker.key().as_ref()],
        bump
    )]
    pub taker_user_account: Account<'info, UserAccount>,

    #[account(
        init,
        payer = maker,
        space = VaultAccount::INIT_SPACE,
        seeds = [VaultAccount::SEED_PREFIX, escrow.key().as_ref()],
        bump
    )]
    pub vault: Account<'info, VaultAccount>,

    #[account(
        init,
        payer = maker,
        associated_token::mint = mint,
        associated_token::authority = vault
    )]
    pub vault_ata: Account<'info, anchor_spl::token::TokenAccount>,

    #[account(
        seeds = [ConfigAccount::SEED_PREFIX],
        bump = config.bump
    )]
    pub config: Account<'info, ConfigAccount>,

    pub mint: Account<'info, anchor_spl::token::Mint>,

    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, anchor_spl::token::Token>,
    pub associated_token_program: Program<'info, anchor_spl::associated_token::AssociatedToken>,
}

#[derive(Accounts)]
pub struct Deposit<'info> {
    #[account(mut)]
    pub maker: Signer<'info>,

    /// Same escrow_id pubkey used in create_escrow (for PDA validation).
    /// CHECK: Used only for PDA seeds.
    pub escrow_id: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [
            EscrowAccount::SEED_PREFIX,
            maker.key().as_ref(),
            escrow_id.key().as_ref()
        ],
        bump = escrow.bump,
        constraint = escrow.maker == maker.key() @ EscrowError::InvalidMaker,
        constraint = escrow.state == EscrowState::Created as u8 @ EscrowError::InvalidStateTransition
    )]
    pub escrow: Account<'info, EscrowAccount>,

    #[account(
        mut,
        seeds = [VaultAccount::SEED_PREFIX, escrow.key().as_ref()],
        bump = vault.bump
    )]
    pub vault: Account<'info, VaultAccount>,

    #[account(
        mut,
        constraint = maker_ata.owner == maker.key() @ EscrowError::InvalidTokenAccount,
        constraint = maker_ata.mint == vault.mint @ EscrowError::MintMismatch
    )]
    pub maker_ata: Account<'info, anchor_spl::token::TokenAccount>,

    #[account(
        mut,
        seeds = [VaultAccount::SEED_PREFIX, escrow.key().as_ref()],
        bump = vault.bump
    )]
    pub vault_ata: Account<'info, anchor_spl::token::TokenAccount>,

    pub token_program: Program<'info, anchor_spl::token::Token>,
}

#[derive(Accounts)]
pub struct Release<'info> {
    /// Either maker or taker depending on config.release_authority
    pub releaser: Signer<'info>,

    /// Same escrow_id pubkey used in create_escrow (for PDA validation).
    /// CHECK: Used only for PDA seeds.
    pub escrow_id: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [
            EscrowAccount::SEED_PREFIX,
            escrow.maker.as_ref(),
            escrow_id.key().as_ref()
        ],
        bump = escrow.bump,
        constraint = escrow.state == EscrowState::Deposited as u8 @ EscrowError::InvalidStateTransition
    )]
    pub escrow: Account<'info, EscrowAccount>,

    #[account(
        mut,
        seeds = [VaultAccount::SEED_PREFIX, escrow.key().as_ref()],
        bump = vault.bump
    )]
    pub vault: Account<'info, VaultAccount>,

    /// CHECK: Validated in handler
    #[account(mut)]
    pub taker_ata: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [VaultAccount::SEED_PREFIX, escrow.key().as_ref()],
        bump = vault.bump
    )]
    pub vault_ata: Account<'info, anchor_spl::token::TokenAccount>,

    #[account(
        seeds = [ConfigAccount::SEED_PREFIX],
        bump = config.bump
    )]
    pub config: Account<'info, ConfigAccount>,

    pub token_program: Program<'info, anchor_spl::token::Token>,
}

#[derive(Accounts)]
pub struct Cancel<'info> {
    #[account(mut)]
    pub maker: Signer<'info>,

    /// Same escrow_id pubkey used in create_escrow (for PDA validation).
    /// CHECK: Used only for PDA seeds.
    pub escrow_id: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [
            EscrowAccount::SEED_PREFIX,
            maker.key().as_ref(),
            escrow_id.key().as_ref()
        ],
        bump = escrow.bump,
        constraint = escrow.maker == maker.key() @ EscrowError::InvalidMaker,
        constraint = escrow.state == EscrowState::Created as u8 @ EscrowError::InvalidStateTransition
    )]
    pub escrow: Account<'info, EscrowAccount>,

    #[account(
        mut,
        seeds = [VaultAccount::SEED_PREFIX, escrow.key().as_ref()],
        bump = vault.bump
    )]
    pub vault: Account<'info, VaultAccount>,

    #[account(
        mut,
        constraint = maker_ata.owner == maker.key() @ EscrowError::InvalidTokenAccount,
        constraint = maker_ata.mint == vault.mint @ EscrowError::MintMismatch
    )]
    pub maker_ata: Account<'info, anchor_spl::token::TokenAccount>,

    #[account(
        mut,
        seeds = [VaultAccount::SEED_PREFIX, escrow.key().as_ref()],
        bump = vault.bump
    )]
    pub vault_ata: Account<'info, anchor_spl::token::TokenAccount>,

    pub token_program: Program<'info, anchor_spl::token::Token>,
}
