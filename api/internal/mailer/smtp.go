package mailer

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"
	"github.com/wneessen/go-mail"
)

// smtp sends through any mail server.
type smtp struct {
	host                    string
	from, fromName, replyTo string
	options                 []mail.Option
}

func newSMTP(cfg *config.Config) *smtp {
	m := cfg.Mail
	options := []mail.Option{mail.WithPort(m.SMTPPort), mail.WithTimeout(5 * time.Second)}
	switch m.SMTPTLS {
	case "tls":
		options = append(options, mail.WithSSL())
	case "none":
		options = append(options, mail.WithTLSPolicy(mail.NoTLS))
	default:
		options = append(options, mail.WithTLSPolicy(mail.TLSMandatory))
	}
	if m.SMTPUsername != "" {
		options = append(options, mail.WithSMTPAuth(mail.SMTPAuthAutoDiscover),
			mail.WithUsername(m.SMTPUsername), mail.WithPassword(m.SMTPPassword))
	}
	return &smtp{host: m.SMTPHost, from: m.From, fromName: m.FromName, replyTo: m.ReplyTo, options: options}
}

func (s *smtp) Send(ctx context.Context, m Message) error {
	msg := mail.NewMsg()
	if err := msg.FromFormat(s.fromName, s.from); err != nil {
		return fmt.Errorf("smtp: AQUA_MAIL_FROM is not an address: %w", errPermanent)
	}
	if s.replyTo != "" {
		if err := msg.ReplyTo(s.replyTo); err != nil {
			return fmt.Errorf("smtp: AQUA_MAIL_REPLY_TO is not an address: %w", errPermanent)
		}
	}
	if err := msg.To(m.To); err != nil {
		return fmt.Errorf("smtp: the recipient is not an address: %w", errPermanent)
	}
	// The library's own id would contain this machine's name.
	msg.SetMessageIDWithValue(rand.Text() + s.from[strings.LastIndex(s.from, "@"):])
	msg.SetDate()
	msg.Subject(m.Subject)
	msg.SetBodyString(mail.TypeTextPlain, m.Text)
	msg.AddAlternativeString(mail.TypeTextHTML, m.HTML)

	client, err := mail.NewClient(s.host, s.options...)
	if err != nil {
		return fmt.Errorf("smtp: settings: %w: %w", err, errPermanent)
	}
	err = client.DialAndSendWithContext(ctx, msg)
	var refused *mail.SendError
	if errors.As(err, &refused) {
		// Its own text lists the recipients.
		short := fmt.Errorf("smtp: %s, server answered %d", refused.Reason, refused.ErrorCode())
		if refused.IsTemp() {
			return short
		}
		return fmt.Errorf("%w: %w", short, errPermanent)
	}
	if err != nil {
		return fmt.Errorf("smtp: %w", err)
	}
	return nil
}
