package authentication

import "github.com/valvosdev/aqua-eq8/api/infrastructure/apperr"

var (
	ErrInvalidCredentials = apperr.New(apperr.Unauthorized, "invalid_credentials", "Email or password is incorrect.")
	ErrAccountLocked      = apperr.New(apperr.Locked, "account_locked", "Too many wrong passwords. Try again later.")
	ErrEmailUnverified    = apperr.New(apperr.Forbidden, "email_unverified", "Confirm your email first.")
	ErrInvalidSession     = apperr.New(apperr.Unauthorized, "invalid_session", "Your session has ended. Sign in again.")
	ErrRefreshConflict    = apperr.New(apperr.Conflict, "refresh_conflict", "This session was refreshed a moment ago. Try again.")
	ErrUserDisabled       = apperr.New(apperr.Forbidden, "user_disabled", "This user is disabled.")

	ErrInvalidName      = apperr.New(apperr.Validation, "invalid_name", "Enter your name, up to 100 characters.")
	ErrInvalidEmail     = apperr.New(apperr.Validation, "invalid_email", "Enter a valid email address.")
	ErrPasswordTooShort = apperr.New(apperr.Validation, "password_too_short", "Use at least 8 characters.")
	ErrPasswordTooLong  = apperr.New(apperr.Validation, "password_too_long", "This password is too long.")
	ErrPasswordIsEmail  = apperr.New(apperr.Validation, "password_is_email", "Choose a password that isn't your email address.")

	ErrEmailTaken               = apperr.New(apperr.Conflict, "email_taken", "This email already has an account.")
	ErrInvalidVerificationToken = apperr.New(apperr.Unauthorized, "invalid_verification_token", "This sign-up is no longer valid. Sign up again.")
	ErrInvalidCode              = apperr.New(apperr.Validation, "invalid_code", "The code is wrong or has expired.")
	ErrCodeAttemptsExceeded     = apperr.New(apperr.Validation, "code_attempts_exceeded", "Too many wrong tries. Ask for a new code.")
	ErrInvalidResetToken        = apperr.New(apperr.Unauthorized, "invalid_reset_token", "This took too long. Ask for a new code.")
	ErrTooManyCodes             = apperr.New(apperr.TooManyRequests, "too_many_codes", "Too many codes sent. Try again later.")
)
