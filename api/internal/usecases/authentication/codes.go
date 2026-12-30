package authentication

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"math/big"
	"strings"
	"time"

	"github.com/valvosdev/aqua-eq8/api/internal/domain/user"
)

// purposeVerify marks a code that confirms an email. A code works only for the purpose it was made for.
const purposeVerify = "verify"

// purposeReset marks a code that allows choosing a new password.
const purposeReset = "reset"

// sendWindow is the period AQUA_AUTH_MAX_CODE_SENDS counts over.
const sendWindow = time.Hour

// newCode puts a fresh code on u, replacing any earlier one, and returns the digits. The caller saves u.
func (s *AuthServiceImpl) newCode(u *user.User, purpose string) (string, error) {
	now := s.now()
	if u.CodeSendsWindowStart == nil || now.Sub(*u.CodeSendsWindowStart) >= sendWindow {
		u.CodeSendsWindowStart, u.CodeSends = &now, 0
	}
	if u.CodeSends >= s.cfg.Auth.MaxCodeSends {
		wait := u.CodeSendsWindowStart.Add(sendWindow).Sub(now)
		return "", ErrTooManyCodes.With(map[string]any{"retry_after_seconds": int(wait/time.Second) + 1})
	}
	n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		return "", fmt.Errorf("make a code: %w", err)
	}
	code := fmt.Sprintf("%06d", n.Int64())
	expires := now.Add(s.cfg.Auth.CodeTTL)
	u.CodeHash, u.CodePurpose, u.CodeExpiresAt = s.codeHash(u, purpose, code), purpose, &expires
	u.CodeAttempts = 0
	u.CodeSends++
	return code, nil
}

// useCode checks a code. A match spends it, and a wrong one is counted, so the caller saves u in both cases.
func (s *AuthServiceImpl) useCode(u *user.User, purpose, code string) error {
	if u.CodeHash == "" || u.CodePurpose != purpose {
		return ErrInvalidCode
	}
	if u.CodeAttempts >= s.cfg.Auth.MaxCodeAttempts {
		return ErrCodeAttemptsExceeded
	}
	if u.CodeExpiresAt == nil || !s.now().Before(*u.CodeExpiresAt) {
		return ErrInvalidCode
	}
	if !hmac.Equal([]byte(s.codeHash(u, purpose, strings.TrimSpace(code))), []byte(u.CodeHash)) {
		u.CodeAttempts++
		if u.CodeAttempts >= s.cfg.Auth.MaxCodeAttempts {
			return ErrCodeAttemptsExceeded
		}
		return ErrInvalidCode
	}
	u.ClearCode()
	return nil
}

// codeHash is how a code is stored. A plain hash of six digits can be reversed by trying them all; this needs our key.
func (s *AuthServiceImpl) codeHash(u *user.User, purpose, code string) string {
	mac := hmac.New(sha256.New, s.codeKey)
	mac.Write([]byte(purpose + "|" + u.ID.String() + "|" + code))
	return hex.EncodeToString(mac.Sum(nil))
}
