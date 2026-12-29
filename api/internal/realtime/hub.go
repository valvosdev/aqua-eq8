// Package realtime passes changes from the API replica that handled them to every replica, and on to the open streams.
package realtime

import (
	"context"
	"encoding/json"
	"log/slog"
	"slices"
	"sync"
	"time"

	"github.com/google/uuid"
	goredis "github.com/redis/go-redis/v9"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
)

const (
	defaultChannel = "aqua:changes"
	// maxPerUser is how many streams one user may have open.
	maxPerUser     = 10
	publishTimeout = time.Second
)

// Hub knows the open streams of this replica.
type Hub struct {
	redis   *goredis.Client
	channel string
	logger  *slog.Logger

	mu     sync.Mutex
	subs   map[uuid.UUID][]*Subscription // by account, oldest first
	closed bool
}

var _ watering.Notifier = (*Hub)(nil)

func NewHub(redis *goredis.Client, logger *slog.Logger) *Hub {
	return &Hub{redis: redis, channel: defaultChannel, logger: logger, subs: map[uuid.UUID][]*Subscription{}}
}

// Run listens to the other replicas until ctx ends.
func (h *Hub) Run(ctx context.Context) {
	ps := h.redis.Subscribe(ctx, h.channel)
	defer func() { _ = ps.Close() }()
	messages := ps.ChannelWithSubscriptions()
	for {
		select {
		case <-ctx.Done():
			return
		case m, ok := <-messages:
			if !ok {
				return
			}
			switch m := m.(type) {
			case *goredis.Subscription: // the first connection, or a new one: something may have been missed
				h.refreshAll()
			case *goredis.Message:
				var c watering.Change
				if err := json.Unmarshal([]byte(m.Payload), &c); err != nil {
					h.logger.WarnContext(ctx, "unreadable change from Redis", "error", err)
					continue
				}
				h.deliver(c)
			}
		}
	}
}

// Notify tells all replicas. Without Redis, at least the streams of this one hear of it.
func (h *Hub) Notify(ctx context.Context, c watering.Change) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), publishTimeout)
	defer cancel()
	data, err := json.Marshal(c)
	if err == nil {
		err = h.redis.Publish(ctx, h.channel, data).Err()
	}
	if err != nil {
		h.logger.WarnContext(ctx, "a change was not passed on to other replicas", "error", err)
		h.deliver(c)
	}
}

func (h *Hub) deliver(c watering.Change) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, s := range h.subs[c.AccountID] {
		s.add(c)
	}
}

func (h *Hub) refreshAll() {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, subs := range h.subs {
		for _, s := range subs {
			s.refresh()
		}
	}
}

// Subscribe watches an account until Close. The user's oldest subscription ends when there are too many. After Shutdown
// a new subscription has ended already.
func (h *Hub) Subscribe(accountID, userID uuid.UUID) *Subscription {
	s := &Subscription{C: make(chan struct{}, 1), Ended: make(chan struct{}), hub: h, account: accountID, user: userID}
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closed {
		close(s.Ended)
		return s
	}
	h.subs[accountID] = append(h.subs[accountID], s)
	var mine []*Subscription
	for _, other := range h.subs[accountID] {
		if other.user == userID {
			mine = append(mine, other)
		}
	}
	if len(mine) > maxPerUser {
		h.remove(mine[0])
	}
	return s
}

// remove ends a subscription. Call it with the lock held.
func (h *Hub) remove(s *Subscription) {
	subs := h.subs[s.account]
	i := slices.Index(subs, s)
	if i < 0 {
		return
	}
	close(s.Ended)
	if subs = slices.Delete(subs, i, i+1); len(subs) == 0 {
		delete(h.subs, s.account)
	} else {
		h.subs[s.account] = subs
	}
}

// Shutdown ends every stream, so that the HTTP server doesn't wait for them.
func (h *Hub) Shutdown() {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.closed = true
	for _, subs := range h.subs {
		for _, s := range slices.Clone(subs) {
			h.remove(s)
		}
	}
}

// Subscription collects changes until the stream takes them, so a slow stream holds nobody up and misses nothing.
type Subscription struct {
	// C receives a value when there is something to Take.
	C chan struct{}
	// Ended is closed when the stream should end.
	Ended chan struct{}

	hub           *Hub
	account, user uuid.UUID

	mu      sync.Mutex
	pending News
}

// News is what changed since the last look.
type News struct {
	// All: read everything again.
	All      bool
	Devices  []uuid.UUID
	Commands []uuid.UUID
}

func (s *Subscription) add(c watering.Change) {
	s.mu.Lock()
	if c.Device {
		s.pending.Devices = appendNew(s.pending.Devices, c.DeviceID)
	}
	for _, id := range c.Commands {
		s.pending.Commands = appendNew(s.pending.Commands, id)
	}
	s.mu.Unlock()
	s.wake()
}

func (s *Subscription) refresh() {
	s.mu.Lock()
	s.pending.All = true
	s.mu.Unlock()
	s.wake()
}

func (s *Subscription) wake() {
	select {
	case s.C <- struct{}{}:
	default:
	}
}

func (s *Subscription) Take() News {
	s.mu.Lock()
	defer s.mu.Unlock()
	n := s.pending
	s.pending = News{}
	return n
}

func (s *Subscription) Close() {
	s.hub.mu.Lock()
	defer s.hub.mu.Unlock()
	s.hub.remove(s)
}

func appendNew(ids []uuid.UUID, id uuid.UUID) []uuid.UUID {
	if slices.Contains(ids, id) {
		return ids
	}
	return append(ids, id)
}
