package v1

import (
	nhttp "net/http"

	"github.com/labstack/echo/v5"
	"github.com/valvosdev/aqua-eq8/api/internal/http"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/pairing"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
)

// PairingHandler adds controllers. The Wi-Fi details go from the phone to the controller and must never be accepted here.
type PairingHandler struct{ service pairing.Service }

func NewPairingHandler(s pairing.Service) *PairingHandler { return &PairingHandler{s} }

func (h *PairingHandler) RegisterRoutes(groups http.RouterGroups) {
	g := groups.Protected.Group("", noStore)
	g.POST("/devices", h.Add)
	g.POST("/devices/:id/setup", h.Setup)
}

func (h *PairingHandler) Add(c *echo.Context) error {
	who, err := caller(c)
	if err != nil {
		return err
	}
	var req struct {
		Name string `json:"name"`
	}
	if err := c.Bind(&req); err != nil {
		return err
	}
	d, err := h.service.Add(c.Request().Context(), who, req.Name)
	if err != nil {
		return err
	}
	return c.JSON(nhttp.StatusCreated, deviceBody(d))
}

func (h *PairingHandler) Setup(c *echo.Context) error {
	who, id, err := callerAndID(c, watering.ErrDeviceNotFound)
	if err != nil {
		return err
	}
	var req struct {
		TimeZone string `json:"time_zone"`
	}
	if err := c.Bind(&req); err != nil {
		return err
	}
	s, err := h.service.Setup(c.Request().Context(), who, id, req.TimeZone)
	if err != nil {
		return err
	}
	// The app passes this on unchanged: the names are those that device_config.c reads.
	return c.JSON(nhttp.StatusOK, map[string]any{
		"tenant_id": s.Address.Tenant, "device_id": s.Address.Device, "mqtt_url": s.BrokerURL,
		"timezone": s.TimeZone, "master_ch": s.Master, "master_delay": s.MasterDelaySeconds,
	})
}
