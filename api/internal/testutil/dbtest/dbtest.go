// Package dbtest gives a test a database with the current schema. It is apart from pgtest because the migrations' own tests
// need that one.
package dbtest

import (
	"testing"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/internal/domain"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/account"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/user"
	"github.com/valvosdev/aqua-eq8/api/internal/testutil/pgtest"
	"github.com/valvosdev/aqua-eq8/api/migrations"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// Open returns a new database with all migrations applied, opened the way the API does.
func Open(t *testing.T) *gorm.DB {
	t.Helper()
	dsn := pgtest.New(t)
	if _, err := migrations.Up(t.Context(), dsn, migrations.Files()); err != nil {
		t.Fatal(err)
	}
	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{
		SkipDefaultTransaction: true, PrepareStmt: true, Logger: logger.Discard,
	})
	if err != nil {
		t.Fatal(err)
	}
	pool, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	// Many tests run at once, and the local PostgreSQL takes 100 connections in all.
	pool.SetMaxOpenConns(4)
	pool.SetMaxIdleConns(1)
	t.Cleanup(func() { _ = pool.Close() })
	return db
}

// AddOwner saves a user with an account.
func AddOwner(t *testing.T, db *gorm.DB) (userID, accountID uuid.UUID) {
	t.Helper()
	u := &user.User{BaseEntity: domain.BaseEntity{ID: uuid.New()}, Name: "Ana", Email: uuid.NewString() + "@example.com", PasswordHash: "x", Status: user.UserStatusActive}
	a := &account.Account{BaseEntity: domain.BaseEntity{ID: uuid.New()}, Name: "Ana", Timezone: "UTC"}
	for _, row := range []any{u, a, &account.Member{BaseEntity: domain.BaseEntity{ID: uuid.New()}, AccountID: a.ID, UserID: u.ID, Role: account.RoleOwner}} {
		if err := db.Create(row).Error; err != nil {
			t.Fatal(err)
		}
	}
	return u.ID, a.ID
}
