package http

import (
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
)

type JwtClaims struct {
	UserID    uuid.UUID `json:"user_id"`
	AccountID uuid.UUID `json:"account_id"`
	// SessionID is the sign-in this token belongs to.
	SessionID uuid.UUID `json:"sid"`
	Roles     []string  `json:"roles"`
	Name      string    `json:"name"`
	jwt.RegisteredClaims
}
