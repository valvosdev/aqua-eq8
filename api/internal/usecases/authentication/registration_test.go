package authentication_test

import (
	"bytes"
	"context"
	"errors"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/valvosdev/aqua-eq8/api/infrastructure/apperr"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/logging"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/account"
	"github.com/valvosdev/aqua-eq8/api/internal/mailer"
	"github.com/valvosdev/aqua-eq8/api/internal/storage/postgres"
	"github.com/valvosdev/aqua-eq8/api/internal/testutil/pgtest"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/authentication"
	"github.com/valvosdev/aqua-eq8/api/migrations"
	gormpg "gorm.io/driver/postgres"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

const (
	email    = "ana@example.com"
	password = "correct horse"
)

// world is the service with a real database, a clock that moves only when told, and a mailbox.
type world struct {
	*authentication.AuthServiceImpl
	t    *testing.T
	db   *gorm.DB
	log  bytes.Buffer
	now  time.Time
	mu   sync.Mutex
	mail []mailer.Message
	fail error
}

func (w *world) Send(_ context.Context, m mailer.Message) error {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.fail != nil {
		return w.fail
	}
	w.mail = append(w.mail, m)
	return nil
}

var sixDigits = regexp.MustCompile(`\b\d{6}\b`)

// code is the one in the last email.
func (w *world) code() string {
	w.t.Helper()
	if len(w.mail) == 0 {
		w.t.Fatal("no email was sent")
	}
	return sixDigits.FindString(w.mail[len(w.mail)-1].Text)
}

func (w *world) wrongCode() string {
	if w.code() == "000000" {
		return "000001"
	}
	return "000000"
}

func (w *world) register(name, email, password string) *authentication.Registration {
	w.t.Helper()
	r, err := w.Register(w.t.Context(), name, email, password)
	if err != nil {
		w.t.Fatal(err)
	}
	return r
}

func (w *world) count(table string) (n int64) {
	w.t.Helper()
	if err := w.db.Table(table).Count(&n).Error; err != nil {
		w.t.Fatal(err)
	}
	return n
}

func (w *world) wantCounts(users, accounts, members, sessions int64) {
	w.t.Helper()
	for table, want := range map[string]int64{
		"users": users, "accounts": accounts, "account_members": members, "refresh_tokens": sessions,
	} {
		if got := w.count(table); got != want {
			w.t.Errorf("%s has %d rows, want %d", table, got, want)
		}
	}
}

func newWorld(t *testing.T) *world {
	t.Helper()
	dsn := pgtest.New(t)
	if _, err := migrations.Up(t.Context(), dsn, migrations.Files()); err != nil {
		t.Fatal(err)
	}
	db, err := gorm.Open(gormpg.Open(dsn), &gorm.Config{
		SkipDefaultTransaction: true, PrepareStmt: true, Logger: logger.Discard,
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if d, err := db.DB(); err == nil {
			_ = d.Close()
		}
	})
	cfg := &config.Config{}
	cfg.JWT.Secret, cfg.JWT.TokenExpiry, cfg.JWT.RefreshTokenExpiry = "test", 15*time.Minute, 720*time.Hour
	cfg.Auth.CodeTTL, cfg.Auth.MaxCodeAttempts, cfg.Auth.MaxCodeSends = 10*time.Minute, 5, 5
	cfg.Auth.MaxLoginFailures, cfg.Auth.Lockout = 5, 15*time.Minute

	w := &world{t: t, db: db, now: time.Now().Truncate(time.Second)}
	w.AuthServiceImpl = authentication.NewAuthenticationService(cfg, postgres.NewAuthenticationStore(db), w, logging.New(&w.log, "debug"))
	w.SetNow(func() time.Time { return w.now })
	return w
}

func want(t *testing.T, err, target error) {
	t.Helper()
	if !errors.Is(err, target) {
		t.Fatalf("got %v, want %v", err, target)
	}
}

func TestSignUpAndConfirm(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	r := w.register(" Ana Pop ", " Ana@Example.com ", password)
	if r.Email != email || !r.Sent || r.ExpiresIn != 10*time.Minute || w.mail[0].To != email {
		t.Fatalf("registration %+v, mail to %q", r, w.mail[0].To)
	}
	w.wantCounts(1, 0, 0, 0)
	_, err := w.Login(t.Context(), email, password)
	want(t, err, authentication.ErrEmailUnverified) // not before the email is confirmed

	s, err := w.Verify(t.Context(), r.VerificationToken, w.code())
	if err != nil {
		t.Fatal(err)
	}
	if s.Name != "Ana Pop" || s.Email != email || s.AccountName != "Ana Pop" || s.Role != account.RoleOwner ||
		s.AccessToken == "" || s.RefreshToken == "" {
		t.Errorf("session %+v", s)
	}
	w.wantCounts(1, 1, 1, 1)

	in, err := w.Login(t.Context(), "ANA@example.com", password)
	if err != nil || in.AccountID != s.AccountID {
		t.Errorf("login: %+v, %v", in, err)
	}
	_, err = w.Login(t.Context(), email, "wrong password")
	want(t, err, authentication.ErrInvalidCredentials)

	var stored string
	w.db.Raw("SELECT row_to_json(u)::text || (SELECT string_agg(row_to_json(r)::text, '') FROM refresh_tokens r) FROM users u").Scan(&stored)
	if stored == "" || strings.Contains(stored, password) || strings.Contains(stored, s.RefreshToken) {
		t.Error("a secret is stored as text, or nothing could be read")
	}
}

func TestWrongCodes(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	r := w.register("Ana", email, password)
	for range 4 {
		_, err := w.Verify(t.Context(), r.VerificationToken, w.wrongCode())
		want(t, err, authentication.ErrInvalidCode)
	}
	_, err := w.Verify(t.Context(), r.VerificationToken, w.wrongCode())
	want(t, err, authentication.ErrCodeAttemptsExceeded)
	_, err = w.Verify(t.Context(), r.VerificationToken, w.code())
	want(t, err, authentication.ErrCodeAttemptsExceeded) // even the right one is void now

	if _, err := w.Resend(t.Context(), r.VerificationToken); err != nil {
		t.Fatal(err)
	}
	if _, err := w.Verify(t.Context(), r.VerificationToken, w.code()); err != nil {
		t.Fatalf("a new code doesn't work: %v", err)
	}
}

func TestParallelGuessesAllCount(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	r := w.register("Ana", email, password)
	wrong := w.wrongCode()
	var wg sync.WaitGroup
	for range 10 {
		wg.Go(func() { _, _ = w.Verify(t.Context(), r.VerificationToken, wrong) })
	}
	wg.Wait()
	_, err := w.Verify(t.Context(), r.VerificationToken, w.code())
	want(t, err, authentication.ErrCodeAttemptsExceeded)
}

func TestCodeExpires(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	r := w.register("Ana", email, password)
	w.now = w.now.Add(10 * time.Minute)
	_, err := w.Verify(t.Context(), r.VerificationToken, w.code())
	want(t, err, authentication.ErrInvalidCode)
	w.now = w.now.Add(24 * time.Hour)
	_, err = w.Resend(t.Context(), r.VerificationToken)
	want(t, err, authentication.ErrInvalidVerificationToken)
}

func TestNewCodeReplacesTheOldOneUpToFiveAnHour(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	r := w.register("Ana", email, password)
	old := w.code()
	for range 4 {
		if _, err := w.Resend(t.Context(), r.VerificationToken); err != nil {
			t.Fatal(err)
		}
	}
	if old != w.code() { // one time in a million they are equal
		_, err := w.Verify(t.Context(), r.VerificationToken, old)
		want(t, err, authentication.ErrInvalidCode)
	}
	w.now = w.now.Add(20 * time.Minute)
	_, err := w.Resend(t.Context(), r.VerificationToken)
	want(t, err, authentication.ErrTooManyCodes)
	var e *apperr.Error
	if errors.As(err, &e); e.Details["retry_after_seconds"] != 2401 {
		t.Errorf("details %v, want 2401 seconds", e.Details)
	}
	_, err = w.Register(t.Context(), "Ana", email, "another password") // signing up again is no way around it
	want(t, err, authentication.ErrTooManyCodes)
	w.now = w.now.Add(40 * time.Minute)
	if _, err := w.Resend(t.Context(), r.VerificationToken); err != nil {
		t.Fatalf("after an hour: %v", err)
	}
}

func TestVerifiedEmailIsTaken(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	r := w.register("Ana", email, password)
	if _, err := w.Verify(t.Context(), r.VerificationToken, w.code()); err != nil {
		t.Fatal(err)
	}
	_, err := w.Register(t.Context(), "Eve", " ANA@example.com", "another password")
	want(t, err, authentication.ErrEmailTaken)
	if _, err := w.Login(t.Context(), email, password); err != nil {
		t.Errorf("the owner can't sign in any more: %v", err)
	}
}

func TestSignUpAgainReplacesTheUnfinishedOne(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	stranger := w.register("Eve", email, "eve's password")
	owner := w.register("Ana", email, password)
	w.wantCounts(1, 0, 0, 0)

	_, err := w.Verify(t.Context(), stranger.VerificationToken, w.code())
	want(t, err, authentication.ErrInvalidVerificationToken)
	_, err = w.Resend(t.Context(), stranger.VerificationToken)
	want(t, err, authentication.ErrInvalidVerificationToken)

	s, err := w.Verify(t.Context(), owner.VerificationToken, w.code())
	if err != nil || s.Name != "Ana" {
		t.Fatalf("%+v, %v", s, err)
	}
	_, err = w.Login(t.Context(), email, "eve's password")
	want(t, err, authentication.ErrInvalidCredentials)
}

func TestTokensOfOtherKindsAreRefused(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	r := w.register("Ana", email, password)
	s, err := w.Verify(t.Context(), r.VerificationToken, w.code())
	if err != nil {
		t.Fatal(err)
	}
	for _, token := range []string{"", "x", s.AccessToken, s.RefreshToken} {
		_, err := w.Verify(t.Context(), token, "123456")
		want(t, err, authentication.ErrInvalidVerificationToken)
	}
}

func TestConfirmTwiceAtOnceMakesOneAccount(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	r := w.register("Ana", email, password)
	code := w.code()
	errs := make([]error, 5)
	var wg sync.WaitGroup
	for i := range errs {
		wg.Go(func() { _, errs[i] = w.Verify(t.Context(), r.VerificationToken, code) })
	}
	wg.Wait()
	ok := 0
	for _, err := range errs {
		if err == nil {
			ok++
		} else {
			want(t, err, authentication.ErrEmailTaken)
		}
	}
	if ok != 1 {
		t.Errorf("%d succeeded, want 1", ok)
	}
	w.wantCounts(1, 1, 1, 1)
}

func TestSignUpTwiceAtOnceMakesOneUser(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	var wg sync.WaitGroup
	for range 4 {
		wg.Go(func() {
			if _, err := w.Register(t.Context(), "Ana", email, password); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	w.wantCounts(1, 0, 0, 0)
}

func TestFailedConfirmLeavesNothingBehind(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	r := w.register("Ana", email, password)
	if err := w.db.Exec("ALTER TABLE refresh_tokens RENAME TO gone").Error; err != nil {
		t.Fatal(err)
	}
	if _, err := w.Verify(t.Context(), r.VerificationToken, w.code()); err == nil {
		t.Fatal("confirmed without a session")
	}
	w.db.Exec("ALTER TABLE gone RENAME TO refresh_tokens")
	w.wantCounts(1, 0, 0, 0)
	if _, err := w.Verify(t.Context(), r.VerificationToken, w.code()); err != nil {
		t.Errorf("the same code should still work: %v", err)
	}
}

func TestEmailNotSent(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	w.fail = errors.New("brevo: HTTP 503")
	r := w.register("Ana", email, password)
	if r.Sent || r.VerificationToken == "" {
		t.Fatalf("%+v", r)
	}
	if log := w.log.String(); !strings.Contains(log, "HTTP 503") || strings.Contains(log, email) || sixDigits.MatchString(regexp.MustCompile(`"(time|user_id)":"[^"]*"`).ReplaceAllString(log, "")) {
		t.Errorf("log must hold the cause, but no address or code: %s", log)
	}
	w.fail = nil
	if d, err := w.Resend(t.Context(), r.VerificationToken); err != nil || !d.Sent {
		t.Fatalf("%+v, %v", d, err)
	}
	if _, err := w.Verify(t.Context(), r.VerificationToken, w.code()); err != nil {
		t.Fatal(err)
	}
}
