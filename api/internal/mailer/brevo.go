package mailer

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"

	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"
)

// brevo sends through Brevo's HTTP API.
type brevo struct {
	url, apiKey             string
	from, fromName, replyTo string
	http                    *http.Client
}

func newBrevo(cfg *config.Config) *brevo {
	m := cfg.Mail
	return &brevo{
		url: strings.TrimRight(m.BrevoURL, "/") + "/smtp/email", apiKey: m.BrevoAPIKey,
		from: m.From, fromName: m.FromName, replyTo: m.ReplyTo, http: &http.Client{},
	}
}

func (b *brevo) Send(ctx context.Context, m Message) error {
	body := map[string]any{
		"sender":      map[string]string{"email": b.from, "name": b.fromName},
		"to":          []map[string]string{{"email": m.To}},
		"subject":     m.Subject,
		"textContent": m.Text,
		"htmlContent": m.HTML,
	}
	if b.replyTo != "" {
		body["replyTo"] = map[string]string{"email": b.replyTo}
	}
	raw, err := json.Marshal(body)
	if err != nil {
		return fmt.Errorf("brevo: encode: %w: %w", err, errPermanent)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, b.url, bytes.NewReader(raw))
	if err != nil {
		return fmt.Errorf("brevo: AQUA_BREVO_URL is not usable: %w", errPermanent)
	}
	req.Header.Set("api-key", b.apiKey)
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Content-Type", "application/json")

	res, err := b.http.Do(req)
	if err != nil {
		var ue *url.Error
		if errors.As(err, &ue) {
			err = ue.Err
		}
		return fmt.Errorf("brevo: %w", err)
	}
	defer func() { _ = res.Body.Close() }()
	payload, _ := io.ReadAll(io.LimitReader(res.Body, 64<<10))
	if res.StatusCode >= 200 && res.StatusCode < 300 {
		return nil
	}

	// Status and code only: Brevo's message can repeat the recipient's address.
	var failed struct {
		Code string `json:"code"`
	}
	_ = json.Unmarshal(payload, &failed)
	err = fmt.Errorf("brevo: HTTP %d %s", res.StatusCode, failed.Code)
	if res.StatusCode < 500 && res.StatusCode != http.StatusTooManyRequests {
		return fmt.Errorf("%w: %w", err, errPermanent)
	}
	return err
}
