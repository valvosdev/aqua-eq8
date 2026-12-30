package authentication

import (
	"context"
	"crypto/hmac"
	"errors"
	"fmt"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/internal/domain"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/user"
	"github.com/valvosdev/aqua-eq8/api/internal/mailer"
	"golang.org/x/crypto/bcrypt"
)

// resetTTL is how long a new password can be chosen once the code was right.
const resetTTL = 10 * time.Minute

type resetClaims struct {
	// Password makes the token work once: it names the password that is to be replaced.
	Password string `json:"pwf"`
	jwt.RegisteredClaims
}

// canReset leaves out users an administrator blocked. Someone who never confirmed the email may reset: the code proves
// the address just as well.
func canReset(u *user.User) bool { return u.IsActive() || u.IsPending() }

func (s *AuthServiceImpl) ForgotPassword(ctx context.Context, email string) time.Duration {
	// All of it runs after the answer. Finding the user or not would already show in the time taken.
	s.background.Go(ctx, func(ctx context.Context) {
		if err := s.sendResetCode(ctx, email); err != nil {
			s.logger.ErrorContext(ctx, "password reset code not sent", "error", err)
		}
	})
	return s.cfg.Auth.CodeTTL
}

func (s *AuthServiceImpl) sendResetCode(ctx context.Context, email string) error {
	email, err := parseEmail(email)
	if err != nil {
		return nil
	}
	var code string
	err = s.store.InTx(ctx, func(tx Store) error {
		u, err := tx.LockUserByEmail(ctx, email)
		if err != nil {
			return err
		}
		if !canReset(u) {
			return domain.ErrNotFound
		}
		if code, err = s.newCode(u, purposeReset); err != nil {
			return err
		}
		return tx.SaveUser(ctx, u)
	})
	if errors.Is(err, domain.ErrNotFound) || errors.Is(err, ErrTooManyCodes) {
		return nil
	}
	if err != nil {
		return err
	}
	return s.send(ctx, func() (mailer.Message, error) { return mailer.ResetCode(email, code, s.cfg.Auth.CodeTTL) })
}

func (s *AuthServiceImpl) VerifyResetCode(ctx context.Context, email, code string) (*ResetToken, error) {
	email, err := parseEmail(email)
	if err != nil {
		return nil, ErrInvalidCode
	}
	var (
		u       *user.User
		refused error
	)
	err = s.store.InTx(ctx, func(tx Store) error {
		if u, err = tx.LockUserByEmail(ctx, email); err != nil {
			return orNotFound(err, ErrInvalidCode)
		}
		if !canReset(u) {
			return ErrInvalidCode
		}
		refused = s.useCode(u, purposeReset, code)
		return tx.SaveUser(ctx, u) // a wrong try counts, a right one spends the code
	})
	if err != nil {
		return nil, err
	}
	if refused != nil {
		return nil, ErrInvalidCode // "too many tries" would tell that the user exists
	}
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, resetClaims{
		Password: s.passwordFingerprint(u),
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   u.ID.String(),
			ExpiresAt: jwt.NewNumericDate(s.now().Add(resetTTL)),
		},
	}).SignedString(s.resetKey)
	if err != nil {
		return nil, fmt.Errorf("sign reset token: %w", err)
	}
	return &ResetToken{Token: token, ExpiresIn: resetTTL}, nil
}

func (s *AuthServiceImpl) ResetPassword(ctx context.Context, resetToken, password string) (*Session, error) {
	var claims resetClaims
	_, err := jwt.ParseWithClaims(resetToken, &claims,
		func(*jwt.Token) (any, error) { return s.resetKey, nil },
		jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}), jwt.WithExpirationRequired(), jwt.WithTimeFunc(s.now))
	if err != nil {
		return nil, ErrInvalidResetToken.Wrap(err)
	}
	id, err := uuid.Parse(claims.Subject)
	if err != nil {
		return nil, ErrInvalidResetToken.Wrap(err)
	}
	usable := func(u *user.User) bool {
		return canReset(u) && hmac.Equal([]byte(claims.Password), []byte(s.passwordFingerprint(u)))
	}
	u, err := s.store.UserByID(ctx, id)
	if err != nil {
		return nil, orNotFound(err, ErrInvalidResetToken)
	}
	if !usable(u) {
		return nil, ErrInvalidResetToken
	}
	if err := validatePassword(password, u.Email); err != nil {
		return nil, err
	}
	// Slow on purpose, so it runs outside the transaction.
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return nil, fmt.Errorf("hash password: %w", err)
	}

	var session *Session
	err = s.store.InTx(ctx, func(tx Store) error {
		if u, err = tx.LockUserByID(ctx, id); err != nil {
			return orNotFound(err, ErrInvalidResetToken)
		}
		if !usable(u) { // the same token may have been used meanwhile
			return ErrInvalidResetToken
		}
		now := s.now()
		u.PasswordHash, u.PasswordChangedAt, u.SessionsRevokedAt = string(hash), &now, &now
		u.ClearCode()
		if err := tx.RevokeUserSessions(ctx, u.ID, now); err != nil {
			return err
		}
		session, err = s.admit(ctx, tx, u)
		return err
	})
	if err != nil {
		return nil, err
	}
	s.logger.InfoContext(ctx, "password reset", "user_id", u.ID)
	s.background.Go(ctx, func(ctx context.Context) {
		if err := s.send(ctx, func() (mailer.Message, error) { return mailer.PasswordChanged(u.Email) }); err != nil {
			s.logger.ErrorContext(ctx, "password change not reported to its user", "user_id", u.ID, "error", err)
		}
	})
	return session, nil
}
