// Package simdevice behaves like the controller's firmware towards the broker, without any valves. Keep it in step with
// documentations/architecture/mqtt-contract.md.
package simdevice

import (
	"context"
	"fmt"
	"log/slog"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/valvosdev/aqua-eq8/api/internal/mqtt"
)

const (
	zones    = 8
	slots    = 4
	maxRun   = 2 * time.Hour
	stepTime = 60 * time.Second
)

type Options struct {
	Tenant, Device string
	// Master is the master zone, or 0.
	Master int
	// MasterDelay is the wait between opening the master and the zone.
	MasterDelay time.Duration
}

type Device struct {
	o      Options
	logger *slog.Logger
	prefix string
	client *mqtt.Client
	events chan string

	mu      sync.Mutex
	master  int
	on      [zones + 1]bool
	timer   [zones + 1]*time.Timer // opening after the master delay, or closing after maxRun
	deaf    bool
	running int // the schedule slot, or -1
	step    *time.Timer
	stepAt  int
}

// Start connects the device. It ends with ctx.
func Start(ctx context.Context, broker mqtt.Options, o Options, logger *slog.Logger) (*Device, error) {
	d := &Device{o: o, logger: logger, master: o.Master, running: -1, events: make(chan string, 1024),
		prefix: "tenant/" + o.Tenant + "/device/" + o.Device + "/"}
	broker.ClientID = "esp32-device-" + o.Device
	client, err := mqtt.Connect(ctx, broker, logger, []string{d.prefix + "zone/+/set", d.prefix + "master/set", d.prefix + "schedule/#"}, d.receive)
	if err != nil {
		return nil, err
	}
	d.client = client
	go d.report(ctx)
	return d, nil
}

func (d *Device) Connected() bool { return d.client.Connected() }

// Ignore makes the device drop every message, as if it were switched off.
func (d *Device) Ignore(on bool) {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.deaf = on
}

// IsOn says whether a zone's valve is open.
func (d *Device) IsOn(zone int) bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.on[zone]
}

func (d *Device) receive(topic string, payload []byte) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.deaf {
		return
	}
	part := strings.Split(strings.TrimPrefix(topic, d.prefix), "/")
	number := func(max int) int { // one digit, or -1
		if len(part) == 3 && len(part[1]) == 1 {
			if n, err := strconv.Atoi(part[1]); err == nil && n <= max {
				return n
			}
		}
		return -1
	}
	switch {
	case part[0] == "zone":
		if n := number(zones); n > 0 {
			switch string(payload) {
			case "1", "ON":
				d.open(n)
			case "0", "OFF":
				d.close(n)
			}
		}
	case part[0] == "master" && len(payload) == 1 && payload[0] >= '0' && payload[0] <= '0'+zones:
		d.master = int(payload[0] - '0')
		d.event("master_update", d.master)
	case part[0] == "schedule":
		n := number(slots - 1)
		switch {
		case n < 0:
		case part[2] == "start" && d.running < 0:
			d.running, d.stepAt = n, 0
			d.nextStep()
		case part[2] == "stop" && d.running == n:
			d.running = -1
			d.step.Stop()
			for z := 1; z <= zones; z++ {
				d.close(z)
			}
		}
	}
}

// nextStep waters zones 2 to 8, a minute each, whichever slot was started.
func (d *Device) nextStep() {
	if d.stepAt > 0 {
		d.close(d.stepAt + 1)
	}
	if d.stepAt++; d.stepAt >= zones {
		d.running = -1
		return
	}
	d.open(d.stepAt + 1)
	d.step = time.AfterFunc(stepTime, func() {
		d.mu.Lock()
		defer d.mu.Unlock()
		if d.running >= 0 {
			d.nextStep()
		}
	})
}

// open waits for the master valve first. Like the firmware, it closes a zone that is already open for that time.
func (d *Device) open(zone int) {
	d.stopTimer(zone)
	if zone == d.master {
		d.on[zone] = true
		return
	}
	if d.master == 0 || d.o.MasterDelay == 0 {
		d.opened(zone)
		return
	}
	d.on[zone] = false
	d.after(zone, d.o.MasterDelay, d.opened)
}

func (d *Device) opened(zone int) {
	d.on[zone] = true
	d.event("zone_on", zone)
	d.after(zone, maxRun, d.close)
}

func (d *Device) close(zone int) {
	d.stopTimer(zone)
	d.on[zone] = false
	if zone != d.master {
		d.event("zone_off", zone)
	}
}

func (d *Device) stopTimer(zone int) {
	if d.timer[zone] != nil {
		d.timer[zone].Stop()
		d.timer[zone] = nil
	}
}

func (d *Device) after(zone int, wait time.Duration, then func(int)) {
	var t *time.Timer
	t = time.AfterFunc(wait, func() {
		d.mu.Lock()
		defer d.mu.Unlock()
		if d.timer[zone] == t { // not replaced while waiting for the lock
			d.timer[zone] = nil
			then(zone)
		}
	})
	d.timer[zone] = t
}

func (d *Device) event(name string, channel int) {
	d.logger.Info("simulated device", "event", name, "channel", channel)
	select {
	case d.events <- fmt.Sprintf(`{"event":"%s","channel":%d}`, name, channel):
	default: // the firmware drops them too
	}
}

func (d *Device) report(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case e := <-d.events:
			if err := d.client.Publish(ctx, d.prefix+"state", []byte(e)); err != nil && ctx.Err() == nil {
				d.logger.Warn("event not sent", "error", err)
			}
		}
	}
}
