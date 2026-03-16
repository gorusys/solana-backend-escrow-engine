use anchor_lang::prelude::*;
use anchor_spl::token::{self, Transfer};
use crate::events::EscrowDeposited;
use crate::state::EscrowState;

pub fn handler(ctx: Context<crate::Deposit>, amount: u64) -> Result<()> {
    require!(amount > 0, crate::EscrowError::InvalidAmount);

    let escrow = &mut ctx.accounts.escrow;
    require!(
        amount == escrow.amount,
        crate::EscrowError::DepositAmountMismatch
    );

    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            Transfer {
                from: ctx.accounts.maker_ata.to_account_info(),
                to: ctx.accounts.vault_ata.to_account_info(),
                authority: ctx.accounts.maker.to_account_info(),
            },
        ),
        amount,
    )?;

    escrow.state = EscrowState::Deposited as u8;

    emit!(EscrowDeposited {
        escrow: ctx.accounts.escrow.key(),
        amount,
    });

    Ok(())
}
