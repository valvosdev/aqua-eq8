package authentication

import (
	"context"
	"log/slog"
	"sync"
)

// background runs work that a request doesn't wait for. Close waits for it when the API stops.
type background struct {
	logger *slog.Logger
	wg     sync.WaitGroup
	slots  chan struct{}
}

func newBackground(logger *slog.Logger) *background {
	return &background{logger: logger, slots: make(chan struct{}, 32)}
}

// Go starts work. It waits only when too much is running already. The work outlives the request but keeps its
// correlation id.
func (b *background) Go(ctx context.Context, work func(context.Context)) {
	select {
	case b.slots <- struct{}{}:
	case <-ctx.Done():
		return
	}
	b.wg.Go(func() {
		defer func() { <-b.slots }()
		ctx := context.WithoutCancel(ctx)
		defer func() {
			if p := recover(); p != nil { // unlike in a request, it would end the whole API
				b.logger.ErrorContext(ctx, "background work panicked", "panic", p)
			}
		}()
		work(ctx)
	})
}

func (b *background) Close(ctx context.Context) error {
	done := make(chan struct{})
	go func() { b.wg.Wait(); close(done) }()
	select {
	case <-done:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}
