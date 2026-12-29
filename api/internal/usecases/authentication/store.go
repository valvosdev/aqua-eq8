package authentication

import (
	"context"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/account"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/user"
)

// Store keeps users, accounts and sessions. Finding nothing is domain.ErrNotFound.
type Store interface {
	// InTx runs fn in one transaction and undoes everything if fn returns an error.
	InTx(ctx context.Context, fn func(Store) error) error

	// AddUser returns false, and changes nothing, when the email is already there.
	AddUser(ctx context.Context, u *user.User) (added bool, err error)
	SaveUser(ctx context.Context, u *user.User) error
	UserByEmail(ctx context.Context, email string) (*user.User, error)
	// The Lock versions hold the row until the transaction ends, so changes to one user happen one after the other.
	LockUserByEmail(ctx context.Context, email string) (*user.User, error)
	LockUserByID(ctx context.Context, id uuid.UUID) (*user.User, error)

	AddAccount(ctx context.Context, a *account.Account, owner *account.Member) error
	// AccountOf returns the account the user joined first, and the role there.
	AccountOf(ctx context.Context, userID uuid.UUID) (*account.Account, account.Role, error)

	AddRefreshToken(ctx context.Context, t *RefreshToken) error
}
