package authentication

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	khttp "github.com/valvosdev/aqua-eq8/api/infrastructure/http"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/account"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/user"
)

// verificationTTL is how long an unfinished sign-up can be completed.
const verificationTTL = 24 * time.Hour

type verificationClaims struct {
	// Password ties the token to one sign-up: signing up again with the same email replaces the password hash.
	Password string `json:"pwf"`
	jwt.RegisteredClaims
}

func (s *AuthServiceImpl) passwordFingerprint(u *user.User) string {
	mac := hmac.New(sha256.New, s.verificationKey)
	mac.Write([]byte(u.PasswordHash))
	return hex.EncodeToString(mac.Sum(nil)[:16])
}

func (s *AuthServiceImpl) verificationToken(u *user.User) (string, error) {
	return jwt.NewWithClaims(jwt.SigningMethodHS256, verificationClaims{
		Password: s.passwordFingerprint(u),
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   u.ID.String(),
			ExpiresAt: jwt.NewNumericDate(s.now().Add(verificationTTL)),
		},
	}).SignedString(s.verificationKey)
}

// pendingUser locks and returns the sign-up a verification token belongs to.
func (s *AuthServiceImpl) pendingUser(ctx context.Context, tx Store, token string) (*user.User, error) {
	var claims verificationClaims
	_, err := jwt.ParseWithClaims(token, &claims,
		func(*jwt.Token) (any, error) { return s.verificationKey, nil },
		jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}), jwt.WithExpirationRequired(), jwt.WithTimeFunc(s.now))
	if err != nil {
		return nil, ErrInvalidVerificationToken.Wrap(err)
	}
	id, err := uuid.Parse(claims.Subject)
	if err != nil {
		return nil, ErrInvalidVerificationToken.Wrap(err)
	}
	u, err := tx.LockUserByID(ctx, id)
	if err != nil {
		return nil, orNotFound(err, ErrInvalidVerificationToken)
	}
	if !hmac.Equal([]byte(claims.Password), []byte(s.passwordFingerprint(u))) {
		return nil, ErrInvalidVerificationToken
	}
	if !u.IsPending() {
		// Confirmed already, for example by the first of two equal requests: the app offers "Sign in".
		return nil, ErrEmailTaken
	}
	return u, nil
}

// newSession gives a user new tokens for a session: a short access token, and a random refresh token of which only the hash
// is stored.
func (s *AuthServiceImpl) newSession(ctx context.Context, tx Store, u *user.User, a *account.Account, role account.Role, sessionID uuid.UUID) (*Session, error) {
	now := s.now()
	access, err := jwt.NewWithClaims(jwt.SigningMethodHS256, khttp.JwtClaims{
		UserID: u.ID, AccountID: a.ID, SessionID: sessionID, Roles: []string{string(role)}, Name: u.Name,
		RegisteredClaims: jwt.RegisteredClaims{
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(s.cfg.JWT.TokenExpiry)),
		},
	}).SignedString(s.accessKey)
	if err != nil {
		return nil, fmt.Errorf("sign access token: %w", err)
	}

	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return nil, fmt.Errorf("make refresh token: %w", err)
	}
	refresh := base64.RawURLEncoding.EncodeToString(raw)
	if err := tx.AddRefreshToken(ctx, &RefreshToken{
		ID: uuid.New(), UserID: u.ID, FamilyID: sessionID, TokenHash: refreshHash(refresh),
		ExpiresAt: now.Add(s.cfg.JWT.RefreshTokenExpiry),
	}); err != nil {
		return nil, err
	}
	// Kept one lifetime longer than they work: a revoked token marks its whole family.
	if err := tx.DeleteRefreshTokens(ctx, u.ID, now.Add(-s.cfg.JWT.RefreshTokenExpiry)); err != nil {
		return nil, err
	}
	return &Session{
		AccessToken: access, AccessExpiresIn: s.cfg.JWT.TokenExpiry,
		RefreshToken: refresh, RefreshExpiresIn: s.cfg.JWT.RefreshTokenExpiry,
		Profile: profile(u, a, role),
	}, nil
}

func profile(u *user.User, a *account.Account, role account.Role) Profile {
	return Profile{UserID: u.ID, Name: u.Name, Email: u.Email, AccountID: a.ID, AccountName: a.Name, Role: role}
}

func refreshHash(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}
