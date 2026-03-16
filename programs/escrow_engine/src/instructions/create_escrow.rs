use anchor_lang::prelude::*;
use crate::events::EscrowCreated;
use crate::state::EscrowState;

pub fn handler(
    ctx: Context<crate::CreateEscrow>,
    params: crate::CreateEscrowParams,
) -> Result<()> {
    require!(params.amount > 0, crate::EscrowError::InvalidAmount);
    require!(
        ctx.accounts.taker.key() != Pubkey::default(),
        crate::EscrowError::InvalidMaker
    );

    let escrow_key = ctx.accounts.escrow.key();

    let escrow = &mut ctx.accounts.escrow;
    escrow.maker = ctx.accounts.maker.key();
    escrow.taker = ctx.accounts.taker.key();
    escrow.mint = params.mint;
    escrow.amount = params.amount;
    escrow.nonce = ctx.accounts.maker_user_account.escrow_count; // for client display/indexing
    escrow.bump = ctx.bumps.escrow;
    escrow.state = EscrowState::Created as u8;

    let maker_user = &mut ctx.accounts.maker_user_account;
    maker_user.escrow_count = maker_user
        .escrow_count
        .checked_add(1)
        .ok_or(crate::EscrowError::Overflow)?;
    if maker_user.owner == Pubkey::default() {
        maker_user.owner = ctx.accounts.maker.key();
        maker_user.bump = ctx.bumps.maker_user_account;
    }
    let taker_user = &mut ctx.accounts.taker_user_account;
    if taker_user.owner == Pubkey::default() {
        taker_user.owner = ctx.accounts.taker.key();
        taker_user.bump = ctx.bumps.taker_user_account;
    }

    let vault = &mut ctx.accounts.vault;
    vault.escrow = escrow_key;
    vault.mint = params.mint;
    vault.bump = ctx.bumps.vault;

    emit!(EscrowCreated {
        escrow: escrow_key,
        maker: escrow.maker,
        taker: escrow.taker,
        mint: escrow.mint,
        amount: escrow.amount,
        nonce: escrow.nonce,
    });

    Ok(())
}
