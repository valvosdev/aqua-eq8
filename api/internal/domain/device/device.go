// Package device holds irrigation controllers, their zones and the commands sent to them.
package device

import (
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/internal/domain"
)

// ZoneCount is how many zones a controller has. They are numbered from 1.
const ZoneCount = 8

// MaxZoneName and MaxName, that of a device, are in characters.
const (
	MaxZoneName = 40
	MaxName     = 40
)

type State string

const (
	Off State = "off"
	On  State = "on"
)

// Address is how the broker knows a device: the ids stored on it.
type Address struct{ Tenant, Device string }

type Device struct {
	domain.BaseEntity
	AccountID          uuid.UUID
	MqttTenantID       string
	MqttDeviceID       string
	Name               string
	MasterDelaySeconds int
	LastSeenAt         *time.Time
	// Online says whether it is connected to the broker. Nil: its firmware doesn't report that.
	Online    *bool
	Zones     []Zone
	Schedules []Schedule
	// TimeZone is a POSIX string. Nil until the device reports its schedules.
	TimeZone *string
	// LocationID is nil only for devices from before there were locations.
	LocationID *uuid.UUID
	Location   *Location
	// ClockSendAt is when to send the location's time zone next.
	ClockSendAt   *time.Time
	ClockAttempts int
	// NextRuns are the next starts of its schedules, soonest first. Nil: not known. Only the reads for users fill it.
	NextRuns []Run `gorm:"-"`
	// WaterDays says how much it watered on each of the last days, oldest first. Only the reads for users fill it.
	WaterDays []WaterDay `gorm:"-"`
	// Activity holds the last runs, newest first. Only the reads for users fill it.
	Activity []ZoneRun `gorm:"-"`
}

func (d *Device) Address() Address { return Address{Tenant: d.MqttTenantID, Device: d.MqttDeviceID} }

// Zone returns the zone with this number, or nil.
func (d *Device) Zone(number int) *Zone {
	for i := range d.Zones {
		if d.Zones[i].Number == number {
			return &d.Zones[i]
		}
	}
	return nil
}

// Schedule returns the schedule in this slot, or nil.
func (d *Device) Schedule(slot int) *Schedule {
	for i := range d.Schedules {
		if d.Schedules[i].Slot == slot {
			return &d.Schedules[i]
		}
	}
	return nil
}

func (d *Device) HasMaster() bool { return d.Master() != 0 }

// Master returns the number of the master zone, or 0.
func (d *Device) Master() int {
	for _, z := range d.Zones {
		if z.IsMaster {
			return z.Number
		}
	}
	return 0
}

type Zone struct {
	domain.BaseEntity
	DeviceID uuid.UUID
	Number   int
	Name     string
	// State is what the device reported last, at ReportedAt.
	State      State
	ReportedAt *time.Time
	IsMaster   bool
	MaxSeconds int
	EndsAt     *time.Time
	// CloseAt is when to send "off" next.
	CloseAt *time.Time
}

// DefaultZoneName is what a zone without a name of its own is called.
func DefaultZoneName(number int) string { return fmt.Sprintf("Zone %d", number) }

// New returns a device with all its zones. master is a zone number, or 0 for none.
func New(accountID uuid.UUID, address Address, name string, master, masterDelaySeconds int) (*Device, error) {
	for _, id := range []string{address.Tenant, address.Device} {
		// 63 characters fit on the device; the others have a meaning in topics.
		if id == "" || len(id) > 63 || strings.ContainsAny(id, "/+#\x00") {
			return nil, errors.New("tenant and device ids need 1 to 63 characters, without / + or #")
		}
	}
	if strings.TrimSpace(name) == "" {
		return nil, errors.New("the device needs a name")
	}
	if master < 0 || master > ZoneCount {
		return nil, fmt.Errorf("the master must be 0 to %d", ZoneCount)
	}
	if masterDelaySeconds < 0 || masterDelaySeconds > 60 {
		return nil, errors.New("the master delay must be 0 to 60 seconds")
	}
	d := &Device{
		BaseEntity: domain.BaseEntity{ID: uuid.New()}, AccountID: accountID,
		MqttTenantID: address.Tenant, MqttDeviceID: address.Device, Name: strings.TrimSpace(name), MasterDelaySeconds: masterDelaySeconds,
	}
	for n := 1; n <= ZoneCount; n++ {
		d.Zones = append(d.Zones, Zone{
			BaseEntity: domain.BaseEntity{ID: uuid.New()}, DeviceID: d.ID, Number: n, Name: DefaultZoneName(n),
			State: Off, IsMaster: n == master, MaxSeconds: 3600,
		})
	}
	for slot := 1; slot <= ScheduleCount; slot++ {
		d.Schedules = append(d.Schedules, Schedule{
			BaseEntity: domain.BaseEntity{ID: uuid.New()}, DeviceID: d.ID, Slot: slot, Plan: Plan{Days: EveryDay, Steps: []Step{}},
		})
	}
	return d, nil
}

type Kind string

const (
	KindOn   Kind = "on"
	KindOff  Kind = "off"
	KindStop Kind = "stop" // the running schedule and every zone
)

type Status string

const (
	Pending Status = "pending" // saved
	Sent    Status = "sent"    // the broker has it
	Done    Status = "done"    // the device reported the result
	Failed  Status = "failed"
)

const (
	NoAnswer          = "no_answer"
	Superseded        = "superseded"
	BrokerUnavailable = "broker_unavailable"
)

type Command struct {
	domain.BaseEntity
	DeviceID       uuid.UUID
	UserID         *uuid.UUID
	Kind           Kind
	ZoneNumber     *int
	Seconds        *int
	Status         Status
	Reason         *string
	IdempotencyKey *string
	ExpiresAt      time.Time
	SettledAt      *time.Time
}

// IsFor says whether the command switches this zone alone.
func (c *Command) IsFor(kind Kind, zone int) bool {
	return c.Kind == kind && c.ZoneNumber != nil && *c.ZoneNumber == zone
}

func (c *Command) Settle(status Status, reason string, now time.Time) {
	c.Status, c.SettledAt = status, &now
	if reason != "" {
		c.Reason = &reason
	}
}
