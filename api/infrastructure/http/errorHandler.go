package http

import (
	"errors"
	"net/http"

	"github.com/labstack/echo/v5"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/apperr"
)

var kindStatus = map[apperr.Kind]int{
	apperr.Internal:        http.StatusInternalServerError,
	apperr.Validation:      http.StatusBadRequest,
	apperr.Unauthorized:    http.StatusUnauthorized,
	apperr.Forbidden:       http.StatusForbidden,
	apperr.NotFound:        http.StatusNotFound,
	apperr.Conflict:        http.StatusConflict,
	apperr.Locked:          http.StatusLocked,
	apperr.TooManyRequests: http.StatusTooManyRequests,
	apperr.Unavailable:     http.StatusServiceUnavailable,
}

// What we say for errors that come from Echo and its middleware, which carry only a status.
var statusBody = map[int][2]string{
	http.StatusBadRequest:            {"invalid_request", "The request could not be read."},
	http.StatusUnauthorized:          {"unauthorized", "Sign in to continue."},
	http.StatusForbidden:             {"forbidden", "You don't have access to this."},
	http.StatusNotFound:              {"not_found", "Not found."},
	http.StatusMethodNotAllowed:      {"method_not_allowed", "This address doesn't support that method."},
	http.StatusRequestEntityTooLarge: {"request_too_large", "The request is too large."},
	http.StatusUnsupportedMediaType:  {"unsupported_media_type", "Send the request as JSON."},
	http.StatusTooManyRequests:       {"rate_limited", "Too many requests. Try again later."},
	http.StatusServiceUnavailable:    {"unavailable", "The service is not available. Try again later."},
}

// HTTPErrorHandler turns any error into the documented body. The error itself is logged by RequestLogger; an unexpected
// one reaches the client only as "internal".
func HTTPErrorHandler(c *echo.Context, err error) {
	// RequestLogger calls this before Echo does, so the second call finds the answer already sent.
	if r, _ := echo.UnwrapResponse(c.Response()); r != nil && r.Committed {
		return
	}

	status, body := describeError(err)
	if c.Request().Method == http.MethodHead {
		err = c.NoContent(status)
	} else {
		err = c.JSON(status, body)
	}
	if err != nil {
		c.Logger().ErrorContext(c.Request().Context(), "could not send the error response", "error", err)
	}
}

func describeError(err error) (int, map[string]any) {
	var appErr *apperr.Error
	if errors.As(err, &appErr) && appErr.Kind != apperr.Internal {
		body := make(map[string]any, len(appErr.Details)+2)
		for k, v := range appErr.Details {
			body[k] = v
		}
		body["error"], body["code"] = appErr.Message, appErr.Code
		return kindStatus[appErr.Kind], body
	}

	if status := echo.StatusCode(err); status >= 400 && status != http.StatusInternalServerError {
		text, known := statusBody[status]
		if !known {
			text = [2]string{"request_failed", http.StatusText(status)}
		}
		return status, map[string]any{"error": text[1], "code": text[0]}
	}

	return http.StatusInternalServerError, map[string]any{"error": "Something went wrong. Try again.", "code": "internal"}
}
