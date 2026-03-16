use anchor_lang::prelude::*;
use anchor_spl::token::{self, Transfer};
use crate::events::EscrowCancelled;
use crate::state::{EscrowState, VaultAccount};

pub fn handler(ctx: Context<crate::Cancel>) -> Result<()> {
    let escrow_key = ctx.accounts.escrow.key();
    let maker = ctx.accounts.escrow.maker;
    let vault = &ctx.accounts.vault;

    let vault_balance = ctx.accounts.vault_ata.amount;
    if vault_balance > 0 {
        let bump = vault.bump;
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
                    to: ctx.accounts.maker_ata.to_account_info(),
                    authority: ctx.accounts.vault.to_account_info(),
                },
                signer,
            ),
            vault_balance,
        )?;
    }

    let escrow = &mut ctx.accounts.escrow;
    escrow.state = EscrowState::Cancelled as u8;

    emit!(EscrowCancelled {
        escrow: escrow_key,
        maker,
    });

    Ok(())
}
