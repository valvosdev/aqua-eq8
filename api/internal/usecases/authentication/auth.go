package authentication

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/token"
	"github.com/valvosdev/aqua-eq8/api/internal/domain"
	"github.com/valvosdev/aqua-eq8/api/internal/mailer"
)

type AuthService interface {
	// Register creates an inactive user, or replaces an unfinished sign-up, and emails a code.
	Register(ctx context.Context, name, email, password string) (*Registration, error)
	// Verify confirms the email, creates the user's account and signs them in.
	Verify(ctx context.Context, verificationToken, code string) (*Session, error)
	// Resend emails a new code; the old one stops working.
	Resend(ctx context.Context, verificationToken string) (*CodeDelivery, error)

	// Login signs in. Wrong passwords in a row lock the account for a while. An unconfirmed user gets a new code and
	// ErrEmailUnverified.
	Login(ctx context.Context, email, password string) (*Session, error)
	// Refresh replaces a refresh token and returns the session with new tokens. A token used twice ends the session.
	Refresh(ctx context.Context, refreshToken string) (*Session, error)
	// Logout ends the session. A token nobody knows is fine too.
	Logout(ctx context.Context, refreshToken string) error
	// CheckSession returns ErrInvalidSession when an access token's session has ended.
	CheckSession(ctx context.Context, userID, sessionID uuid.UUID, issuedAt time.Time) error
	// ForgotPassword emails a code if the email has a user, and returns how long a code works. It never says whether.
	ForgotPassword(ctx context.Context, email string) time.Duration
	// VerifyResetCode trades the code for a token to choose a new password with.
	VerifyResetCode(ctx context.Context, email, code string) (*ResetToken, error)
	// ResetPassword sets the password, ends all sessions, lifts a lock and signs in.
	ResetPassword(ctx context.Context, resetToken, password string) (*Session, error)
	Me(ctx context.Context, userID uuid.UUID) (*Profile, error)
}

type AuthServiceImpl struct {
	cfg    *config.Config
	store  Store
	mailer mailer.Mailer
	logger *slog.Logger
	now    func() time.Time

	accessKey, verificationKey, codeKey, resetKey []byte

	background *background
}

func NewAuthenticationService(cfg *config.Config, store Store, m mailer.Mailer, logger *slog.Logger) *AuthServiceImpl {
	decoyHash() // now, not during the first sign-in
	return &AuthServiceImpl{
		cfg: cfg, store: store, mailer: m, logger: logger, now: time.Now,
		accessKey:       token.Key(cfg.JWT.Secret, token.Access),
		verificationKey: token.Key(cfg.JWT.Secret, token.Verification),
		background:      newBackground(logger),
		resetKey:        token.Key(cfg.JWT.Secret, token.Reset),
		codeKey:         token.Key(cfg.JWT.Secret, token.Code),
	}
}

// Close waits for emails that are still being sent.
func (s *AuthServiceImpl) Close(ctx context.Context) error { return s.background.Close(ctx) }

// orNotFound answers instead when nothing was found, and passes any other failure on.
func orNotFound(err, instead error) error {
	if errors.Is(err, domain.ErrNotFound) {
		return instead
	}
	return err
}
