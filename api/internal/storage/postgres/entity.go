package postgres

import (
	"time"

	"github.com/google/uuid"
)

type Entity interface {
	GetID() uuid.UUID
	GetCreateDate() *time.Time
	GetUpdateDate() *time.Time
}
