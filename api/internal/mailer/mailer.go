// Package mailer sends the API's emails through Brevo, any SMTP server, or the log. The texts live here, so every
// transport sends the same email.
package mailer

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"
)

// Message is one email to one person.
type Message struct {
	To      string
	Subject string
	Text    string
	HTML    string
}

// Mailer sends a message, or says why not. Its errors never contain the recipient's address: they go to the log.
type Mailer interface {
	Send(ctx context.Context, m Message) error
}

// errPermanent marks a refusal that trying again can't fix.
var errPermanent = errors.New("refused")

// New returns the transport chosen by AQUA_MAIL_TRANSPORT.
func New(cfg *config.Config, logger *slog.Logger) (Mailer, error) {
	switch cfg.Mail.Transport {
	case "brevo":
		return retrying{newBrevo(cfg), retryPause}, nil
	case "smtp":
		return retrying{newSMTP(cfg), retryPause}, nil
	case "console":
		return console{logger}, nil
	}
	return nil, fmt.Errorf("unknown mail transport")
}

const (
	maxTries   = 3
	retryPause = 300 * time.Millisecond
)

// retrying tries again after a passing failure, for as long as the caller's deadline allows.
type retrying struct {
	next  Mailer
	pause time.Duration
}

func (r retrying) Send(ctx context.Context, m Message) error {
	for try := 1; ; try++ {
		err := r.next.Send(ctx, m)
		if err == nil || errors.Is(err, errPermanent) || try == maxTries {
			return err
		}
		select {
		case <-ctx.Done():
			return err
		case <-time.After(r.pause * time.Duration(try)):
		}
	}
}

// console writes the email to the log instead of sending it: the one place where a code and an address may be logged.
type console struct{ logger *slog.Logger }

func (c console) Send(ctx context.Context, m Message) error {
	c.logger.InfoContext(ctx, "email not sent, console transport", "to", m.To, "subject", m.Subject, "text", m.Text)
	return nil
}
