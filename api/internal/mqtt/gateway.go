package mqtt

import (
	"context"
	"encoding/json"
	"hash/fnv"
	"log/slog"
	"sync"
	"time"

	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
)

const (
	eventWorkers = 16
	// eventsWaiting is per worker. When it is full, the broker has to wait.
	eventsWaiting = 256
	eventTimeout  = 5 * time.Second
)

// Gateway sends commands to devices and passes on what they report.
type Gateway struct {
	options Options
	group   string
	logger  *slog.Logger

	client *Client
	stop   context.CancelFunc
	events [eventWorkers]chan watering.Event
	wg     sync.WaitGroup
}

var _ watering.Gateway = (*Gateway)(nil)

// NewGateway doesn't connect yet. With an empty address it never does, and every command fails. API replicas with the
// same group share the events: each one is handled once.
func NewGateway(o Options, group string, logger *slog.Logger) *Gateway {
	return &Gateway{options: o, group: group, logger: logger}
}

// Start connects in the background. The events of one device are handled in order, those of different devices side by
// side.
func (g *Gateway) Start(handle func(context.Context, watering.Event) error) error {
	if g.options.Address == "" {
		g.logger.Warn("AQUA_MQTT_ADDRESS is not set: zones can't be switched")
		return nil
	}
	ctx, stop := context.WithCancel(context.Background())
	g.stop = stop
	for i := range g.events {
		g.events[i] = make(chan watering.Event, eventsWaiting)
		g.wg.Go(func() { g.work(ctx, g.events[i], handle) })
	}
	// The status isn't shared: the broker repeats retained messages only to an ordinary subscription, and hearing them in
	// every replica changes nothing.
	topics := []string{"$share/" + g.group + "/" + stateTopics, "$share/" + g.group + "/" + scheduleTopics, statusTopics}
	client, err := Connect(ctx, g.options, g.logger, topics, func(topic string, payload []byte) {
		e, ok := parseState(topic, payload)
		if !ok {
			e, ok = parseSchedule(topic, payload)
		}
		if !ok {
			e, ok = parseStatus(topic, payload)
		}
		if !ok {
			g.logger.Warn("unknown message from a device", "topic", topic, "bytes", len(payload))
			return
		}
		h := fnv.New32a()
		_, _ = h.Write([]byte(e.From.Tenant + "/" + e.From.Device))
		select {
		case g.events[h.Sum32()%eventWorkers] <- e:
		case <-ctx.Done():
		}
	})
	if err != nil {
		stop()
		return err
	}
	g.client = client
	return nil
}

func (g *Gateway) work(ctx context.Context, events <-chan watering.Event, handle func(context.Context, watering.Event) error) {
	for {
		select {
		case <-ctx.Done():
			return
		case e := <-events:
			g.handle(ctx, e, handle)
		}
	}
}

func (g *Gateway) handle(ctx context.Context, e watering.Event, handle func(context.Context, watering.Event) error) {
	defer func() {
		if p := recover(); p != nil { // it would end the whole API
			g.logger.Error("handling a device's event panicked", "panic", p)
		}
	}()
	ctx, cancel := context.WithTimeout(ctx, eventTimeout)
	defer cancel()
	if err := handle(ctx, e); err != nil {
		g.logger.Error("an event could not be saved", "device", e.From.Device, "zone", e.Zone, "error", err)
	}
}

func (g *Gateway) Connected() bool { return g.client != nil && g.client.Connected() }

func (g *Gateway) SwitchZone(ctx context.Context, to device.Address, zone int, on bool) error {
	payload := payloadOff
	if on {
		payload = payloadOn
	}
	return g.publish(ctx, zoneSetTopic(to, zone), payload)
}

func (g *Gateway) SendSchedule(ctx context.Context, to device.Address, slot int, p device.Plan) error {
	payload, err := json.Marshal(toPayload(p))
	if err != nil {
		return err
	}
	return g.publish(ctx, scheduleSetTopic(to, slot-1), string(payload))
}

func (g *Gateway) SetTimeZone(ctx context.Context, to device.Address, posix string) error {
	return g.publish(ctx, timeZoneSetTopic(to), posix)
}

// StopSchedules ends whichever schedule runs. The device ignores the message for the others.
func (g *Gateway) StopSchedules(ctx context.Context, to device.Address) error {
	for slot := range scheduleSlots {
		if err := g.publish(ctx, scheduleStopTopic(to, slot), payloadOn); err != nil {
			return err
		}
	}
	return nil
}

func (g *Gateway) publish(ctx context.Context, topic, payload string) error {
	if g.client == nil {
		return errNotConnected
	}
	return g.client.Publish(ctx, topic, []byte(payload))
}

// Stop disconnects and waits for the events in progress.
func (g *Gateway) Stop(ctx context.Context) error {
	if g.client == nil {
		return nil
	}
	err := g.client.Close(ctx)
	g.stop()
	g.wg.Wait()
	return err
}
