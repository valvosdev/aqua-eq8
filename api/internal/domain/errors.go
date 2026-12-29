package domain

import "errors"

// ErrNotFound is what storage returns when no row matches.
var ErrNotFound = errors.New("not found")
