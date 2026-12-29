package db

import (
	"context"
	"log/slog"
	"time"

	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"gorm.io/gorm/utils"
)

// NewPostgres prepares the connection pool. It doesn't connect: the API may start before the database does, and /ready
// reports it until then.
func NewPostgres(cfg *config.Config, log *slog.Logger) (*gorm.DB, error) {
	db, err := gorm.Open(postgres.New(postgres.Config{DSN: cfg.Db.DSN()}), &gorm.Config{
		SkipDefaultTransaction: true,
		PrepareStmt:            true,
		DisableAutomaticPing:   true,
		Logger:                 newQueryLogger(log),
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

const slowQuery = 500 * time.Millisecond

// queryLogger reports slow queries by place and duration, never their text: it holds email addresses and hashes, and
// GORM's option to leave values out doesn't cover Scan. Failed queries are returned as errors and logged with the request.
type queryLogger struct {
	logger.Interface
	log *slog.Logger
}

func newQueryLogger(log *slog.Logger) queryLogger { return queryLogger{logger.Discard, log} }

func (q queryLogger) LogMode(logger.LogLevel) logger.Interface { return q }

func (q queryLogger) Trace(ctx context.Context, begin time.Time, _ func() (string, int64), _ error) {
	if took := time.Since(begin); took >= slowQuery {
		q.log.WarnContext(ctx, "slow database query", "at", utils.FileWithLineNum(), "duration_ms", took.Milliseconds())
	}
}
