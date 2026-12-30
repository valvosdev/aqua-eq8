package v1_test

import (
	"context"
	"encoding/json"
	"io"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/labstack/echo/v5"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"
	khttp "github.com/valvosdev/aqua-eq8/api/infrastructure/http"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/logging"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/token"
	"github.com/valvosdev/aqua-eq8/api/internal/domain"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
	"github.com/valvosdev/aqua-eq8/api/internal/health"
	"github.com/valvosdev/aqua-eq8/api/internal/http"
	v1 "github.com/valvosdev/aqua-eq8/api/internal/http/v1"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
)

// garden knows one device and remembers the last request.
type garden struct {
	device        *device.Device
	who           watering.Caller
	asked         string
	zone, seconds int
	key           string
}

func (g *garden) Devices(_ context.Context, who watering.Caller) ([]device.Device, error) {
	g.who = who
	return []device.Device{*g.device}, nil
}

func (g *garden) Device(_ context.Context, _ watering.Caller, id uuid.UUID) (*device.Device, error) {
	if id != g.device.ID {
		return nil, watering.ErrDeviceNotFound
	}
	return g.device, nil
}

func (g *garden) Command(context.Context, watering.Caller, uuid.UUID) (*device.Command, error) {
	return nil, watering.ErrCommandNotFound
}

func (g *garden) answer(asked string, zone, seconds int, key string) (*device.Command, error) {
	g.asked, g.zone, g.seconds, g.key = asked, zone, seconds, key
	now := time.Now()
	return &device.Command{BaseEntity: domain.BaseEntity{ID: uuid.New(), CreateDate: &now}, DeviceID: g.device.ID, Kind: device.Kind(asked), ZoneNumber: &zone, Status: device.Sent}, nil
}

func (g *garden) Start(_ context.Context, _ watering.Caller, _ uuid.UUID, zone, seconds int, key string) (*device.Command, error) {
	if seconds == 0 {
		return nil, watering.ErrInvalidDuration.With(map[string]any{"max_seconds": 3600})
	}
	return g.answer("on", zone, seconds, key)
}

func (g *garden) Stop(_ context.Context, _ watering.Caller, _ uuid.UUID, zone int, key string) (*device.Command, error) {
	return g.answer("off", zone, 0, key)
}

func (g *garden) StopAll(_ context.Context, _ watering.Caller, _ uuid.UUID, key string) (*device.Command, error) {
	return g.answer("stop", 0, 0, key)
}

func (g *garden) RenameZones(_ context.Context, _ watering.Caller, _ uuid.UUID, names map[int]string) (*device.Device, error) {
	if len(names) != 1 || names[3] != "Lawn" {
		return nil, watering.ErrInvalidZoneName.With(map[string]any{"number": 3})
	}
	return g.device, nil
}

func (g *garden) SetSchedule(_ context.Context, _ watering.Caller, _ uuid.UUID, slot int, p device.Plan) (*device.Schedule, error) {
	if slot > device.ScheduleCount {
		return nil, watering.ErrScheduleNotFound
	}
	return &device.Schedule{Slot: slot, Plan: p}, nil
}

func TestDeviceEndpoints(t *testing.T) {
	d, err := device.New(profile.AccountID, device.Address{Tenant: "secret-tenant", Device: "1"}, "Garden", 1, 5)
	if err != nil {
		t.Fatal(err)
	}
	name, at := "Ana Pop", time.Date(2027, 4, 2, 6, 31, 10, 0, time.FixedZone("", 7200))
	d.Activity = []device.ZoneRun{
		{ZoneNumber: 3, Source: device.FromApp, UserID: &profile.UserID, UserName: &name, StartedAt: at},
		{ZoneNumber: 4, Source: device.FromController, StartedAt: at, EndedAt: &at},
	}
	d.NextRuns = []device.Run{{Slot: 1, Name: "Lawn", StartsAt: at}}
	d.WaterDays = []device.WaterDay{{Date: "2027-04-02", Seconds: 90}}
	g := &garden{device: d}
	cfg := &config.Config{}
	cfg.JWT.Secret = "test"
	e := echo.New()
	e.Logger = logging.New(io.Discard, "error")
	http.NewHttpRouter(http.RouterParams{
		Echo: e, Cfg: cfg, Health: health.NewService(nil, time.Second), Sessions: &service{},
		HttpHandlers: []http.HttpHandler{v1.NewDeviceHandler(g)},
	})
	access, err := jwt.NewWithClaims(jwt.SigningMethodHS256, khttp.JwtClaims{
		UserID: profile.UserID, AccountID: profile.AccountID, Roles: []string{"OWNER"},
		RegisteredClaims: jwt.RegisteredClaims{IssuedAt: jwt.NewNumericDate(time.Now()), ExpiresAt: jwt.NewNumericDate(time.Now().Add(time.Minute))},
	}).SignedString(token.Key("test", token.Access))
	if err != nil {
		t.Fatal(err)
	}
	const schedule = `{"name":"Lawn","is_active":true,"start_time":"06:30","days":[1,7],"pause_seconds":20,"steps":[{"zone_number":3,"seconds":600}]}`
	path := "/devices/" + d.ID.String()
	for _, tc := range []struct {
		method, path, body string
		status             int
		code, asked        string
	}{
		{"GET", "/devices", "", 200, "", ""},
		{"GET", path, "", 200, "", ""},
		{"GET", "/devices/1", "", 404, "device_not_found", ""},
		{"GET", "/devices/" + uuid.NewString(), "", 404, "device_not_found", ""},
		{"GET", "/commands/" + uuid.NewString(), "", 404, "command_not_found", ""},
		{"POST", path + "/zones/3/commands", `{"action":"on","seconds":600}`, 202, "", "on"},
		{"POST", path + "/zones/3/commands", `{"action":"on"}`, 400, "invalid_duration", ""},
		{"POST", path + "/zones/3/commands", `{"action":"off"}`, 202, "", "off"},
		{"POST", path + "/zones/3/commands", ``, 400, "invalid_action", ""},
		{"POST", path + "/zones/3/commands", `{"action":"ON","seconds":600}`, 400, "invalid_action", ""},
		{"POST", path + "/zones/x/commands", `{"action":"off"}`, 404, "zone_not_found", ""},
		{"POST", path + "/stop", ``, 202, "", "stop"},
		{"PATCH", path + "/zones", `{"zones":[{"number":3,"name":"Lawn"},{"number":4}]}`, 200, "", ""},
		{"PATCH", path + "/zones", `{"zones":[{"number":3,"name":"?"}]}`, 400, "invalid_zone_name", ""},
		{"PUT", path + "/schedules/2", schedule, 200, "", ""},
		{"PUT", path + "/schedules/x", schedule, 404, "schedule_not_found", ""},
		{"PUT", path + "/schedules/5", schedule, 404, "schedule_not_found", ""},
		{"PUT", path + "/schedules/2", `{"start_time":"25:00","days":[1]}`, 400, "invalid_schedule", ""},
		{"PUT", path + "/schedules/2", `{"start_time":"06:30","days":[0]}`, 400, "invalid_schedule", ""},
	} {
		if res, _ := call(e, tc.method, tc.path, tc.body, nil); res.StatusCode != 401 {
			t.Errorf("%s %s without a token: %d", tc.method, tc.path, res.StatusCode)
		}
		g.asked = ""
		res, body := call(e, tc.method, tc.path, tc.body, map[string]string{"Authorization": "Bearer " + access, "Idempotency-Key": "k"})
		code, _ := body["code"].(string)
		if res.StatusCode != tc.status || code != tc.code || g.asked != tc.asked {
			t.Errorf("%s %s %s: %d %v, asked %q", tc.method, tc.path, tc.body, res.StatusCode, body, g.asked)
		}
		if tc.asked != "" && (g.key != "k" || body["status"] != "sent" || body["kind"] != tc.asked) {
			t.Errorf("%s: key %q, body %v", tc.path, g.key, body)
		}
		if tc.asked == "on" && (g.zone != 3 || g.seconds != 600) {
			t.Errorf("asked for zone %d, %d s", g.zone, g.seconds)
		}
		if tc.path == path {
			overview, _ := json.Marshal([]any{body["next_runs"], body["water_days"]})
			if want := `[[{"name":"Lawn","slot":1,"starts_at":"2027-04-02T04:31:10Z","utc_offset_seconds":7200}],[{"date":"2027-04-02","seconds":90}]]`; string(overview) != want {
				t.Errorf("overview %s, want %s", overview, want)
			}
			got, _ := json.Marshal(body["activity"])
			empty := `"id":"00000000-0000-0000-0000-000000000000"`
			want := `[{"ended_at":null,` + empty + `,"source":"app","started_at":"2027-04-02T04:31:10Z","user":{"id":"` + profile.UserID.String() + `","name":"Ana Pop"},"zone_number":3},` +
				`{"ended_at":"2027-04-02T04:31:10Z",` + empty + `,"source":"controller","started_at":"2027-04-02T04:31:10Z","user":null,"zone_number":4}]`
			if string(got) != want {
				t.Errorf("activity %s, want %s", got, want)
			}
		}
		if tc.body == schedule && tc.status == 200 {
			got, _ := json.Marshal(body)
			want := `{"days":[1,7],"is_active":true,"name":"Lawn","pause_seconds":20,"slot":2,"start_time":"06:30","status":"waiting","steps":[{"seconds":600,"zone_number":3}],"waiting_since":null}`
			if string(got) != want {
				t.Errorf("schedule %s, want %s", got, want)
			}
		}
		if _, leaked := body["mqtt_tenant_id"]; leaked {
			t.Error("the MQTT ids are in the answer")
		}
	}
	if g.who.UserID != profile.UserID || g.who.AccountID != profile.AccountID || len(g.who.Roles) != 1 {
		t.Errorf("caller %+v", g.who)
	}
}
