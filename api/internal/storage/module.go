package storage

import (
	"github.com/valvosdev/aqua-eq8/api/internal/storage/postgres"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/authentication"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/locations"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/pairing"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
	"go.uber.org/fx"
	"gorm.io/gorm"
)

var Module = fx.Module(
	"storage",
	fx.Provide(
		fx.Annotate(postgres.NewAuthenticationStore, fx.As(new(authentication.Store))),
		fx.Annotate(postgres.NewLocationStore, fx.As(new(locations.Store))),
		fx.Annotate(postgres.NewWateringStore, fx.As(new(watering.Store)), fx.As(new(pairing.Store))),
	),
)

// As constructor wraps the generic repository factory into a type-safe signature for Uber/Fx
func As[TEntity postgres.Entity](factory func(*gorm.DB) postgres.Repository[TEntity]) any {
	return func(db *gorm.DB) postgres.Repository[TEntity] {
		return factory(db)
	}
}
