package http

import (
	"context"
	"time"

	"github.com/google/uuid"
)

type contextKey string

const userMetadataContextKey contextKey = "user_metadata"

type UserMetadata struct {
	UserID uuid.UUID
	Roles  []string

	AccountID uuid.UUID
	// SessionID and IssuedAt are what a long request needs to check its session again.
	SessionID uuid.UUID
	IssuedAt  time.Time
	Extra     map[string]any
}

func ContextWithUserMetadata(ctx context.Context, user UserMetadata) context.Context {
	return context.WithValue(ctx, userMetadataContextKey, user)
}

func UserMetadataFromContext(ctx context.Context) (UserMetadata, bool) {
	meta, ok := ctx.Value(userMetadataContextKey).(UserMetadata)
	return meta, ok
}
