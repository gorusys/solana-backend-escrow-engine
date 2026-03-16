use anchor_lang::prelude::*;
use anchor_spl::token::{self, Transfer};
use crate::events::EscrowReleased;
use crate::state::{EscrowState, VaultAccount};

pub fn handler(ctx: Context<crate::Release>) -> Result<()> {
    let config = &ctx.accounts.config;
    let releaser = ctx.accounts.releaser.key();
    let escrow = &ctx.accounts.escrow;

    match config.release_authority {
        0 => require!(releaser == escrow.maker, crate::EscrowError::InvalidReleaser),
        1 => require!(releaser == escrow.taker, crate::EscrowError::InvalidReleaser),
        2 => require!(
            releaser == escrow.maker || releaser == escrow.taker,
            crate::EscrowError::InvalidReleaser
        ),
        _ => return Err(crate::EscrowError::InvalidStateTransition.into()),
    }

    let amount = escrow.amount;
    let escrow_key = ctx.accounts.escrow.key();
    let taker = escrow.taker;
    let bump = ctx.accounts.vault.bump;
    let bump_arr = [bump];
    let vault_seeds: &[&[u8]] = &[
        VaultAccount::SEED_PREFIX,
        escrow_key.as_ref(),
        bump_arr.as_slice(),
    ];
    let signer: &[&[&[u8]]] = &[vault_seeds];

    token::transfer(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.vault_ata.to_account_info(),
                to: ctx.accounts.taker_ata.to_account_info(),
                authority: ctx.accounts.vault.to_account_info(),
            },
            signer,
        ),
        amount,
    )?;

    let escrow = &mut ctx.accounts.escrow;
    escrow.state = EscrowState::Released as u8;

    emit!(EscrowReleased {
        escrow: escrow_key,
        taker,
        amount,
    });

    Ok(())
}
