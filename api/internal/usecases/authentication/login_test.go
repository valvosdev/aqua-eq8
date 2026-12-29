package authentication_test

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/apperr"
	khttp "github.com/valvosdev/aqua-eq8/api/infrastructure/http"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/authentication"
)

// signedUp is a world with a confirmed user.
func signedUp(t *testing.T) (*world, *authentication.Session) {
	t.Helper()
	w := newWorld(t)
	r := w.register("Ana", email, password)
	s, err := w.Verify(t.Context(), r.VerificationToken, w.code())
	if err != nil {
		t.Fatal(err)
	}
	return w, s
}

func (w *world) login(password string) error {
	_, err := w.Login(w.t.Context(), email, password)
	return err
}

func (w *world) fails(times int) {
	w.t.Helper()
	for range times {
		want(w.t, w.login("wrong password"), authentication.ErrInvalidCredentials)
	}
}

func wantDetail(t *testing.T, err error, name string, value any) {
	t.Helper()
	var e *apperr.Error
	if !errors.As(err, &e) || e.Details[name] != value {
		t.Errorf("%v: details %v, want %s %v", err, e.Details, name, value)
	}
}

func (w *world) check(s *authentication.Session) error {
	w.t.Helper()
	var c khttp.JwtClaims
	if _, _, err := jwt.NewParser().ParseUnverified(s.AccessToken, &c); err != nil {
		w.t.Fatal(err)
	}
	return w.CheckSession(w.t.Context(), c.UserID, c.SessionID, c.IssuedAt.Time)
}

func TestLockAfterFiveWrongPasswords(t *testing.T) {
	t.Parallel()
	w, _ := signedUp(t)
	w.fails(4)
	err := w.login("wrong password")
	want(t, err, authentication.ErrAccountLocked)
	wantDetail(t, err, "retry_after_seconds", 900)

	w.now = w.now.Add(5 * time.Minute)
	err = w.login(password) // the right one doesn't help, and nothing extends the lock
	want(t, err, authentication.ErrAccountLocked)
	want(t, w.login("wrong password"), authentication.ErrAccountLocked)
	w.now = w.now.Add(10*time.Minute - time.Second)
	err = w.login(password)
	want(t, err, authentication.ErrAccountLocked)
	wantDetail(t, err, "retry_after_seconds", 1)

	w.now = w.now.Add(time.Second)
	w.fails(4) // five new tries
	want(t, w.login("wrong password"), authentication.ErrAccountLocked)
	w.now = w.now.Add(15 * time.Minute)
	want(t, w.login(password), nil)
}

func TestSuccessResetsTheCount(t *testing.T) {
	t.Parallel()
	w, _ := signedUp(t)
	for range 3 {
		w.fails(4)
		want(t, w.login(password), nil)
	}
}

func TestUnknownEmailLooksLikeAWrongPassword(t *testing.T) {
	t.Parallel()
	w, _ := signedUp(t)
	for _, address := range []string{"nobody@example.com", "not an address", ""} {
		_, err := w.Login(t.Context(), address, password)
		want(t, err, authentication.ErrInvalidCredentials)
	}
	// The same work is done for both. The median of a few, with a wide margin: this only catches a skipped check.
	took := func(address string) time.Duration {
		best := time.Hour
		for range 3 {
			start := time.Now()
			_, _ = w.Login(t.Context(), address, "wrong password")
			best = min(best, time.Since(start))
		}
		return best
	}
	if unknown, known := took("nobody@example.com"), took(email); unknown < known/4 {
		t.Errorf("unknown email answered in %v, a known one in %v", unknown, known)
	}
}

func TestParallelWrongPasswordsAllCount(t *testing.T) {
	t.Parallel()
	w, _ := signedUp(t)
	w.fails(1)
	var (
		wg     sync.WaitGroup
		mu     sync.Mutex
		wrong  int
		locked int
	)
	for range 12 {
		wg.Go(func() {
			err := w.login("wrong password")
			mu.Lock()
			defer mu.Unlock()
			switch {
			case errors.Is(err, authentication.ErrInvalidCredentials):
				wrong++
			case errors.Is(err, authentication.ErrAccountLocked):
				locked++
			default:
				t.Error(err)
			}
		})
	}
	wg.Wait()
	if wrong != 3 || locked != 9 {
		t.Errorf("%d wrong and %d locked, want 3 and 9", wrong, locked)
	}
	want(t, w.login(password), authentication.ErrAccountLocked)
}

func TestLoginBeforeConfirmingTheEmail(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	w.register("Ana", email, password)
	w.fails(1)
	if len(w.mail) != 1 {
		t.Fatal("a wrong password sent an email")
	}
	err := w.login(password)
	want(t, err, authentication.ErrEmailUnverified)
	wantDetail(t, err, "code_sent", true)
	var e *apperr.Error
	errors.As(err, &e)
	token, _ := e.Details["verification_token"].(string)
	if len(w.mail) != 2 {
		t.Fatalf("%d emails, want 2", len(w.mail))
	}
	for range 3 { // up to five codes in the hour
		want(t, w.login(password), authentication.ErrEmailUnverified)
	}
	err = w.login(password)
	want(t, err, authentication.ErrEmailUnverified)
	wantDetail(t, err, "code_sent", false)
	wantDetail(t, err, "retry_after_seconds", 3601)
	if _, err := w.Verify(t.Context(), token, w.code()); err != nil {
		t.Fatal(err)
	}
	want(t, w.login(password), nil)
}

func TestBlockedUser(t *testing.T) {
	t.Parallel()
	w, s := signedUp(t)
	w.db.Exec("UPDATE users SET status = 'BLOCKED'")
	w.fails(1) // only the right password reveals it
	want(t, w.login(password), authentication.ErrUserDisabled)
	want(t, w.check(s), authentication.ErrInvalidSession)
	_, err := w.Refresh(t.Context(), s.RefreshToken)
	want(t, err, authentication.ErrInvalidSession)
}

func TestRefreshReplacesTheToken(t *testing.T) {
	t.Parallel()
	w, s := signedUp(t)
	for range 3 { // each one lasts 30 days from its last use
		w.now = w.now.Add(29 * 24 * time.Hour)
		next, err := w.Refresh(t.Context(), s.RefreshToken)
		if err != nil {
			t.Fatal(err)
		}
		if next.RefreshToken == s.RefreshToken || next.Profile != s.Profile {
			t.Errorf("%+v", next)
		}
		s = next
	}
	want(t, w.check(s), nil)
	if n := w.count("refresh_tokens"); n != 3 { // of four: the first expired more than 30 days ago
		t.Errorf("%d refresh tokens kept, want 3", n)
	}
	w.now = w.now.Add(30 * 24 * time.Hour)
	_, err := w.Refresh(t.Context(), s.RefreshToken)
	want(t, err, authentication.ErrInvalidSession)
	for _, token := range []string{"", "x", s.AccessToken} {
		_, err := w.Refresh(t.Context(), token)
		want(t, err, authentication.ErrInvalidSession)
	}
}

func TestReusedRefreshTokenEndsOnlyThatSession(t *testing.T) {
	t.Parallel()
	w, s := signedUp(t)
	other, err := w.Login(t.Context(), email, password)
	if err != nil {
		t.Fatal(err)
	}
	next, err := w.Refresh(t.Context(), s.RefreshToken)
	if err != nil {
		t.Fatal(err)
	}
	w.now = w.now.Add(9 * time.Second)
	_, err = w.Refresh(t.Context(), s.RefreshToken)
	want(t, err, authentication.ErrRefreshConflict)
	want(t, w.check(next), nil)

	w.now = w.now.Add(time.Second)
	_, err = w.Refresh(t.Context(), s.RefreshToken)
	want(t, err, authentication.ErrInvalidSession)
	want(t, w.check(next), authentication.ErrInvalidSession)
	_, err = w.Refresh(t.Context(), next.RefreshToken)
	want(t, err, authentication.ErrInvalidSession)
	if log := w.log.String(); !strings.Contains(log, "used twice") || strings.Contains(log, s.RefreshToken) {
		t.Errorf("log: %s", log)
	}
	want(t, w.check(other), nil)
	_, err = w.Refresh(t.Context(), other.RefreshToken)
	want(t, err, nil)
}

func TestTwoRefreshesAtOnce(t *testing.T) {
	t.Parallel()
	w, s := signedUp(t)
	results := make([]*authentication.Session, 6)
	errs := make([]error, len(results))
	var wg sync.WaitGroup
	for i := range results {
		wg.Go(func() { results[i], errs[i] = w.Refresh(t.Context(), s.RefreshToken) })
	}
	wg.Wait()
	var won *authentication.Session
	for i, err := range errs {
		if err == nil {
			if won != nil {
				t.Error("two refreshes succeeded")
			}
			won = results[i]
		} else {
			want(t, err, authentication.ErrRefreshConflict)
		}
	}
	if won == nil {
		t.Fatal("none succeeded")
	}
	if _, err := w.Refresh(t.Context(), won.RefreshToken); err != nil {
		t.Errorf("the session didn't survive: %v", err)
	}
}

func TestLogoutEndsOneSession(t *testing.T) {
	t.Parallel()
	w, s := signedUp(t)
	other, err := w.Login(t.Context(), email, password)
	if err != nil {
		t.Fatal(err)
	}
	want(t, w.Logout(t.Context(), s.RefreshToken), nil)
	want(t, w.Logout(t.Context(), s.RefreshToken), nil)
	want(t, w.Logout(t.Context(), "unknown"), nil)
	want(t, w.check(s), authentication.ErrInvalidSession)
	_, err = w.Refresh(t.Context(), s.RefreshToken)
	want(t, err, authentication.ErrInvalidSession)
	want(t, w.check(other), nil)
}

func TestLogoutDuringARefresh(t *testing.T) {
	t.Parallel()
	w, s := signedUp(t)
	for range 10 {
		var (
			next *authentication.Session
			wg   sync.WaitGroup
		)
		wg.Go(func() { next, _ = w.Refresh(t.Context(), s.RefreshToken) })
		wg.Go(func() { want(t, w.Logout(context.Background(), s.RefreshToken), nil) })
		wg.Wait()
		if next != nil { // the refresh came first: its new token must be dead too
			_, err := w.Refresh(t.Context(), next.RefreshToken)
			want(t, err, authentication.ErrInvalidSession)
		}
		var err error
		if s, err = w.Login(t.Context(), email, password); err != nil {
			t.Fatal(err)
		}
	}
}

func TestTokensFromBeforeSessionsWereRevoked(t *testing.T) {
	t.Parallel()
	w, old := signedUp(t)
	w.now = w.now.Add(time.Minute)
	w.db.Exec("UPDATE users SET sessions_revoked_at = ?", w.now.Add(300*time.Millisecond))
	want(t, w.check(old), authentication.ErrInvalidSession)
	fresh, err := w.Login(t.Context(), email, password) // in the same second
	if err != nil {
		t.Fatal(err)
	}
	want(t, w.check(fresh), nil)
}

func TestMe(t *testing.T) {
	t.Parallel()
	w, s := signedUp(t)
	p, err := w.Me(t.Context(), s.UserID)
	if err != nil || *p != s.Profile {
		t.Errorf("%+v, %v", p, err)
	}
}
