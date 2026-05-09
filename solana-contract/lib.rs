use anchor_lang::prelude::*;

declare_id!("ZLBr1111111111111111111111111111111111111111");

// PDA seeds
pub const SEED_VERIFIED_SEAL: &[u8] = b"verified-seal";
pub const SEED_PROGRAM_CONFIG: &[u8] = b"config";

// Seal state constants
pub const STATUS_PENDING: u8 = 0;
pub const STATUS_VERIFIED: u8 = 1;
pub const STATUS_REVOKED: u8 = 2;

pub const SCHEMA_VERSION: u8 = 1;

#[program]
pub mod zero_leak {
    use super::*;

    /// Initializes the singleton program configuration.
    /// Sets the deployer as the initial authority.
    pub fn initialize_program(ctx: Context<InitializeProgram>) -> Result<()> {
        let config = &mut ctx.accounts.program_config;
        config.authority = ctx.accounts.deployer.key();
        config.paused = false;
        config.bump = ctx.bumps.program_config;
        config.version = SCHEMA_VERSION;

        emit!(ProgramInitialized {
            authority: config.authority,
            version: config.version,
        });

        Ok(())
    }

    /// Transfers administrative authority to a new pubkey.
    pub fn update_authority(ctx: Context<UpdateAuthority>, new_authority: Pubkey) -> Result<()> {
        require!(new_authority != Pubkey::default(), ZeroLeakError::InvalidAuthority);

        let config = &mut ctx.accounts.program_config;
        let old_authority = config.authority;
        config.authority = new_authority;

        emit!(AuthorityUpdated {
            old_authority,
            new_authority,
        });

        Ok(())
    }

    /// Toggles the global pause state (kill-switch).
    pub fn set_paused(ctx: Context<SetPaused>, paused: bool) -> Result<()> {
        let config = &mut ctx.accounts.program_config;
        config.paused = paused;

        emit!(ProgramPausedChanged {
            authority: ctx.accounts.authority.key(),
            paused,
        });

        Ok(())
    }

    /// Allocates the PDA for a user's verified seal.
    /// Derives the address using the SHA-256 hash of their passkey ID.
    pub fn initialize_seal(
        ctx: Context<InitializeSeal>,
        passkey_id_hash: [u8; 32],
    ) -> Result<()> {
        require_nonzero_hash(passkey_id_hash, ZeroLeakError::InvalidCredentialHash)?;
        require!(!ctx.accounts.program_config.paused, ZeroLeakError::ProgramPaused);

        let seal = &mut ctx.accounts.verified_seal;
        let now = Clock::get()?.unix_timestamp;

        seal.passkey_id_hash = passkey_id_hash;
        seal.vc_hash = [0u8; 32];
        seal.status = STATUS_PENDING;
        seal.bump = ctx.bumps.verified_seal;
        seal.initialized_at = now;
        seal.verified_at = 0;
        seal.revoked_at = 0;
        seal.verification_counter = 0;
        seal.version = SCHEMA_VERSION;

        emit!(SealInitialized {
            pda: seal.key(),
            passkey_id_hash,
            initialized_at: now,
            version: seal.version,
        });

        Ok(())
    }

    /// Anchors the SHA-256 hash of the off-chain Verifiable Credential (VC).
    /// Maintains absolute data minimization: no PII is stored on-chain.
    pub fn set_verified_seal(
        ctx: Context<SetVerifiedSeal>,
        vc_hash: [u8; 32],
    ) -> Result<()> {
        require_nonzero_hash(vc_hash, ZeroLeakError::InvalidVcHash)?;
        require!(!ctx.accounts.program_config.paused, ZeroLeakError::ProgramPaused);

        let seal = &mut ctx.accounts.verified_seal;
        let now = Clock::get()?.unix_timestamp;

        match seal.status {
            STATUS_PENDING | STATUS_REVOKED => {
                seal.vc_hash = vc_hash;
                seal.status = STATUS_VERIFIED;
                seal.verified_at = now;
                seal.revoked_at = 0;
                
                // Track lifecycle events to prevent silent overwrites and provide auditability
                seal.verification_counter = seal
                    .verification_counter
                    .checked_add(1)
                    .ok_or(ZeroLeakError::CounterOverflow)?;

                emit!(SealVerified {
                    pda: seal.key(),
                    vc_hash,
                    verified_at: now,
                    verification_counter: seal.verification_counter,
                });
            }
            STATUS_VERIFIED => {
                // Idempotency check: ensure we aren't overwriting an active seal with a new VC blindly.
                require!(seal.vc_hash == vc_hash, ZeroLeakError::SealAlreadyVerified);
                emit!(SealVerificationIdempotent {
                    pda: seal.key(),
                    vc_hash,
                    verified_at: seal.verified_at,
                });
            }
            _ => return err!(ZeroLeakError::InvalidSealState),
        }

        Ok(())
    }

    /// Invalidates the seal and wipes the VC hash reference.
    pub fn revoke_seal(ctx: Context<RevokeSeal>) -> Result<()> {
        require!(!ctx.accounts.program_config.paused, ZeroLeakError::ProgramPaused);

        let seal = &mut ctx.accounts.verified_seal;
        let now = Clock::get()?.unix_timestamp;

        seal.status = STATUS_REVOKED;
        seal.vc_hash = [0u8; 32];
        seal.revoked_at = now;

        emit!(SealRevoked {
            pda: seal.key(),
            revoked_at: now,
        });

        Ok(())
    }

    /// Deallocates the seal PDA and reclaims rent.
    /// Intended for cleanup after revocation or user offboarding.
    pub fn close_seal(_ctx: Context<CloseSeal>) -> Result<()> {
        emit!(SealClosed {
            pda: _ctx.accounts.verified_seal.key(),
            receiver: _ctx.accounts.receiver.key(),
        });
        Ok(())
    }

    /// Lightweight, zero-mutation instruction for CPI integrations.
    /// Standard clients should query RPC directly to avoid execution overhead.
    pub fn verify_status(_ctx: Context<VerifyStatus>) -> Result<()> {
        Ok(())
    }
}

// --- Accounts ---

#[account]
#[derive(InitSpace)]
pub struct VerifiedSeal {
    pub passkey_id_hash: [u8; 32], // Derivation seed
    pub vc_hash: [u8; 32],         // SHA-256 of the canonical JCS VC
    pub status: u8,
    pub bump: u8,
    pub initialized_at: i64,
    pub verified_at: i64,
    pub revoked_at: i64,
    pub verification_counter: u64,
    pub version: u8,
}

#[account]
#[derive(InitSpace)]
pub struct ProgramConfig {
    pub authority: Pubkey, // Exclusive signer for state mutations
    pub paused: bool,
    pub bump: u8,
    pub version: u8,
}

// Contexts

#[derive(Accounts)]
pub struct InitializeProgram<'info> {
    #[account(
        init,
        payer = deployer,
        space = 8 + ProgramConfig::INIT_SPACE,
        seeds = [SEED_PROGRAM_CONFIG],
        bump
    )]
    pub program_config: Account<'info, ProgramConfig>,

    #[account(mut)]
    pub deployer: Signer<'info>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(passkey_id_hash: [u8; 32])]
pub struct InitializeSeal<'info> {
    #[account(
        init,
        payer = payer,
        space = 8 + VerifiedSeal::INIT_SPACE,
        seeds = [SEED_VERIFIED_SEAL, &passkey_id_hash],
        bump
    )]
    pub verified_seal: Account<'info, VerifiedSeal>,

    #[account(
        seeds = [SEED_PROGRAM_CONFIG],
        bump = program_config.bump
    )]
    pub program_config: Account<'info, ProgramConfig>,

    #[account(mut)]
    pub payer: Signer<'info>, // Can be funded by the relayer

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(vc_hash: [u8; 32])]
pub struct SetVerifiedSeal<'info> {
    #[account(
        mut,
        seeds = [SEED_VERIFIED_SEAL, &verified_seal.passkey_id_hash],
        bump = verified_seal.bump
    )]
    pub verified_seal: Account<'info, VerifiedSeal>,

    #[account(
        seeds = [SEED_PROGRAM_CONFIG],
        bump = program_config.bump,
        has_one = authority @ ZeroLeakError::UnauthorizedAuthority // Restrict execution to the KYC operator
    )]
    pub program_config: Account<'info, ProgramConfig>,

    pub authority: Signer<'info>,
}

#[derive(Accounts)]
pub struct RevokeSeal<'info> {
    #[account(
        mut,
        seeds = [SEED_VERIFIED_SEAL, &verified_seal.passkey_id_hash],
        bump = verified_seal.bump
    )]
    pub verified_seal: Account<'info, VerifiedSeal>,

    #[account(
        seeds = [SEED_PROGRAM_CONFIG],
        bump = program_config.bump,
        has_one = authority @ ZeroLeakError::UnauthorizedAuthority
    )]
    pub program_config: Account<'info, ProgramConfig>,

    pub authority: Signer<'info>,
}

#[derive(Accounts)]
pub struct CloseSeal<'info> {
    #[account(
        mut,
        close = receiver,
        seeds = [SEED_VERIFIED_SEAL, &verified_seal.passkey_id_hash],
        bump = verified_seal.bump
    )]
    pub verified_seal: Account<'info, VerifiedSeal>,

    #[account(
        seeds = [SEED_PROGRAM_CONFIG],
        bump = program_config.bump,
        has_one = authority @ ZeroLeakError::UnauthorizedAuthority
    )]
    pub program_config: Account<'info, ProgramConfig>,

    pub authority: Signer<'info>,

    #[account(mut)]
    pub receiver: SystemAccount<'info>,
}

#[derive(Accounts)]
pub struct UpdateAuthority<'info> {
    #[account(
        mut,
        seeds = [SEED_PROGRAM_CONFIG],
        bump = program_config.bump,
        has_one = authority @ ZeroLeakError::UnauthorizedAuthority
    )]
    pub program_config: Account<'info, ProgramConfig>,

    pub authority: Signer<'info>,
}

#[derive(Accounts)]
pub struct SetPaused<'info> {
    #[account(
        mut,
        seeds = [SEED_PROGRAM_CONFIG],
        bump = program_config.bump,
        has_one = authority @ ZeroLeakError::UnauthorizedAuthority
    )]
    pub program_config: Account<'info, ProgramConfig>,

    pub authority: Signer<'info>,
}

#[derive(Accounts)]
pub struct VerifyStatus<'info> {
    #[account(
        seeds = [SEED_VERIFIED_SEAL, &verified_seal.passkey_id_hash],
        bump = verified_seal.bump
    )]
    pub verified_seal: Account<'info, VerifiedSeal>,
}

// Events

#[event]
pub struct ProgramInitialized {
    pub authority: Pubkey,
    pub version: u8,
}

#[event]
pub struct ProgramPausedChanged {
    pub authority: Pubkey,
    pub paused: bool,
}

#[event]
pub struct AuthorityUpdated {
    pub old_authority: Pubkey,
    pub new_authority: Pubkey,
}

#[event]
pub struct SealInitialized {
    pub pda: Pubkey,
    pub passkey_id_hash: [u8; 32],
    pub initialized_at: i64,
    pub version: u8,
}

#[event]
pub struct SealVerified {
    pub pda: Pubkey,
    pub vc_hash: [u8; 32],
    pub verified_at: i64,
    pub verification_counter: u64,
}

#[event]
pub struct SealVerificationIdempotent {
    pub pda: Pubkey,
    pub vc_hash: [u8; 32],
    pub verified_at: i64,
}

#[event]
pub struct SealRevoked {
    pub pda: Pubkey,
    pub revoked_at: i64,
}

#[event]
pub struct SealClosed {
    pub pda: Pubkey,
    pub receiver: Pubkey,
}

// Errors

#[error_code]
pub enum ZeroLeakError {
    #[msg("Access denied: only the registered authority can perform this action.")]
    UnauthorizedAuthority,

    #[msg("Invalid credential hash: passkey hash cannot be zero.")]
    InvalidCredentialHash,

    #[msg("Invalid VC hash: SHA-256 of the Verifiable Credential cannot be zero.")]
    InvalidVcHash,

    #[msg("Invalid authority: cannot set the default/zero authority.")]
    InvalidAuthority,

    #[msg("The program is paused.")]
    ProgramPaused,

    #[msg("Seal already verified with a different VC hash. Revoke first, then anchor a new VC.")]
    SealAlreadyVerified,

    #[msg("Invalid seal state for this operation.")]
    InvalidSealState,

    #[msg("Counter overflow.")]
    CounterOverflow,
}

// Utils

/// Fails if the provided hash is a zero-array.
fn require_nonzero_hash(hash: [u8; 32], error: ZeroLeakError) -> Result<()> {
    if hash == [0u8; 32] {
        return Err(error.into());
    }
    Ok(())
}
