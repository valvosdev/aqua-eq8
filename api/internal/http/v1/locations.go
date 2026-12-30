package v1

import (
	nhttp "net/http"

	"github.com/google/uuid"
	"github.com/labstack/echo/v5"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
	"github.com/valvosdev/aqua-eq8/api/internal/http"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/locations"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
)

type LocationHandler struct{ service locations.Service }

func NewLocationHandler(s locations.Service) *LocationHandler { return &LocationHandler{s} }

func (h *LocationHandler) RegisterRoutes(groups http.RouterGroups) {
	g := groups.Protected.Group("", noStore)
	g.GET("/locations", h.List)
	g.POST("/locations", h.Add)
	g.PUT("/locations/:id", h.Change)
	g.DELETE("/locations/:id", h.Delete)
	g.PUT("/devices/:id/location", h.Move)
	g.GET("/time-zones", h.TimeZones)
}

func (h *LocationHandler) List(c *echo.Context) error {
	who, err := caller(c)
	if err != nil {
		return err
	}
	all, err := h.service.List(c.Request().Context(), who)
	if err != nil {
		return err
	}
	out := make([]any, len(all))
	for i := range all {
		out[i] = locationBody(&all[i])
	}
	return c.JSON(nhttp.StatusOK, map[string]any{"locations": out})
}

type locationRequest struct {
	Name     string `json:"name"`
	Address  string `json:"address"`
	TimeZone string `json:"time_zone"`
}

func (h *LocationHandler) Add(c *echo.Context) error {
	who, err := caller(c)
	if err != nil {
		return err
	}
	var req locationRequest
	if err := c.Bind(&req); err != nil {
		return err
	}
	l, err := h.service.Add(c.Request().Context(), who, locations.Input(req))
	if err != nil {
		return err
	}
	return c.JSON(nhttp.StatusCreated, locationBody(l))
}

func (h *LocationHandler) Change(c *echo.Context) error {
	who, id, err := callerAndID(c, locations.ErrNotFound)
	if err != nil {
		return err
	}
	var req locationRequest
	if err := c.Bind(&req); err != nil {
		return err
	}
	l, err := h.service.Change(c.Request().Context(), who, id, locations.Input(req))
	if err != nil {
		return err
	}
	return c.JSON(nhttp.StatusOK, locationBody(l))
}

func (h *LocationHandler) Delete(c *echo.Context) error {
	who, id, err := callerAndID(c, locations.ErrNotFound)
	if err != nil {
		return err
	}
	if err := h.service.Delete(c.Request().Context(), who, id); err != nil {
		return err
	}
	return c.NoContent(nhttp.StatusNoContent)
}

func (h *LocationHandler) Move(c *echo.Context) error {
	who, id, err := callerAndID(c, watering.ErrDeviceNotFound)
	if err != nil {
		return err
	}
	var req struct {
		LocationID string `json:"location_id"`
	}
	if err := c.Bind(&req); err != nil {
		return err
	}
	to, err := uuid.Parse(req.LocationID)
	if err != nil {
		return locations.ErrNotFound
	}
	if err := h.service.Move(c.Request().Context(), who, id, to); err != nil {
		return err
	}
	return c.NoContent(nhttp.StatusNoContent)
}

// TimeZones are the names to choose from. Not every phone has a list of its own.
func (h *LocationHandler) TimeZones(c *echo.Context) error {
	return c.JSON(nhttp.StatusOK, map[string]any{"time_zones": device.TimeZones()})
}

func locationBody(l *device.Location) map[string]any {
	return map[string]any{"id": l.ID, "name": l.Name, "address": l.Address, "time_zone": l.TimeZone}
}
