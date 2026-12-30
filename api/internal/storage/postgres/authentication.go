package postgres

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/internal/domain"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/account"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/user"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/authentication"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// AuthenticationStore keeps users, accounts and sessions in PostgreSQL.
type AuthenticationStore struct{ db *gorm.DB }

var _ authentication.Store = (*AuthenticationStore)(nil)

func NewAuthenticationStore(db *gorm.DB) *AuthenticationStore { return &AuthenticationStore{db} }

func (s *AuthenticationStore) InTx(ctx context.Context, fn func(authentication.Store) error) error {
	return s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error { return fn(&AuthenticationStore{tx}) })
}

func (s *AuthenticationStore) AddUser(ctx context.Context, u *user.User) (bool, error) {
	res := s.db.WithContext(ctx).Clauses(clause.OnConflict{DoNothing: true}).Create(u)
	return res.RowsAffected == 1, wrap("add user", res.Error)
}

func (s *AuthenticationStore) SaveUser(ctx context.Context, u *user.User) error {
	return wrap("save user", s.db.WithContext(ctx).Save(u).Error)
}

func (s *AuthenticationStore) UserByID(ctx context.Context, id uuid.UUID) (*user.User, error) {
	return s.findUser(s.db.WithContext(ctx), "id = ?", id)
}

func (s *AuthenticationStore) UserByEmail(ctx context.Context, email string) (*user.User, error) {
	return s.findUser(s.db.WithContext(ctx), "lower(email) = ?", email)
}

func (s *AuthenticationStore) LockUserByEmail(ctx context.Context, email string) (*user.User, error) {
	return s.findUser(s.locking(ctx), "lower(email) = ?", email)
}

func (s *AuthenticationStore) LockUserByID(ctx context.Context, id uuid.UUID) (*user.User, error) {
	return s.findUser(s.locking(ctx), "id = ?", id)
}

// locking holds rows until the transaction ends. NO KEY UPDATE, because a plain UPDATE lock on a user also stops others
// from adding rows that refer to it: a refresh and a password reset at the same moment would then wait for each other.
func (s *AuthenticationStore) locking(ctx context.Context) *gorm.DB {
	return s.db.WithContext(ctx).Clauses(clause.Locking{Strength: "NO KEY UPDATE"})
}

func (s *AuthenticationStore) findUser(db *gorm.DB, where string, arg any) (*user.User, error) {
	var u user.User
	if err := db.Where(where, arg).Take(&u).Error; err != nil {
		return nil, wrap("find user", err)
	}
	return &u, nil
}

func (s *AuthenticationStore) AddAccount(ctx context.Context, a *account.Account, owner *account.Member) error {
	if err := s.db.WithContext(ctx).Create(a).Error; err != nil {
		return wrap("add account", err)
	}
	return wrap("add account owner", s.db.WithContext(ctx).Create(owner).Error)
}

func (s *AuthenticationStore) AccountOf(ctx context.Context, userID uuid.UUID) (*account.Account, account.Role, error) {
	var m account.Member
	if err := s.db.WithContext(ctx).Where("user_id = ?", userID).Order("created_at, id").Take(&m).Error; err != nil {
		return nil, "", wrap("find membership", err)
	}
	var a account.Account
	if err := s.db.WithContext(ctx).Where("id = ?", m.AccountID).Take(&a).Error; err != nil {
		return nil, "", wrap("find account", err)
	}
	return &a, m.Role, nil
}

func (s *AuthenticationStore) AddRefreshToken(ctx context.Context, t *authentication.RefreshToken) error {
	return wrap("add refresh token", s.db.WithContext(ctx).Create(t).Error)
}

func (s *AuthenticationStore) CountLoginFailure(ctx context.Context, id uuid.UUID, now time.Time, max int, lockUntil time.Time) (*time.Time, error) {
	var row struct{ LockedUntil *time.Time }
	// PostgreSQL makes parallel updates of a row wait and then reads it again, so each one sees the count before it.
	res := s.db.WithContext(ctx).Raw(`
		UPDATE users SET
			failed_login_count = CASE
				WHEN locked_until > @now THEN failed_login_count
				WHEN locked_until IS NOT NULL THEN 1
				ELSE failed_login_count + 1 END,
			locked_until = CASE
				WHEN locked_until > @now THEN locked_until
				WHEN CASE WHEN locked_until IS NOT NULL THEN 1 ELSE failed_login_count + 1 END >= @max THEN CAST(@until AS timestamptz)
				END
		WHERE id = @id
		RETURNING locked_until`,
		map[string]any{"now": now, "max": max, "until": lockUntil, "id": id}).Scan(&row)
	return row.LockedUntil, wrap("count login failure", res.Error)
}

func (s *AuthenticationStore) LockRefreshToken(ctx context.Context, hash string) (*authentication.RefreshToken, error) {
	var t authentication.RefreshToken
	if err := s.locking(ctx).Where("token_hash = ?", hash).Take(&t).Error; err != nil {
		return nil, wrap("find refresh token", err)
	}
	return &t, nil
}

func (s *AuthenticationStore) MarkRefreshTokenUsed(ctx context.Context, id uuid.UUID, now time.Time) error {
	return wrap("mark refresh token used", s.refreshTokens(ctx).Where("id = ?", id).Update("used_at", now).Error)
}

func (s *AuthenticationStore) RevokeFamily(ctx context.Context, familyID uuid.UUID, now time.Time) error {
	return wrap("revoke session", s.refreshTokens(ctx).Where("family_id = ? AND revoked_at IS NULL", familyID).Update("revoked_at", now).Error)
}

func (s *AuthenticationStore) RevokeUserSessions(ctx context.Context, userID uuid.UUID, now time.Time) error {
	return wrap("revoke sessions", s.refreshTokens(ctx).Where("user_id = ? AND revoked_at IS NULL", userID).Update("revoked_at", now).Error)
}

func (s *AuthenticationStore) IsFamilyRevoked(ctx context.Context, familyID uuid.UUID) (bool, error) {
	var revoked bool
	err := s.db.WithContext(ctx).
		Raw("SELECT EXISTS (SELECT 1 FROM refresh_tokens WHERE family_id = ? AND revoked_at IS NOT NULL)", familyID).
		Scan(&revoked).Error
	return revoked, wrap("check session", err)
}

func (s *AuthenticationStore) DeleteRefreshTokens(ctx context.Context, userID uuid.UUID, expiredBefore time.Time) error {
	return wrap("delete old refresh tokens", s.db.WithContext(ctx).
		Where("user_id = ? AND expires_at < ?", userID, expiredBefore).Delete(&authentication.RefreshToken{}).Error)
}

func (s *AuthenticationStore) refreshTokens(ctx context.Context) *gorm.DB {
	return s.db.WithContext(ctx).Model(&authentication.RefreshToken{})
}

func wrap(what string, err error) error {
	switch {
	case err == nil:
		return nil
	case errors.Is(err, gorm.ErrRecordNotFound):
		return fmt.Errorf("%s: %w", what, domain.ErrNotFound)
	}
	return fmt.Errorf("%s: %w", what, err)
}
