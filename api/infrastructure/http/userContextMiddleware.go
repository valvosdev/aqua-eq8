package http

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/labstack/echo/v5"
)

// SessionChecker says whether the session of an access token is still running.
type SessionChecker interface {
	CheckSession(ctx context.Context, userID, sessionID uuid.UUID, issuedAt time.Time) error
}

// ContextSetterMiddleware puts who is signed in into the request's context. An access token lives on after its session
// has ended, so that is checked for every request.
func ContextSetterMiddleware(sessions SessionChecker) echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c *echo.Context) error {
			// 1. Extract the token stored by echojwt (default key is "user")
			token, ok := c.Get("user").(*jwt.Token)
			if !ok || token == nil {
				return echo.NewHTTPError(http.StatusUnauthorized, "Missing or invalid token data")
			}

			// 2. Extract claims as map
			var claims JwtClaims
			claimsBytes, err := json.Marshal(token.Claims)
			if err != nil {
				return echo.NewHTTPError(http.StatusUnauthorized, "Invalid token claims structure")
			}

			if err := json.Unmarshal(claimsBytes, &claims); err != nil {
				return echo.NewHTTPError(http.StatusUnauthorized, "Failed to parse token claims")
			}

			if claims.IssuedAt == nil {
				return echo.NewHTTPError(http.StatusUnauthorized, "Missing issue time")
			}
			if err := sessions.CheckSession(c.Request().Context(), claims.UserID, claims.SessionID, claims.IssuedAt.Time); err != nil {
				return err
			}

			// 3. Populate your domain Metadata struct cleanly using pure type-safe data
			meta := UserMetadata{
				UserID:    claims.UserID,
				AccountID: claims.AccountID,
				SessionID: claims.SessionID,
				IssuedAt:  claims.IssuedAt.Time,
				Roles:     claims.Roles,
				Extra: map[string]any{
					"name": claims.Name,
				},
			}

			// 4. Inject into standard Go context and pass to the next handler
			ctx := c.Request().Context()
			newCtx := ContextWithUserMetadata(ctx, meta)
			c.SetRequest(c.Request().WithContext(newCtx))

			return next(c)
		}
	}
}
