package postgres

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/valvosdev/aqua-eq8/api/internal/domain"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/locations"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// foreignKeyViolation is PostgreSQL's code for it.
const foreignKeyViolation = "23503"

// LocationStore keeps locations in PostgreSQL, and which devices are there.
type LocationStore struct{ db *gorm.DB }

var _ locations.Store = (*LocationStore)(nil)

func NewLocationStore(db *gorm.DB) *LocationStore { return &LocationStore{db} }

func (s *LocationStore) Locations(ctx context.Context, accountID uuid.UUID) ([]device.Location, error) {
	out := []device.Location{}
	err := s.db.WithContext(ctx).Where("account_id = ?", accountID).Order("created_at, id").Find(&out).Error
	return out, wrap("list locations", err)
}

func (s *LocationStore) AddLocation(ctx context.Context, l *device.Location) error {
	return wrap("add location", s.db.WithContext(ctx).Create(l).Error)
}

func (s *LocationStore) SaveLocation(ctx context.Context, l *device.Location, now time.Time) (devices []uuid.UUID, err error) {
	err = s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		var before device.Location
		err := tx.Clauses(clause.Locking{Strength: "NO KEY UPDATE"}).Where("account_id = ? AND id = ?", l.AccountID, l.ID).Take(&before).Error
		if err != nil {
			return err
		}
		if err := tx.Model(&before).Select("name", "address", "time_zone").Updates(l).Error; err != nil {
			return err
		}
		if err := tx.Model(&device.Device{}).Where("location_id = ?", l.ID).Order("id").Pluck("id", &devices).Error; err != nil {
			return err
		}
		return tx.Model(&device.Device{}).Where("location_id = ?", l.ID).Updates(clockDue(now)).Error
	})
	return devices, wrap("save location", err)
}

func (s *LocationStore) DeleteLocation(ctx context.Context, accountID, id uuid.UUID) error {
	done := s.db.WithContext(ctx).Where("account_id = ? AND id = ?", accountID, id).Delete(&device.Location{})
	if pg := (*pgconn.PgError)(nil); errors.As(done.Error, &pg) && pg.Code == foreignKeyViolation {
		return locations.ErrInUse
	}
	return changedOne("delete location", done)
}

func (s *LocationStore) MoveDevice(ctx context.Context, accountID, deviceID, locationID uuid.UUID, now time.Time) error {
	change := clockDue(now)
	change["location_id"] = locationID
	done := s.db.WithContext(ctx).Model(&device.Device{}).Where("account_id = ? AND id = ?", accountID, deviceID).Updates(change)
	if pg := (*pgconn.PgError)(nil); errors.As(done.Error, &pg) && pg.Code == foreignKeyViolation {
		return locations.ErrNotFound
	}
	return changedOne("move device", done)
}

// clockDue makes the time zone due. If the device has it already, nothing is sent.
func clockDue(now time.Time) map[string]any {
	return map[string]any{"clock_send_at": now, "clock_attempts": 0}
}

func changedOne(what string, done *gorm.DB) error {
	if done.Error == nil && done.RowsAffected == 0 {
		return wrap(what, domain.ErrNotFound)
	}
	return wrap(what, done.Error)
}
