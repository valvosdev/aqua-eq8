package realtime

import (
	"context"
	"io"
	"os"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	goredis "github.com/redis/go-redis/v9"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/logging"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
)

// replica is a hub with its own connection to the test Redis.
func replica(t *testing.T, channel, name string) *Hub {
	t.Helper()
	address := os.Getenv("AQUA_TEST_REDIS_ADDRESS")
	if address == "" {
		if os.Getenv("CI") != "" {
			t.Fatal("AQUA_TEST_REDIS_ADDRESS is not set")
		}
		t.Skip("AQUA_TEST_REDIS_ADDRESS is not set; use `make test`")
	}
	client := goredis.NewClient(&goredis.Options{Addr: address, ClientName: name})
	h := NewHub(client, logging.New(io.Discard, "error"))
	h.channel = channel
	ctx, cancel := context.WithCancel(context.Background())
	var wg sync.WaitGroup
	wg.Go(func() { h.Run(ctx) })
	t.Cleanup(func() { cancel(); wg.Wait(); _ = client.Close() })
	return h
}

func next(t *testing.T, s *Subscription) News {
	t.Helper()
	select {
	case <-s.C:
		return s.Take()
	case <-time.After(5 * time.Second):
		t.Fatal("nothing came")
		return News{}
	}
}

func nothing(t *testing.T, s *Subscription) {
	t.Helper()
	select {
	case <-s.C:
		t.Fatalf("got %+v", s.Take())
	case <-time.After(200 * time.Millisecond):
	}
}

func ended(s *Subscription) bool {
	select {
	case <-s.Ended:
		return true
	default:
		return false
	}
}

func TestChangesReachEveryReplicaAndOnlyTheAccount(t *testing.T) {
	t.Parallel()
	channel := uuid.NewString()
	a, b := replica(t, channel, "a"), replica(t, channel, "b")
	mine, theirs := uuid.New(), uuid.New()
	here, there, other := a.Subscribe(mine, uuid.New()), b.Subscribe(mine, uuid.New()), b.Subscribe(theirs, uuid.New())
	for _, s := range []*Subscription{here, there, other} {
		if !next(t, s).All { // the hub just connected
			t.Fatal("no full look at the start")
		}
	}
	device, command := uuid.New(), uuid.New()
	a.Notify(t.Context(), watering.Change{AccountID: mine, DeviceID: device, Device: true, Commands: []uuid.UUID{command}})
	for _, s := range []*Subscription{here, there} {
		if n := next(t, s); n.All || !slices.Equal(n.Devices, []uuid.UUID{device}) || !slices.Equal(n.Commands, []uuid.UUID{command}) {
			t.Errorf("got %+v", n)
		}
	}
	nothing(t, other)
}

func TestANewLookAfterRedisWasAway(t *testing.T) {
	t.Parallel()
	name := "test-" + uuid.NewString()
	h := replica(t, uuid.NewString(), name)
	s := h.Subscribe(uuid.New(), uuid.New())
	next(t, s)
	nothing(t, s)
	list, err := h.redis.ClientList(t.Context()).Result()
	if err != nil {
		t.Fatal(err)
	}
	killed := 0
	for line := range strings.Lines(list) {
		if strings.Contains(line, "name="+name) && !strings.Contains(line, " sub=0 ") {
			id := strings.TrimPrefix(strings.Fields(line)[0], "id=")
			if err := h.redis.ClientKillByFilter(t.Context(), "ID", id).Err(); err != nil {
				t.Fatal(err)
			}
			killed++
		}
	}
	if killed != 1 {
		t.Fatalf("cut %d connections", killed)
	}
	if !next(t, s).All {
		t.Error("no full look after the connection was lost")
	}
}

// alone is a hub whose Redis doesn't exist.
func alone(t *testing.T) *Hub {
	client := goredis.NewClient(&goredis.Options{Addr: "127.0.0.1:1", MaxRetries: -1})
	t.Cleanup(func() { _ = client.Close() })
	return NewHub(client, logging.New(io.Discard, "error"))
}

func TestWithoutRedisThisReplicaStillHears(t *testing.T) {
	h, account, one, two := alone(t), uuid.New(), uuid.New(), uuid.New()
	s := h.Subscribe(account, uuid.New())
	for _, id := range []uuid.UUID{one, two, one} { // a slow stream finds each only once
		h.Notify(t.Context(), watering.Change{AccountID: account, DeviceID: id, Device: true})
	}
	if n := next(t, s); !slices.Equal(n.Devices, []uuid.UUID{one, two}) {
		t.Errorf("got %+v", n)
	}
	nothing(t, s)
}

func TestTheOldestStreamOfAUserEnds(t *testing.T) {
	h, account, user := alone(t), uuid.New(), uuid.New()
	other := h.Subscribe(account, uuid.New())
	var mine []*Subscription
	for range maxPerUser + 1 {
		mine = append(mine, h.Subscribe(account, user))
	}
	if !ended(mine[0]) || ended(mine[1]) || ended(other) {
		t.Error("the wrong one ended")
	}
	mine[0].Close() // ended already: no second close
	mine[1].Close()
	h.Shutdown()
	if !ended(other) || !ended(mine[2]) || !ended(h.Subscribe(account, user)) || len(h.subs) != 0 {
		t.Error("something is still open after Shutdown")
	}
}
