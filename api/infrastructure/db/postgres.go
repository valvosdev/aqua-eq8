package db

import (
	"time"

	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

// NewPostgres prepares the connection pool. It doesn't connect: the API may start before the database does, and /ready
// reports it until then.
func NewPostgres(cfg *config.Config) (*gorm.DB, error) {
	db, err := gorm.Open(postgres.New(postgres.Config{DSN: cfg.Db.DSN()}), &gorm.Config{
		SkipDefaultTransaction: true,
		PrepareStmt:            true,
		DisableAutomaticPing:   true,
	})
	if err != nil {
		return nil, err
	}
	sqlDb, err := db.DB()
	if err != nil {
		return nil, err
	}
	sqlDb.SetMaxIdleConns(cfg.Db.MaxIdleConns)
	sqlDb.SetMaxOpenConns(cfg.Db.MaxOpenConns)
	sqlDb.SetConnMaxLifetime(time.Hour)
	return db, nil
}
