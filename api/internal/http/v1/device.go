package v1

import (
	"fmt"
	nhttp "net/http"
	"strconv"
	"time"

	"github.com/google/uuid"
	"github.com/labstack/echo/v5"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/apperr"
	khttp "github.com/valvosdev/aqua-eq8/api/infrastructure/http"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
	"github.com/valvosdev/aqua-eq8/api/internal/http"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/authentication"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
)

var errInvalidAction = apperr.New(apperr.Validation, "invalid_action", `The action must be "on" or "off".`)

type DeviceHandler struct{ service watering.Service }

func NewDeviceHandler(s watering.Service) *DeviceHandler { return &DeviceHandler{s} }

func (h *DeviceHandler) RegisterRoutes(groups http.RouterGroups) {
	g := groups.Protected.Group("", noStore)
	g.GET("/devices", h.List)
	g.GET("/devices/:id", h.Get)
	g.POST("/devices/:id/zones/:number/commands", h.Switch)
	g.POST("/devices/:id/stop", h.StopAll)
	g.PATCH("/devices/:id/zones", h.RenameZones)
	g.PUT("/devices/:id/schedules/:slot", h.SetSchedule)
	g.GET("/commands/:id", h.Command)
}

func (h *DeviceHandler) List(c *echo.Context) error {
	who, err := caller(c)
	if err != nil {
		return err
	}
	devices, err := h.service.Devices(c.Request().Context(), who)
	if err != nil {
		return err
	}
	return c.JSON(nhttp.StatusOK, devicesBody(devices))
}

func (h *DeviceHandler) Get(c *echo.Context) error {
	who, id, err := callerAndID(c, watering.ErrDeviceNotFound)
	if err != nil {
		return err
	}
	d, err := h.service.Device(c.Request().Context(), who, id)
	if err != nil {
		return err
	}
	return c.JSON(nhttp.StatusOK, deviceBody(d))
}

func (h *DeviceHandler) Switch(c *echo.Context) error {
	who, id, err := callerAndID(c, watering.ErrDeviceNotFound)
	if err != nil {
		return err
	}
	zone, err := strconv.Atoi(c.Param("number"))
	if err != nil {
		return watering.ErrZoneNotFound
	}
	var req struct {
		Action  string `json:"action"`
		Seconds int    `json:"seconds"`
	}
	if err := c.Bind(&req); err != nil {
		return err
	}
	var cmd *device.Command
	switch req.Action {
	case "on":
		cmd, err = h.service.Start(c.Request().Context(), who, id, zone, req.Seconds, key(c))
	case "off":
		cmd, err = h.service.Stop(c.Request().Context(), who, id, zone, key(c))
	default:
		return errInvalidAction
	}
	return accepted(c, cmd, err)
}

func (h *DeviceHandler) StopAll(c *echo.Context) error {
	who, id, err := callerAndID(c, watering.ErrDeviceNotFound)
	if err != nil {
		return err
	}
	cmd, err := h.service.StopAll(c.Request().Context(), who, id, key(c))
	return accepted(c, cmd, err)
}

func (h *DeviceHandler) RenameZones(c *echo.Context) error {
	who, id, err := callerAndID(c, watering.ErrDeviceNotFound)
	if err != nil {
		return err
	}
	var req struct {
		Zones []struct {
			Number int     `json:"number"`
			Name   *string `json:"name"`
		} `json:"zones"`
	}
	if err := c.Bind(&req); err != nil {
		return err
	}
	names := map[int]string{}
	for _, z := range req.Zones {
		if z.Name != nil {
			names[z.Number] = *z.Name
		}
	}
	d, err := h.service.RenameZones(c.Request().Context(), who, id, names)
	if err != nil {
		return err
	}
	return c.JSON(nhttp.StatusOK, deviceBody(d))
}

func (h *DeviceHandler) SetSchedule(c *echo.Context) error {
	who, id, err := callerAndID(c, watering.ErrDeviceNotFound)
	if err != nil {
		return err
	}
	slot, err := strconv.Atoi(c.Param("slot"))
	if err != nil {
		return watering.ErrScheduleNotFound
	}
	var req struct {
		Name         string        `json:"name"`
		IsActive     bool          `json:"is_active"`
		StartTime    *string       `json:"start_time"`
		Days         []int         `json:"days"`
		PauseSeconds int           `json:"pause_seconds"`
		Steps        []device.Step `json:"steps"`
	}
	if err := c.Bind(&req); err != nil {
		return err
	}
	p := device.Plan{Name: req.Name, IsActive: req.IsActive, PauseSeconds: req.PauseSeconds, Steps: append([]device.Step{}, req.Steps...)}
	if req.StartTime != nil {
		at, err := time.Parse("15:04", *req.StartTime)
		if err != nil {
			return watering.ErrInvalidSchedule.With(map[string]any{"field": "start_time"})
		}
		minute := at.Hour()*60 + at.Minute()
		p.StartMinute = &minute
	}
	for _, day := range req.Days {
		if day < 1 || day > 7 {
			return watering.ErrInvalidSchedule.With(map[string]any{"field": "days"})
		}
		p.Days |= 1 << (day % 7) // Monday is 1 here, and Sunday 7
	}
	s, err := h.service.SetSchedule(c.Request().Context(), who, id, slot, p)
	if err != nil {
		return err
	}
	return c.JSON(nhttp.StatusOK, scheduleBody(s))
}

func (h *DeviceHandler) Command(c *echo.Context) error {
	who, id, err := callerAndID(c, watering.ErrCommandNotFound)
	if err != nil {
		return err
	}
	cmd, err := h.service.Command(c.Request().Context(), who, id)
	if err != nil {
		return err
	}
	return c.JSON(nhttp.StatusOK, commandBody(cmd))
}

func accepted(c *echo.Context, cmd *device.Command, err error) error {
	if err != nil {
		return err
	}
	return c.JSON(nhttp.StatusAccepted, commandBody(cmd))
}

func key(c *echo.Context) string { return c.Request().Header.Get("Idempotency-Key") }

func caller(c *echo.Context) (watering.Caller, error) {
	who, ok := khttp.UserMetadataFromContext(c.Request().Context())
	if !ok {
		return watering.Caller{}, authentication.ErrInvalidSession
	}
	return watering.Caller{UserID: who.UserID, AccountID: who.AccountID, Roles: who.Roles}, nil
}

// callerAndID also reads the id in the path. An id that isn't one can't exist, so it is notFound.
func callerAndID(c *echo.Context, notFound error) (who watering.Caller, id uuid.UUID, err error) {
	if who, err = caller(c); err != nil {
		return who, id, err
	}
	if id, err = uuid.Parse(c.Param("id")); err != nil {
		return who, id, notFound
	}
	return who, id, nil
}

func devicesBody(devices []device.Device) map[string]any {
	out := make([]any, len(devices))
	for i := range devices {
		out[i] = deviceBody(&devices[i])
	}
	return map[string]any{"devices": out}
}

func deviceBody(d *device.Device) map[string]any {
	zones := make([]any, len(d.Zones))
	for i, z := range d.Zones {
		zones[i] = map[string]any{
			"number": z.Number, "name": z.Name, "state": z.State, "is_master": z.IsMaster,
			"ends_at": utc(z.EndsAt), "max_seconds": z.MaxSeconds,
		}
	}
	activity := make([]any, len(d.Activity))
	for i, r := range d.Activity {
		var user any
		if r.UserID != nil && r.UserName != nil {
			user = map[string]any{"id": r.UserID, "name": r.UserName}
		}
		activity[i] = map[string]any{
			"id": r.ID, "zone_number": r.ZoneNumber, "source": r.Source, "user": user,
			"started_at": utc(&r.StartedAt), "ended_at": utc(r.EndedAt),
		}
	}
	schedules := make([]any, len(d.Schedules))
	for i := range d.Schedules {
		schedules[i] = scheduleBody(&d.Schedules[i])
	}
	body := map[string]any{
		"id": d.ID, "name": d.Name, "last_seen_at": utc(d.LastSeenAt), "online": d.Online, "zones": zones, "activity": activity, "schedules": schedules,
	}
	body["location"] = nil
	if d.Location != nil {
		body["location"] = locationBody(d.Location)
	}
	clock := "saved" // it runs by its location's clock
	if d.ClockWaiting() {
		clock = "waiting"
	}
	body["clock"] = clock
	if d.NextRuns != nil { // left out otherwise: an empty list means that nothing will run
		runs := make([]any, len(d.NextRuns))
		for i, r := range d.NextRuns {
			_, offset := r.StartsAt.Zone()
			runs[i] = map[string]any{"slot": r.Slot, "name": r.Name, "starts_at": utc(&r.StartsAt), "utc_offset_seconds": offset}
		}
		body["next_runs"] = runs
	}
	if d.WaterDays != nil {
		days := make([]any, len(d.WaterDays))
		for i, day := range d.WaterDays {
			days[i] = map[string]any{"date": day.Date, "seconds": day.Seconds}
		}
		body["water_days"] = days
	}
	return body
}

func scheduleBody(s *device.Schedule) map[string]any {
	var start any
	if s.StartMinute != nil {
		start = fmt.Sprintf("%02d:%02d", *s.StartMinute/60, *s.StartMinute%60)
	}
	days := []int{}
	for day := 1; day <= 7; day++ {
		if s.Days&(1<<(day%7)) != 0 {
			days = append(days, day)
		}
	}
	status := "waiting" // for the controller to confirm it
	if s.SavedAt != nil {
		status = "saved"
	}
	return map[string]any{
		"slot": s.Slot, "name": s.Name, "is_active": s.IsActive, "start_time": start, "days": days, "pause_seconds": s.PauseSeconds,
		"steps": s.Steps, "status": status, "waiting_since": utc(s.WaitingSince),
	}
}

func commandBody(c *device.Command) map[string]any {
	return map[string]any{
		"id": c.ID, "device_id": c.DeviceID, "kind": c.Kind, "zone_number": c.ZoneNumber, "seconds": c.Seconds,
		"status": c.Status, "reason": c.Reason, "created_at": utc(c.CreateDate), "settled_at": utc(c.SettledAt),
	}
}

func utc(t *time.Time) *time.Time {
	if t == nil {
		return nil
	}
	u := t.UTC()
	return &u
}
