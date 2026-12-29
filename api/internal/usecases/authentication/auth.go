package authentication

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/token"
	"github.com/valvosdev/aqua-eq8/api/internal/domain"
	"github.com/valvosdev/aqua-eq8/api/internal/mailer"
	"golang.org/x/crypto/bcrypt"
)

type AuthService interface {
	// Register creates an inactive user, or replaces an unfinished sign-up, and emails a code.
	Register(ctx context.Context, name, email, password string) (*Registration, error)
	// Verify confirms the email, creates the user's account and signs them in.
	Verify(ctx context.Context, verificationToken, code string) (*Session, error)
	// Resend emails a new code; the old one stops working.
	Resend(ctx context.Context, verificationToken string) (*CodeDelivery, error)

	Login(ctx context.Context, email, password string) (*Session, error)
}

type AuthServiceImpl struct {
	cfg    *config.Config
	store  Store
	mailer mailer.Mailer
	logger *slog.Logger
	now    func() time.Time

	accessKey, verificationKey, codeKey []byte
}

func NewAuthenticationService(cfg *config.Config, store Store, m mailer.Mailer, logger *slog.Logger) *AuthServiceImpl {
	return &AuthServiceImpl{
		cfg: cfg, store: store, mailer: m, logger: logger, now: time.Now,
		accessKey:       token.Key(cfg.JWT.Secret, token.Access),
		verificationKey: token.Key(cfg.JWT.Secret, token.Verification),
		codeKey:         token.Key(cfg.JWT.Secret, token.Code),
	}
}

// Login is basic: the lock after wrong passwords and the way back to an unfinished sign-up are US-02.
func (s *AuthServiceImpl) Login(ctx context.Context, email, password string) (*Session, error) {
	email, err := parseEmail(email)
	if err != nil {
		return nil, ErrInvalidCredentials
	}
	u, err := s.store.UserByEmail(ctx, email)
	if err != nil {
		return nil, orNotFound(err, ErrInvalidCredentials)
	}
	if bcrypt.CompareHashAndPassword([]byte(u.PasswordHash), []byte(password)) != nil {
		return nil, ErrInvalidCredentials
	}
	if !u.IsActive() {
		return nil, ErrUserDisabled
	}
	a, role, err := s.store.AccountOf(ctx, u.ID)
	if err != nil {
		return nil, err
	}
	return s.newSession(ctx, s.store, u, a, role)
}

// orNotFound answers instead when nothing was found, and passes any other failure on.
func orNotFound(err, instead error) error {
	if errors.Is(err, domain.ErrNotFound) {
		return instead
	}
	return err
}
