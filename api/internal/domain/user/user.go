package user

import (
	"time"

	"github.com/valvosdev/aqua-eq8/api/internal/domain"
)

type UserStatus string

const (
	UserStatusActive   UserStatus = "ACTIVE"
	UserStatusInactive UserStatus = "INACTIVE" // signed up, email not confirmed
	UserStatusBlocked  UserStatus = "BLOCKED"  // by an administrator
)

type User struct {
	domain.BaseEntity
	Name              string
	Email             string // lower case, unique
	PasswordHash      string
	PasswordChangedAt *time.Time
	Status            UserStatus
	EmailVerifiedAt   *time.Time

	// The one live code: an HMAC, never the digits. A new code replaces it.
	CodeHash             string
	CodePurpose          string
	CodeExpiresAt        *time.Time
	CodeAttempts         int // wrong tries against the live code
	CodeSends            int // codes made since CodeSendsWindowStart
	CodeSendsWindowStart *time.Time

	FailedLoginCount int // wrong passwords in a row
	LockedUntil      *time.Time
	// SessionsRevokedAt refuses every access token issued before it.
	SessionsRevokedAt *time.Time
	LastLoginAt       *time.Time
}

// ClearCode makes the live code useless. The count of codes sent stays.
func (u *User) ClearCode() {
	u.CodeHash, u.CodePurpose, u.CodeExpiresAt, u.CodeAttempts = "", "", nil, 0
}

// ClearLoginFailures forgets wrong passwords and lifts a lock.
func (u *User) ClearLoginFailures() {
	u.FailedLoginCount, u.LockedUntil = 0, nil
}

func (u *User) IsActive() bool {
	return u.Status == UserStatusActive
}

// IsPending says that the user signed up but never confirmed the email.
func (u *User) IsPending() bool {
	return u.Status == UserStatusInactive && u.EmailVerifiedAt == nil
}
