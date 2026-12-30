package authentication

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/internal/domain"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/account"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/user"
	"github.com/valvosdev/aqua-eq8/api/internal/mailer"
	"golang.org/x/crypto/bcrypt"
)

// mailTimeout is how long a request waits for the email to leave.
const mailTimeout = 5 * time.Second

func (s *AuthServiceImpl) Register(ctx context.Context, name, email, password string) (*Registration, error) {
	name, err := parseName(name)
	if err != nil {
		return nil, err
	}
	if email, err = parseEmail(email); err != nil {
		return nil, err
	}
	if err := validatePassword(password, email); err != nil {
		return nil, err
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return nil, fmt.Errorf("hash password: %w", err)
	}

	u := &user.User{
		BaseEntity: domain.BaseEntity{ID: uuid.New()},
		Name:       name, Email: email, PasswordHash: string(hash), Status: user.UserStatusInactive,
	}
	code, err := s.newCode(u, purposeVerify)
	if err != nil {
		return nil, err
	}
	err = s.store.InTx(ctx, func(tx Store) error {
		added, err := tx.AddUser(ctx, u)
		if err != nil || added {
			return err
		}
		// The address is known. An unfinished sign-up is replaced; its token stops working with its password hash.
		if u, err = tx.LockUserByEmail(ctx, email); err != nil {
			return err
		}
		if !u.IsPending() {
			return ErrEmailTaken
		}
		u.Name, u.PasswordHash = name, string(hash)
		if code, err = s.newCode(u, purposeVerify); err != nil {
			return err
		}
		return tx.SaveUser(ctx, u)
	})
	if err != nil {
		return nil, err
	}

	verification, err := s.verificationToken(u)
	if err != nil {
		return nil, fmt.Errorf("sign verification token: %w", err)
	}
	return &Registration{VerificationToken: verification, Email: email, CodeDelivery: s.sendCode(ctx, u, code)}, nil
}

func (s *AuthServiceImpl) Resend(ctx context.Context, verificationToken string) (*CodeDelivery, error) {
	var (
		u    *user.User
		code string
	)
	err := s.store.InTx(ctx, func(tx Store) (err error) {
		if u, err = s.pendingUser(ctx, tx, verificationToken); err != nil {
			return err
		}
		if code, err = s.newCode(u, purposeVerify); err != nil {
			return err
		}
		return tx.SaveUser(ctx, u)
	})
	if err != nil {
		return nil, err
	}
	delivery := s.sendCode(ctx, u, code)
	return &delivery, nil
}

func (s *AuthServiceImpl) Verify(ctx context.Context, verificationToken, code string) (*Session, error) {
	var (
		session *Session
		refused error
	)
	err := s.store.InTx(ctx, func(tx Store) error {
		u, err := s.pendingUser(ctx, tx, verificationToken)
		if err != nil {
			return err
		}
		if refused = s.useCode(u, purposeVerify, code); refused != nil {
			return tx.SaveUser(ctx, u) // commit, so that the wrong try counts
		}
		session, err = s.admit(ctx, tx, u)
		return err
	})
	if err != nil {
		return nil, err
	}
	if refused != nil {
		return nil, refused
	}
	return session, nil
}

// admit signs in a user who has just proved to own the email. The first time that confirms the address and creates the
// account. It saves u.
func (s *AuthServiceImpl) admit(ctx context.Context, tx Store, u *user.User) (*Session, error) {
	now, first := s.now(), u.IsPending()
	u.LastLoginAt = &now
	u.ClearLoginFailures()
	if first {
		u.EmailVerifiedAt, u.Status = &now, user.UserStatusActive
	}
	if err := tx.SaveUser(ctx, u); err != nil {
		return nil, err
	}
	if !first {
		a, role, err := tx.AccountOf(ctx, u.ID)
		if err != nil {
			return nil, err
		}
		return s.newSession(ctx, tx, u, a, role, uuid.New())
	}
	a := &account.Account{BaseEntity: domain.BaseEntity{ID: uuid.New()}, Name: u.Name, Timezone: "UTC"}
	owner := &account.Member{
		BaseEntity: domain.BaseEntity{ID: uuid.New()}, AccountID: a.ID, UserID: u.ID, Role: account.RoleOwner,
	}
	if err := tx.AddAccount(ctx, a, owner); err != nil {
		return nil, err
	}
	return s.newSession(ctx, tx, u, a, owner.Role, uuid.New())
}

// sendCode emails the code while the caller waits. A failure is logged and reported, not returned: the sign-up stands,
// and the user can ask for another code.
func (s *AuthServiceImpl) sendCode(ctx context.Context, u *user.User, code string) CodeDelivery {
	err := s.send(ctx, func() (mailer.Message, error) { return mailer.VerificationCode(u.Email, code, s.cfg.Auth.CodeTTL) })
	if err != nil {
		s.logger.ErrorContext(ctx, "verification email not sent", "user_id", u.ID, "error", err)
	}
	return CodeDelivery{Sent: err == nil, ExpiresIn: s.cfg.Auth.CodeTTL}
}

// send makes a message and sends it. A caller who hangs up doesn't stop it: what it reports has happened already.
func (s *AuthServiceImpl) send(ctx context.Context, message func() (mailer.Message, error)) error {
	m, err := message()
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), mailTimeout)
	defer cancel()
	return s.mailer.Send(ctx, m)
}
