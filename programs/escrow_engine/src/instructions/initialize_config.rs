use anchor_lang::prelude::*;
use crate::events::ConfigInitialized;

pub fn handler(
    ctx: Context<crate::InitializeConfig>,
    params: crate::InitializeConfigParams,
) -> Result<()> {
    require!(params.release_authority <= 2, crate::EscrowError::InvalidStateTransition);

    let config = &mut ctx.accounts.config;
    config.authority = ctx.accounts.authority.key();
    config.bump = ctx.bumps.config;
    config.release_authority = params.release_authority;

    emit!(ConfigInitialized {
        authority: config.authority,
        release_authority: config.release_authority,
    });

    Ok(())
}
