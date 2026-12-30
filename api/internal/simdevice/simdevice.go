// Package simdevice behaves like the controller's firmware towards the broker, without any valves. Keep it in step with
// documentations/architecture/mqtt-contract.md.
package simdevice

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
	"github.com/valvosdev/aqua-eq8/api/internal/mqtt"
)

const (
	zones    = 8
	slots    = 4
	maxSteps = 8
	maxRun   = 2 * time.Hour
	maxPause = 3600
	everyDay = 1<<7 - 1
)

type Options struct {
	Tenant, Device string
	// Master is the master zone, or 0.
	Master int
	// MasterDelay is the wait between opening the master and the zone.
	MasterDelay time.Duration
}

// schedule is a slot.
type schedule struct {
	Name     string `json:"name"`
	IsActive bool   `json:"is_active"`
	HasTime  bool   `json:"has_time"`
	Hour     int    `json:"hour"`
	Minute   int    `json:"minute"`
	Days     int    `json:"days"`
	Interval int    `json:"interval"`
	Steps    []step `json:"steps"`
}

type step struct {
	Zone int `json:"zone"`
	Time int `json:"time"`
}

type message struct {
	topic, payload string
	retained       bool
}

type Device struct {
	o      Options
	logger *slog.Logger
	prefix string
	client *mqtt.Client
	outbox chan message

	mu      sync.Mutex
	master  int
	on      [zones + 1]bool
	timer   [zones + 1]*time.Timer // opening after the master delay, or closing after maxRun
	deaf    bool
	slots   [slots]schedule
	clock   string // a POSIX time zone, empty for UTC
	running int    // the schedule slot, or -1
	steps   []step // what is left of it, the current one first
	pause   time.Duration
	step    *time.Timer
}

// Start connects the device. It ends with ctx.
func Start(ctx context.Context, broker mqtt.Options, o Options, logger *slog.Logger) (*Device, error) {
	d := &Device{o: o, logger: logger, master: o.Master, running: -1, outbox: make(chan message, 1024),
		prefix: "tenant/" + o.Tenant + "/device/" + o.Device + "/"}
	for i := range d.slots {
		d.slots[i].Days = everyDay
	}
	d.slots[0].Name, d.slots[0].IsActive, d.slots[0].Interval = "Factory Default", true, 20
	for z := 1; z <= zones; z++ {
		d.slots[0].Steps = append(d.slots[0].Steps, step{z, 420})
	}
	broker.ClientID = "esp32-device-" + o.Device
	broker.Will = &mqtt.Message{Topic: d.prefix + "status", Payload: []byte(`{"online":false}`)}
	broker.OnConnected = func() {
		d.mu.Lock()
		defer d.mu.Unlock()
		d.post(message{"status", `{"online":true}`, true})
		for i := range d.slots {
			d.reportSchedule(i, "connect")
		}
	}
	client, err := mqtt.Connect(ctx, broker, logger, []string{d.prefix + "zone/+/set", d.prefix + "timezone/set", d.prefix + "master/set", d.prefix + "schedule/#"}, d.receive)
	if err != nil {
		return nil, err
	}
	d.client = client
	go d.send(ctx)
	go d.watchClock(ctx)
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

// StartSchedule is the button on the device.
func (d *Device) StartSchedule(slot int) {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.startSchedule(slot)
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
	case part[0] == "timezone" && len(payload) > 0 && len(payload) < 64:
		d.clock = string(payload)
		d.reportSchedule(0, "set") // it names the time zone
	case part[0] == "schedule":
		n := number(slots - 1)
		switch {
		case n < 0:
		case part[2] == "set":
			d.setSchedule(n, payload)
			d.reportSchedule(n, "set") // also when it was refused
		case part[2] == "start":
			d.startSchedule(n)
		case part[2] == "stop" && d.running == n:
			d.running = -1
			d.step.Stop()
			for z := 1; z <= zones; z++ {
				d.close(z)
			}
		}
	}
}

// setSchedule keeps what is missing, and changes nothing if a value is out of range.
func (d *Device) setSchedule(slot int, payload []byte) {
	next := d.slots[slot]
	next.Steps = nil
	if json.Unmarshal(payload, &next) != nil {
		return
	}
	if next.Steps == nil {
		next.Steps = d.slots[slot].Steps
	}
	in := func(v, low, high int) bool { return v >= low && v <= high }
	ok := in(next.Hour, 0, 23) && in(next.Minute, 0, 59) && in(next.Days, 1, everyDay) && in(next.Interval, 0, maxPause) && len(next.Steps) <= maxSteps
	for _, s := range next.Steps {
		ok = ok && in(s.Zone, 1, zones) && in(s.Time, 1, int(maxRun/time.Second))
	}
	if ok {
		next.Name = next.Name[:min(len(next.Name), 31)]
		d.slots[slot] = next
	}
	d.logger.Info("simulated device", "schedule", slot, "saved", ok)
}

func (d *Device) reportSchedule(slot int, why string) {
	s := d.slots[slot]
	s.Steps = append([]step{}, s.Steps...) // never null
	payload, _ := json.Marshal(struct {
		Why string `json:"why"`
		TZ  string `json:"tz"`
		schedule
	}{why, d.clock, s})
	d.post(message{topic: fmt.Sprintf("state/schedule/%d", slot), payload: string(payload)})
}

// watchClock starts what is due. Two schedules at the same minute: only the first runs.
func (d *Device) watchClock(ctx context.Context) {
	last := ""
	for {
		select {
		case <-ctx.Done():
			return
		case <-time.After(time.Second):
		}
		now := time.Now().Truncate(time.Minute)
		if minute := now.Format("2006-01-02 15:04"); minute == last {
			continue
		} else {
			last = minute
		}
		d.mu.Lock()
		local := now.In(device.Clock(d.clock))
		for i, s := range d.slots {
			if s.IsActive && s.HasTime && len(s.Steps) > 0 && s.Days&(1<<local.Weekday()) != 0 &&
				device.StartOn(local, s.Hour*60+s.Minute).Equal(now) {
				d.startSchedule(i)
				break
			}
		}
		d.mu.Unlock()
	}
}

func (d *Device) startSchedule(slot int) {
	if d.running >= 0 || len(d.slots[slot].Steps) == 0 {
		return
	}
	d.running, d.steps, d.pause = slot, d.slots[slot].Steps, time.Duration(d.slots[slot].Interval)*time.Second
	d.runStep()
}

// runStep waters the first of the steps that are left, and goes on after the pause.
func (d *Device) runStep() {
	now := d.steps[0]
	d.open(now.Zone)
	d.later(time.Duration(now.Time)*time.Second, func() {
		d.close(now.Zone)
		if d.steps = d.steps[1:]; len(d.steps) == 0 {
			d.running = -1
			return
		}
		d.later(d.pause, d.runStep)
	})
}

// later does something for the running schedule, unless that is stopped before.
func (d *Device) later(wait time.Duration, then func()) {
	var t *time.Timer
	t = time.AfterFunc(wait, func() {
		d.mu.Lock()
		defer d.mu.Unlock()
		if d.running >= 0 && d.step == t {
			then()
		}
	})
	d.step = t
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
	d.post(message{topic: "state", payload: fmt.Sprintf(`{"event":"%s","channel":%d}`, name, channel)})
}

func (d *Device) post(m message) {
	select {
	case d.outbox <- m:
	default: // the firmware drops them too
	}
}

func (d *Device) send(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case m := <-d.outbox:
			publish := d.client.Publish
			if m.retained {
				publish = d.client.PublishRetained
			}
			if err := publish(ctx, d.prefix+m.topic, []byte(m.payload)); err != nil && ctx.Err() == nil {
				d.logger.Warn("not sent", "topic", m.topic, "error", err)
			}
		}
	}
}
