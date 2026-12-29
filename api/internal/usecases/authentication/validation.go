package authentication

import (
	"net/mail"
	"strings"
	"unicode"
	"unicode/utf8"
)

const (
	maxNameLength     = 100
	maxEmailLength    = 254
	minPasswordLength = 8
	maxPasswordBytes  = 72 // bcrypt takes no more
)

// parseName trims a name and refuses one that is empty, too long or holds control characters.
func parseName(raw string) (string, error) {
	name := strings.TrimSpace(raw)
	if name == "" || utf8.RuneCountInString(name) > maxNameLength || strings.ContainsFunc(name, unicode.IsControl) {
		return "", ErrInvalidName
	}
	return name, nil
}

// parseEmail returns the one spelling under which an address is stored: trimmed and lower case.
func parseEmail(raw string) (string, error) {
	email := strings.ToLower(strings.TrimSpace(raw))
	if len(email) > maxEmailLength || strings.ContainsFunc(email, func(r rune) bool { return r > unicode.MaxASCII }) {
		return "", ErrInvalidEmail
	}
	// The parser also accepts "Name <address>"; then the address differs from what was typed.
	parsed, err := mail.ParseAddress(email)
	if err != nil || parsed.Address != email {
		return "", ErrInvalidEmail
	}
	domain := email[strings.LastIndex(email, "@")+1:]
	if !strings.Contains(domain, ".") || strings.Contains(domain, "[") {
		return "", ErrInvalidEmail
	}
	return email, nil
}

// validatePassword is the one password rule: 8 characters to 72 bytes, and not the email. No forced symbols, because
// length does more.
func validatePassword(password, email string) error {
	switch {
	case utf8.RuneCountInString(password) < minPasswordLength:
		return ErrPasswordTooShort
	case len(password) > maxPasswordBytes:
		return ErrPasswordTooLong
	case strings.EqualFold(strings.TrimSpace(password), email):
		return ErrPasswordIsEmail
	}
	return nil
}
