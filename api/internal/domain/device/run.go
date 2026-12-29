package device

import (
	"time"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/internal/domain"
)

type Source string

const (
	FromApp Source = "app"
	// FromController is a button or a schedule: the firmware doesn't say which.
	FromController Source = "controller"
)

// ZoneRun is one time that a zone was open, as the device reported it.
type ZoneRun struct {
	domain.BaseEntity
	DeviceID   uuid.UUID
	ZoneNumber int
	Source     Source
	// UserID is who started it in the app, if known.
	UserID    *uuid.UUID
	StartedAt time.Time
	// EndedAt is nil while the zone is on.
	EndedAt *time.Time
	// UserName is only read, together with the run.
	UserName *string `gorm:"->"`
}
