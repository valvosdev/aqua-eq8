package authentication

import "time"

// SetNow replaces the clock in tests.
func (s *AuthServiceImpl) SetNow(now func() time.Time) { s.now = now }
