package authentication

import "github.com/valvosdev/aqua-eq8/api/infrastructure/apperr"

var (
	ErrInvalidCredentials = apperr.New(apperr.Unauthorized, "invalid_credentials", "Email or password is incorrect.")
	ErrUserDisabled       = apperr.New(apperr.Forbidden, "user_disabled", "This user is disabled.")
)
