package watering

import (
	"context"
	"log/slog"
	"sync"
	"time"

	"github.com/google/uuid"
)

// maxWaiting is how many jobs may wait for one device.
const maxWaiting = 16

// lanes runs the jobs of one device one after another, in the order they came, and different devices side by side. A
// device has a goroutine only while it has work.
type lanes struct {
	logger  *slog.Logger
	timeout time.Duration // per job

	mu      sync.Mutex
	waiting map[uuid.UUID][]func()
	closed  bool
	wg      sync.WaitGroup
}

func newLanes(logger *slog.Logger, timeout time.Duration) *lanes {
	return &lanes{logger: logger, timeout: timeout, waiting: map[uuid.UUID][]func(){}}
}

// Do runs the job and waits for it. The job runs even if the caller leaves: a "stop" counts although the app was closed.
func (l *lanes) Do(ctx context.Context, device uuid.UUID, job func(context.Context) error) error {
	var err error
	done := make(chan struct{})
	if !l.add(ctx, device, func(ctx context.Context) { err = job(ctx) }, func() { close(done) }) {
		return ErrDeviceBusy
	}
	<-done
	return err
}

// add puts a job at the end of the device's lane. It returns false when the lane is full or the API is stopping.
func (l *lanes) add(ctx context.Context, device uuid.UUID, job func(context.Context), done func()) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	queue, running := l.waiting[device]
	if l.closed || len(queue) >= maxWaiting {
		return false
	}
	l.waiting[device] = append(queue, func() {
		defer done()
		ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), l.timeout)
		defer cancel()
		job(ctx)
	})
	if !running {
		l.wg.Go(func() { l.run(device) })
	}
	return true
}

func (l *lanes) run(device uuid.UUID) {
	for {
		l.mu.Lock()
		queue := l.waiting[device]
		if len(queue) == 0 {
			delete(l.waiting, device)
			l.mu.Unlock()
			return
		}
		l.waiting[device] = queue[1:]
		l.mu.Unlock()
		l.safely(queue[0])
	}
}

func (l *lanes) safely(job func()) {
	defer func() {
		if p := recover(); p != nil { // unlike in a request, it would end the whole API
			l.logger.Error("a command panicked", "panic", p)
		}
	}()
	job()
}

// Close takes no new jobs and waits for the ones it has.
func (l *lanes) Close(ctx context.Context) error {
	l.mu.Lock()
	l.closed = true
	l.mu.Unlock()
	done := make(chan struct{})
	go func() { l.wg.Wait(); close(done) }()
	select {
	case <-done:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}
