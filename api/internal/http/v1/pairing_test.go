package v1_test

import (
	"context"
	"encoding/json"
	"io"
	nhttp "net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/labstack/echo/v5"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"
	khttp "github.com/valvosdev/aqua-eq8/api/infrastructure/http"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/logging"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/token"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
	"github.com/valvosdev/aqua-eq8/api/internal/health"
	"github.com/valvosdev/aqua-eq8/api/internal/http"
	v1 "github.com/valvosdev/aqua-eq8/api/internal/http/v1"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/pairing"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
)

type pairs struct{}

func (pairs) Add(_ context.Context, who watering.Caller, name string, location uuid.UUID) (*device.Device, error) {
	if name != "Garden" {
		return nil, pairing.ErrInvalidName
	}
	if location == uuid.Nil {
		return nil, pairing.ErrNoLocation
	}
	return device.New(who.AccountID, device.Address{Tenant: "secret-tenant", Device: "1"}, name, 0, 5)
}

func (pairs) Setup(_ context.Context, _ watering.Caller, id uuid.UUID) (*pairing.Settings, error) {
	if id == uuid.Max {
		return nil, pairing.ErrNoLocation
	}
	return &pairing.Settings{Address: device.Address{Tenant: "T", Device: "7"}, BrokerURL: "mqtts://b", TimeZone: "UTC0", Master: 2, MasterDelaySeconds: 9}, nil
}

func TestPairingEndpoints(t *testing.T) {
	cfg := &config.Config{}
	cfg.JWT.Secret = "test"
	e := echo.New()
	e.Logger = logging.New(io.Discard, "error")
	http.NewHttpRouter(http.RouterParams{
		Echo: e, Cfg: cfg, Health: health.NewService(nil, time.Second), Sessions: &service{},
		HttpHandlers: []http.HttpHandler{v1.NewPairingHandler(pairs{})},
	})
	access, err := jwt.NewWithClaims(jwt.SigningMethodHS256, khttp.JwtClaims{
		UserID: profile.UserID, AccountID: profile.AccountID, Roles: []string{"OWNER"},
		RegisteredClaims: jwt.RegisteredClaims{IssuedAt: jwt.NewNumericDate(time.Now()), ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Minute))},
	}).SignedString(token.Key("test", token.Access))
	if err != nil {
		t.Fatal(err)
	}
	path := "/devices/" + uuid.NewString() + "/setup"
	for _, tc := range []struct {
		path, body, access string
		status             int
		want               string
	}{
		{"/devices", `{"name":"Garden","location_id":"` + uuid.NewString() + `"}`, access, 201, `"name":"Garden"`},
		{"/devices", `{"name":"Garden"}`, access, 409, "location_missing"},
		{"/devices", `{"name":"Garden","location_id":"x"}`, access, 400, ""},
		{"/devices", `{}`, access, 400, "invalid_device_name"},
		{"/devices", `{"name":"Garden"}`, "", 401, ""},
		{path, "", access, 200, ""},
		{"/devices/" + uuid.Max.String() + "/setup", "", access, 409, "location_missing"},
		{path, "", "", 401, ""},
		{"/devices/1/setup", "", access, 404, "device_not_found"},
	} {
		req := httptest.NewRequest(nhttp.MethodPost, "/api/v1"+tc.path, strings.NewReader(tc.body))
		req.Header.Set("Content-Type", "application/json")
		if tc.access != "" {
			req.Header.Set("Authorization", "Bearer "+tc.access)
		}
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)
		body := rec.Body.String()
		if rec.Code != tc.status || !strings.Contains(body, tc.want) || (tc.path == "/devices" && strings.Contains(body, "secret-tenant")) {
			t.Errorf("%s %s: %d %s", tc.path, tc.body, rec.Code, body)
		}
		if rec.Code == 200 { // the firmware reads exactly these names
			var got map[string]any
			if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
				t.Fatal(err)
			}
			want := map[string]any{"tenant_id": "T", "device_id": "7", "mqtt_url": "mqtts://b", "timezone": "UTC0", "master_ch": 2.0, "master_delay": 9.0}
			if len(got) != len(want) {
				t.Errorf("%v", got)
			}
			for name, value := range want {
				if got[name] != value {
					t.Errorf("%s: %v, want %v", name, got[name], value)
				}
			}
		}
	}
}
