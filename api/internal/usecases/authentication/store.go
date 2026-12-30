package authentication

import (
	"context"
	"time"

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
	UserByID(ctx context.Context, id uuid.UUID) (*user.User, error)
	UserByEmail(ctx context.Context, email string) (*user.User, error)
	// The Lock versions hold the row until the transaction ends, so changes to one user happen one after the other.
	LockUserByEmail(ctx context.Context, email string) (*user.User, error)
	LockUserByID(ctx context.Context, id uuid.UUID) (*user.User, error)

	// CountLoginFailure adds a wrong password in one step, so that parallel guesses all count. The one that reaches max
	// locks the account until lockUntil. A lock that is running isn't extended, and after one the count starts again.
	CountLoginFailure(ctx context.Context, id uuid.UUID, now time.Time, max int, lockUntil time.Time) (lockedUntil *time.Time, err error)

	AddAccount(ctx context.Context, a *account.Account, owner *account.Member) error
	// AccountOf returns the account the user joined first, and the role there.
	AccountOf(ctx context.Context, userID uuid.UUID) (*account.Account, account.Role, error)

	AddRefreshToken(ctx context.Context, t *RefreshToken) error
	LockRefreshToken(ctx context.Context, hash string) (*RefreshToken, error)
	MarkRefreshTokenUsed(ctx context.Context, id uuid.UUID, now time.Time) error
	RevokeFamily(ctx context.Context, familyID uuid.UUID, now time.Time) error
	// RevokeUserSessions ends all sessions of a user.
	RevokeUserSessions(ctx context.Context, userID uuid.UUID, now time.Time) error
	// IsFamilyRevoked is true when any token of the family is revoked: one may have been added while it was being ended.
	IsFamilyRevoked(ctx context.Context, familyID uuid.UUID) (bool, error)
	// DeleteRefreshTokens removes the user's tokens that expired before a moment.
	DeleteRefreshTokens(ctx context.Context, userID uuid.UUID, expiredBefore time.Time) error
}
