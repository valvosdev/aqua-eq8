package authentication

import (
	"context"
	"errors"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/apperr"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/user"
	"golang.org/x/crypto/bcrypt"
)

// reuseGrace is how long a replaced refresh token is answered with "try again". Two browser tabs share one cookie, so
// both may send the same token at the same moment.
const reuseGrace = 10 * time.Second

// decoyHash is checked when nobody has the email, so that the answer takes as long as for a wrong password.
var decoyHash = sync.OnceValue(func() []byte {
	hash, err := bcrypt.GenerateFromPassword([]byte("nobody's password"), bcrypt.DefaultCost)
	if err != nil {
		panic(err) // only for an impossible cost
	}
	return hash
})

func (s *AuthServiceImpl) Login(ctx context.Context, email, password string) (*Session, error) {
	email, err := parseEmail(email)
	if err != nil {
		return nil, ErrInvalidCredentials
	}
	found, err := s.store.UserByEmail(ctx, email)
	if err != nil {
		if err = orNotFound(err, ErrInvalidCredentials); errors.Is(err, ErrInvalidCredentials) {
			_ = bcrypt.CompareHashAndPassword(decoyHash(), []byte(password))
		}
		return nil, err
	}
	if err := s.lockedErr(found.LockedUntil); err != nil {
		return nil, err
	}
	// Slow on purpose, so it runs outside the transaction.
	if bcrypt.CompareHashAndPassword([]byte(found.PasswordHash), []byte(password)) != nil {
		now := s.now()
		lockedUntil, err := s.store.CountLoginFailure(ctx, found.ID, now, s.cfg.Auth.MaxLoginFailures, now.Add(s.cfg.Auth.Lockout))
		if err != nil {
			return nil, err
		}
		if err := s.lockedErr(lockedUntil); err != nil {
			return nil, err
		}
		return nil, ErrInvalidCredentials
	}

	var (
		u       *user.User
		session *Session
		code    string
		codeErr error
	)
	err = s.store.InTx(ctx, func(tx Store) error {
		if u, err = tx.LockUserByID(ctx, found.ID); err != nil {
			return orNotFound(err, ErrInvalidCredentials)
		}
		// Other guesses may have locked the account while this password was checked.
		if err := s.lockedErr(u.LockedUntil); err != nil {
			return err
		}
		if u.PasswordHash != found.PasswordHash {
			return ErrInvalidCredentials
		}
		if !u.IsActive() && !u.IsPending() {
			return ErrUserDisabled
		}
		u.ClearLoginFailures()
		if u.IsPending() {
			if code, codeErr = s.newCode(u, purposeVerify); codeErr != nil && !errors.Is(codeErr, ErrTooManyCodes) {
				return codeErr
			}
			return tx.SaveUser(ctx, u)
		}
		now := s.now()
		u.LastLoginAt = &now
		if err := tx.SaveUser(ctx, u); err != nil {
			return err
		}
		a, role, err := tx.AccountOf(ctx, u.ID)
		if err != nil {
			return err
		}
		session, err = s.newSession(ctx, tx, u, a, role, uuid.New())
		return err
	})
	if err != nil {
		return nil, err
	}
	if session != nil {
		return session, nil
	}
	return nil, s.unverified(ctx, u, code, codeErr)
}

// unverified sends the user of an unfinished sign-up to the code screen, with what that screen needs.
func (s *AuthServiceImpl) unverified(ctx context.Context, u *user.User, code string, codeErr error) error {
	verification, err := s.verificationToken(u)
	if err != nil {
		return err
	}
	details := map[string]any{"verification_token": verification, "code_sent": false}
	var tooMany *apperr.Error
	if errors.As(codeErr, &tooMany) {
		details["retry_after_seconds"] = tooMany.Details["retry_after_seconds"]
	} else {
		details["code_sent"] = s.sendCode(ctx, u, code).Sent
	}
	details["expires_in_seconds"] = int(s.cfg.Auth.CodeTTL / time.Second)
	return ErrEmailUnverified.With(details)
}

// lockedErr is ErrAccountLocked with the time left, or nil when no lock is running.
func (s *AuthServiceImpl) lockedErr(until *time.Time) error {
	if until == nil {
		return nil
	}
	left := until.Sub(s.now())
	if left <= 0 {
		return nil
	}
	return ErrAccountLocked.With(map[string]any{"retry_after_seconds": int((left + time.Second - 1) / time.Second)})
}

func (s *AuthServiceImpl) Refresh(ctx context.Context, refreshToken string) (*Session, error) {
	var (
		session *Session
		refused error
	)
	err := s.store.InTx(ctx, func(tx Store) error {
		t, err := tx.LockRefreshToken(ctx, refreshHash(refreshToken))
		if err != nil {
			return orNotFound(err, ErrInvalidSession)
		}
		revoked, err := tx.IsFamilyRevoked(ctx, t.FamilyID)
		if err != nil {
			return err
		}
		now := s.now()
		switch {
		case revoked || !now.Before(t.ExpiresAt):
			return ErrInvalidSession
		case t.UsedAt != nil && now.Sub(*t.UsedAt) < reuseGrace:
			return ErrRefreshConflict
		case t.UsedAt != nil:
			// Somebody holds a copy. We can't tell who is who, so the session ends for both.
			s.logger.WarnContext(ctx, "refresh token used twice, session ended", "user_id", t.UserID, "session_id", t.FamilyID)
			refused = ErrInvalidSession
			return tx.RevokeFamily(ctx, t.FamilyID, now) // commit
		}
		u, err := tx.UserByID(ctx, t.UserID)
		if err != nil {
			return orNotFound(err, ErrInvalidSession)
		}
		if !u.IsActive() {
			return ErrInvalidSession
		}
		if err := tx.MarkRefreshTokenUsed(ctx, t.ID, now); err != nil {
			return err
		}
		a, role, err := tx.AccountOf(ctx, u.ID)
		if err != nil {
			return err
		}
		session, err = s.newSession(ctx, tx, u, a, role, t.FamilyID)
		return err
	})
	if err != nil {
		return nil, err
	}
	return session, refused
}

func (s *AuthServiceImpl) Logout(ctx context.Context, refreshToken string) error {
	return s.store.InTx(ctx, func(tx Store) error {
		t, err := tx.LockRefreshToken(ctx, refreshHash(refreshToken))
		if err != nil {
			return orNotFound(err, nil) // nothing to end
		}
		return tx.RevokeFamily(ctx, t.FamilyID, s.now())
	})
}

func (s *AuthServiceImpl) CheckSession(ctx context.Context, userID, sessionID uuid.UUID, issuedAt time.Time) error {
	u, err := s.store.UserByID(ctx, userID)
	if err != nil {
		return orNotFound(err, ErrInvalidSession)
	}
	// Tokens carry whole seconds.
	if !u.IsActive() || u.SessionsRevokedAt != nil && issuedAt.Before(u.SessionsRevokedAt.Truncate(time.Second)) {
		return ErrInvalidSession
	}
	revoked, err := s.store.IsFamilyRevoked(ctx, sessionID)
	if err != nil {
		return err
	}
	if revoked {
		return ErrInvalidSession
	}
	return nil
}

func (s *AuthServiceImpl) Me(ctx context.Context, userID uuid.UUID) (*Profile, error) {
	u, err := s.store.UserByID(ctx, userID)
	if err != nil {
		return nil, orNotFound(err, ErrInvalidSession)
	}
	a, role, err := s.store.AccountOf(ctx, u.ID)
	if err != nil {
		return nil, err
	}
	p := profile(u, a, role)
	return &p, nil
}
