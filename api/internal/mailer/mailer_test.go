package mailer

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"
)

func brevoAt(url string) *brevo {
	cfg := &config.Config{}
	cfg.Mail.BrevoURL, cfg.Mail.BrevoAPIKey = url+"/", "the-key"
	cfg.Mail.From, cfg.Mail.FromName, cfg.Mail.ReplyTo = "no-reply@x.dev", "Aqua:eq8", "hello@x.dev"
	return newBrevo(cfg)
}

func TestBrevoRequest(t *testing.T) {
	var got map[string]any
	var key, path string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key, path = r.Header.Get("api-key"), r.Method+" "+r.URL.Path
		_ = json.NewDecoder(r.Body).Decode(&got)
		w.WriteHeader(http.StatusCreated)
		_, _ = io.WriteString(w, `{"messageId":"<1@x>"}`)
	}))
	defer srv.Close()
	if err := brevoAt(srv.URL).Send(t.Context(), Message{"ana@example.com", "S", "T", "<p>H</p>"}); err != nil {
		t.Fatal(err)
	}
	body, _ := json.Marshal(got)
	want := `{"htmlContent":"\u003cp\u003eH\u003c/p\u003e","replyTo":{"email":"hello@x.dev"},"sender":{"email":"no-reply@x.dev","name":"Aqua:eq8"},"subject":"S","textContent":"T","to":[{"email":"ana@example.com"}]}`
	if key != "the-key" || path != "POST /smtp/email" || string(body) != want {
		t.Errorf("%s %s\n%s", key, path, body)
	}
}

func TestBrevoErrors(t *testing.T) {
	for status, permanent := range map[int]bool{400: true, 401: true, 402: true, 429: false, 500: false, 503: false} {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(status)
			_, _ = io.WriteString(w, `{"code":"some_code","message":"ana@example.com is not valid"}`)
		}))
		err := brevoAt(srv.URL).Send(t.Context(), Message{To: "ana@example.com"})
		srv.Close()
		if err == nil || errors.Is(err, errPermanent) != permanent || !strings.Contains(err.Error(), "some_code") || strings.Contains(err.Error(), "ana@") {
			t.Errorf("%d: %v", status, err)
		}
	}
}

type failing struct {
	errs  []error
	calls int
}

func (f *failing) Send(context.Context, Message) error {
	f.calls++
	if f.calls > len(f.errs) {
		return nil
	}
	return f.errs[f.calls-1]
}

func TestRetrying(t *testing.T) {
	passing, refused := errors.New("busy"), errPermanent
	for name, tc := range map[string]struct {
		errs  []error
		calls int
		ok    bool
	}{
		"works":         {nil, 1, true},
		"passing":       {[]error{passing, passing}, 3, true},
		"keeps failing": {[]error{passing, passing, passing, passing}, 3, false},
		"refused":       {[]error{refused}, 1, false},
	} {
		f := &failing{errs: tc.errs}
		err := retrying{f, time.Millisecond}.Send(t.Context(), Message{})
		if f.calls != tc.calls || (err == nil) != tc.ok {
			t.Errorf("%s: %d calls, %v", name, f.calls, err)
		}
	}
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Millisecond)
	defer cancel()
	f := &failing{errs: []error{passing, passing}}
	if err := (retrying{f, time.Hour}).Send(ctx, Message{}); err == nil || f.calls != 1 {
		t.Errorf("past the deadline: %d calls, %v", f.calls, err)
	}
}

func TestCodeEmails(t *testing.T) {
	for name, make := range map[string]func(to, code string, ttl time.Duration) (Message, error){"verify": VerificationCode, "reset": ResetCode} {
		m, err := make("ana@example.com", "012345", 10*time.Minute)
		if err != nil {
			t.Fatal(err)
		}
		for _, body := range []string{m.Text, m.HTML} {
			if !strings.Contains(body, "012345") || !strings.Contains(body, "10 minutes") || strings.Contains(body, "ana@") {
				t.Errorf("%s: code or time missing, or the address repeated: %s", name, body)
			}
		}
		if strings.Contains(m.Subject, "012345") {
			t.Errorf("%s: the code is in the subject, which mail services log", name)
		}
	}
}

func TestPasswordChangedEmail(t *testing.T) {
	m, err := PasswordChanged("ana@example.com")
	if err != nil || m.To != "ana@example.com" {
		t.Fatalf("%+v, %v", m, err)
	}
	for _, body := range []string{m.Text, m.HTML} {
		if !strings.Contains(body, "Wasn't it you?") || strings.Contains(body, "{{") || strings.Contains(body, "no value") {
			t.Errorf("%s", body)
		}
	}
}
