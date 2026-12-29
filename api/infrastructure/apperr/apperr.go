// Package apperr is the error every layer uses to say what the caller did wrong or what went wrong. The HTTP layer
// turns it into the documented body: {"error": message, "code": code, ...details}.
package apperr

import "fmt"

// Kind is the class of an error. The HTTP layer maps it to a status.
type Kind int

const (
	Internal Kind = iota
	Validation
	Unauthorized
	Forbidden
	NotFound
	Conflict
	Locked
	TooManyRequests
	Unavailable
)

// Error is an error meant for the caller. Message and Code are sent to the client; Cause is only logged.
type Error struct {
	Kind    Kind
	Code    string // stable, the apps act on it: "invalid_credentials"
	Message string // for people, may change
	Details map[string]any
	Cause   error
}

func New(kind Kind, code, message string) *Error {
	return &Error{Kind: kind, Code: code, Message: message}
}

func (e *Error) Error() string {
	if e.Cause != nil {
		return fmt.Sprintf("%s: %v", e.Code, e.Cause)
	}
	return e.Code
}

func (e *Error) Unwrap() error { return e.Cause }

// Is matches copies made by With and Wrap against the value they came from.
func (e *Error) Is(target error) bool {
	t, ok := target.(*Error)
	return ok && t.Kind == e.Kind && t.Code == e.Code
}

// With returns a copy carrying extra fields for the body, such as retry_after_seconds.
func (e *Error) With(details map[string]any) *Error {
	c := *e
	c.Details = details
	return &c
}

// Wrap returns a copy carrying the cause, for the log.
func (e *Error) Wrap(cause error) *Error {
	c := *e
	c.Cause = cause
	return &c
}
