package http

import (
	"regexp"

	"github.com/google/uuid"
	"github.com/labstack/echo/v5"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/logging"
)

const CorrelationIDHeader = "X-Correlation-ID"

// A client may send its own id, but only a short plain one: it ends up in our logs.
var validCorrelationID = regexp.MustCompile(`^[A-Za-z0-9._-]{1,64}$`)

// CorrelationID gives every request an id, puts it in the context for the logs, and returns it in the response.
func CorrelationID() echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c *echo.Context) error {
			id := c.Request().Header.Get(CorrelationIDHeader)
			if !validCorrelationID.MatchString(id) {
				id = uuid.NewString()
			}
			c.SetRequest(c.Request().WithContext(logging.WithCorrelationID(c.Request().Context(), id)))
			c.Response().Header().Set(CorrelationIDHeader, id)
			return next(c)
		}
	}
}
