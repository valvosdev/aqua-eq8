package postgres

import (
	"context"
	"errors"
	"fmt"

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

func (s *AuthenticationStore) UserByEmail(ctx context.Context, email string) (*user.User, error) {
	return s.findUser(s.db.WithContext(ctx), "lower(email) = ?", email)
}

func (s *AuthenticationStore) LockUserByEmail(ctx context.Context, email string) (*user.User, error) {
	return s.findUser(s.locking(ctx), "lower(email) = ?", email)
}

func (s *AuthenticationStore) LockUserByID(ctx context.Context, id uuid.UUID) (*user.User, error) {
	return s.findUser(s.locking(ctx), "id = ?", id)
}

func (s *AuthenticationStore) locking(ctx context.Context) *gorm.DB {
	return s.db.WithContext(ctx).Clauses(clause.Locking{Strength: "UPDATE"})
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

func wrap(what string, err error) error {
	switch {
	case err == nil:
		return nil
	case errors.Is(err, gorm.ErrRecordNotFound):
		return fmt.Errorf("%s: %w", what, domain.ErrNotFound)
	}
	return fmt.Errorf("%s: %w", what, err)
}
