package authentication

import (
	"time"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/account"
)

// Registration is a sign-up waiting for its code.
type Registration struct {
	VerificationToken string
	Email             string
	CodeDelivery
}

// CodeDelivery says whether the email with the code left, and how long the code works.
type CodeDelivery struct {
	Sent      bool
	ExpiresIn time.Duration
}

// Session is a signed-in user.
type Session struct {
	AccessToken      string
	AccessExpiresIn  time.Duration
	RefreshToken     string
	RefreshExpiresIn time.Duration

	UserID uuid.UUID
	Name   string
	Email  string

	AccountID   uuid.UUID
	AccountName string
	Role        account.Role
}

// RefreshToken is a row of refresh_tokens. The token itself is never stored.
type RefreshToken struct {
	ID        uuid.UUID
	UserID    uuid.UUID
	FamilyID  uuid.UUID
	TokenHash string
	ExpiresAt time.Time
}
