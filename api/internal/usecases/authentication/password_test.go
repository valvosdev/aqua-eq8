package authentication_test

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/valvosdev/aqua-eq8/api/internal/storage/postgres"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/authentication"
)

const newPassword = "battery staple"

// forgot asks for a code, waits for the background work, and returns how many emails it sent.
func (w *world) forgot(address string) int {
	w.t.Helper()
	before := len(w.mail)
	if ttl := w.ForgotPassword(w.t.Context(), address); ttl != 10*time.Minute {
		w.t.Errorf("a code works for %v", ttl)
	}
	want(w.t, w.Close(w.t.Context()), nil)
	return len(w.mail) - before
}

func (w *world) resetToken() string {
	w.t.Helper()
	r, err := w.VerifyResetCode(w.t.Context(), email, w.code())
	if err != nil {
		w.t.Fatal(err)
	}
	return r.Token
}

func TestResetPassword(t *testing.T) {
	t.Parallel()
	w, old := signedUp(t)
	w.fails(4)
	want(t, w.login("wrong password"), authentication.ErrAccountLocked)

	if n := w.forgot(" ANA@example.com "); n != 1 {
		t.Fatalf("%d emails, want 1", n)
	}
	want(t, w.check(old), nil) // asking disturbs nobody
	token := w.resetToken()    // the lock doesn't matter here
	for _, bad := range []struct {
		password string
		err      error
	}{{"short", authentication.ErrPasswordTooShort}, {email, authentication.ErrPasswordIsEmail}} {
		_, err := w.ResetPassword(t.Context(), token, bad.password)
		want(t, err, bad.err)
	}

	s, err := w.ResetPassword(t.Context(), token, newPassword)
	want(t, err, nil)
	want(t, w.Close(t.Context()), nil)
	if s.Profile != old.Profile {
		t.Errorf("%+v", s)
	}
	last := w.mail[len(w.mail)-1]
	if last.To != email || !strings.Contains(last.Subject, "was changed") || strings.Contains(last.Text+last.HTML, newPassword) {
		t.Errorf("last email: %+v", last)
	}
	want(t, w.check(s), nil)
	want(t, w.check(old), authentication.ErrInvalidSession)
	_, err = w.Refresh(t.Context(), old.RefreshToken)
	want(t, err, authentication.ErrInvalidSession)
	want(t, w.login(password), authentication.ErrInvalidCredentials)
	want(t, w.login(newPassword), nil)

	_, err = w.ResetPassword(t.Context(), token, "yet another one")
	want(t, err, authentication.ErrInvalidResetToken)
	_, err = w.VerifyResetCode(t.Context(), email, sixDigits.FindString(w.mail[len(w.mail)-2].Text))
	want(t, err, authentication.ErrInvalidCode)
}

func TestForgotPasswordRevealsNothing(t *testing.T) {
	t.Parallel()
	w, _ := signedUp(t)
	for _, address := range []string{"nobody@example.com", "not an address", ""} {
		if n := w.forgot(address); n != 0 {
			t.Errorf("%q: %d emails", address, n)
		}
		_, err := w.VerifyResetCode(t.Context(), address, "123456")
		want(t, err, authentication.ErrInvalidCode)
	}
	for range 4 { // the fifth code of the hour: the first one confirmed the email
		if n := w.forgot(email); n != 1 {
			t.Fatalf("%d emails, want 1", n)
		}
	}
	if n := w.forgot(email); n != 0 {
		t.Error("a sixth code was sent")
	}
	for range 7 { // never "too many tries", because only a real user can have those
		_, err := w.VerifyResetCode(t.Context(), email, w.wrongCode())
		want(t, err, authentication.ErrInvalidCode)
	}
	_, err := w.VerifyResetCode(t.Context(), email, w.code())
	want(t, err, authentication.ErrInvalidCode) // void after five wrong tries

	w.db.Exec("UPDATE users SET status = 'BLOCKED', code_sends = 0")
	if n := w.forgot(email); n != 0 {
		t.Error("a blocked user got a code")
	}
	if log := w.log.String(); strings.Contains(log, "@example.com") || strings.Contains(log, `"level":"ERROR"`) {
		t.Errorf("log: %s", log)
	}
}

func TestForgotPasswordDoesNotWaitForTheEmail(t *testing.T) {
	t.Parallel()
	w, _ := signedUp(t)
	w.mu.Lock() // the mail server hangs
	ctx, hangUp := context.WithCancel(t.Context())
	w.ForgotPassword(ctx, email)
	hangUp() // and the browser is closed
	short, cancel := context.WithTimeout(t.Context(), 50*time.Millisecond)
	defer cancel()
	want(t, w.Close(short), context.DeadlineExceeded)
	w.mu.Unlock()
	want(t, w.Close(t.Context()), nil)
	if len(w.mail) != 2 {
		t.Errorf("%d emails, want 2", len(w.mail))
	}
}

func TestResetTakesTooLong(t *testing.T) {
	t.Parallel()
	w, _ := signedUp(t)
	w.forgot(email)
	w.now = w.now.Add(10 * time.Minute)
	_, err := w.VerifyResetCode(t.Context(), email, w.code())
	want(t, err, authentication.ErrInvalidCode)

	w.forgot(email)
	token := w.resetToken()
	w.now = w.now.Add(10*time.Minute + time.Second)
	_, err = w.ResetPassword(t.Context(), token, newPassword)
	want(t, err, authentication.ErrInvalidResetToken)
	want(t, w.login(password), nil)
}

func TestResetConfirmsAnUnfinishedSignUp(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	r := w.register("Ana", email, password)
	w.forgot(email)
	_, err := w.Verify(t.Context(), r.VerificationToken, w.code())
	want(t, err, authentication.ErrInvalidCode) // a reset code doesn't confirm a sign-up
	s, err := w.ResetPassword(t.Context(), w.resetToken(), newPassword)
	want(t, err, nil)
	want(t, w.check(s), nil)
	w.wantCounts(1, 1, 1, 1)
	want(t, w.login(newPassword), nil)
}

func TestCodesAndTokensWorkOnlyForTheirPurpose(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	r := w.register("Ana", email, password)
	_, err := w.VerifyResetCode(t.Context(), email, w.code())
	want(t, err, authentication.ErrInvalidCode)
	for _, token := range []string{"", "x", r.VerificationToken} {
		_, err := w.ResetPassword(t.Context(), token, newPassword)
		want(t, err, authentication.ErrInvalidResetToken)
	}
	w.forgot(email)
	_, err = w.Verify(t.Context(), w.resetToken(), "123456")
	want(t, err, authentication.ErrInvalidVerificationToken)
}

func TestResetTwiceAtOnce(t *testing.T) {
	t.Parallel()
	w, _ := signedUp(t)
	w.forgot(email)
	token := w.resetToken()
	errs := make([]error, 4)
	var wg sync.WaitGroup
	for i := range errs {
		wg.Go(func() { _, errs[i] = w.ResetPassword(t.Context(), token, newPassword) })
	}
	wg.Wait()
	ok := 0
	for _, err := range errs {
		if err == nil {
			ok++
		} else {
			want(t, err, authentication.ErrInvalidResetToken)
		}
	}
	if ok != 1 {
		t.Errorf("%d resets worked, want 1", ok)
	}
	want(t, w.Close(t.Context()), nil)
}

// A reset locks the user and then ends the sessions; a refresh locks its session and then adds a token for the user. The
// refresh must get through while the user is locked, or each would wait for the other.
func TestRefreshWhileTheUserIsLocked(t *testing.T) {
	t.Parallel()
	w, s := signedUp(t)
	err := postgres.NewAuthenticationStore(w.db).InTx(t.Context(), func(tx authentication.Store) error {
		if _, err := tx.LockUserByID(t.Context(), s.UserID); err != nil {
			return err
		}
		ctx, cancel := context.WithTimeout(t.Context(), 3*time.Second)
		defer cancel()
		_, err := w.Refresh(ctx, s.RefreshToken)
		return err
	})
	want(t, err, nil)
}

// Both touch the same user and session. Whoever comes first, neither may fail for the other, and no old session survives.
func TestRefreshDuringAReset(t *testing.T) {
	t.Parallel()
	w, s := signedUp(t)
	for i := range 8 {
		w.db.Exec("UPDATE users SET code_sends = 0")
		w.forgot(email)
		token := w.resetToken()
		var (
			next  *authentication.Session
			fresh *authentication.Session
			err   error
			wg    sync.WaitGroup
		)
		wg.Go(func() {
			var refreshErr error
			next, refreshErr = w.Refresh(t.Context(), s.RefreshToken)
			if refreshErr != nil && !errors.Is(refreshErr, authentication.ErrInvalidSession) {
				t.Errorf("refresh: %v", refreshErr)
			}
		})
		wg.Go(func() { fresh, err = w.ResetPassword(t.Context(), token, newPassword) })
		wg.Wait()
		if err != nil {
			t.Fatalf("reset %d: %v", i, err)
		}
		if next != nil {
			_, err := w.Refresh(t.Context(), next.RefreshToken)
			want(t, err, authentication.ErrInvalidSession)
		}
		want(t, w.check(fresh), nil)
		want(t, w.Close(t.Context()), nil)
		s = fresh
	}
}
