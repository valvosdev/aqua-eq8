package realtime

import (
	"context"
	"sync"

	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
	"go.uber.org/fx"
)

// Module starts before whatever makes changes and stops after it.
var Module = fx.Module("realtime",
	fx.Provide(
		NewHub,
		func(h *Hub) watering.Notifier { return h },
	),
	fx.Invoke(func(lc fx.Lifecycle, h *Hub) {
		ctx, cancel := context.WithCancel(context.Background())
		var wg sync.WaitGroup
		lc.Append(fx.Hook{
			OnStart: func(context.Context) error { wg.Go(func() { h.Run(ctx) }); return nil },
			OnStop:  func(context.Context) error { cancel(); wg.Wait(); return nil },
		})
	}),
)
