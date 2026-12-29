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

// ResetToken allows choosing a new password, once.
type ResetToken struct {
	Token     string
	ExpiresIn time.Duration
}

// Session is a signed-in user.
type Session struct {
	AccessToken      string
	AccessExpiresIn  time.Duration
	RefreshToken     string
	RefreshExpiresIn time.Duration

	Profile
}

// Profile is who is signed in, and to which account.
type Profile struct {
	UserID uuid.UUID
	Name   string
	Email  string

	AccountID   uuid.UUID
	AccountName string
	Role        account.Role
}

// RefreshToken is a row of refresh_tokens. The token itself is never stored.
type RefreshToken struct {
	ID     uuid.UUID
	UserID uuid.UUID
	// FamilyID is the session: all tokens that replaced one another since one sign-in.
	FamilyID  uuid.UUID
	TokenHash string
	ExpiresAt time.Time
	UsedAt    *time.Time
	RevokedAt *time.Time
}
