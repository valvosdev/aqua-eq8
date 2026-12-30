// Command device adds a controller to a user's account, until that can be done in the app. It needs only the AQUA_DB_*
// settings.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/db"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/logging"
	"github.com/valvosdev/aqua-eq8/api/internal/domain"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
	"github.com/valvosdev/aqua-eq8/api/internal/storage/postgres"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "device not added:", err)
		os.Exit(1)
	}
}

func run() error {
	email := flag.String("email", "", "the owner's sign-in address")
	tenant := flag.String("tenant", "", "the tenant id stored on the device")
	id := flag.String("device", "", "the device id stored on the device")
	name := flag.String("name", "", "what the app calls it")
	master := flag.Int("master", 0, "the master zone, 0 for none")
	delay := flag.Int("master-delay", 5, "seconds between opening the master and a zone")
	flag.Parse()

	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	settings, err := config.NewDatabase()
	if err != nil {
		return err
	}
	conn, err := db.NewPostgres(&config.Config{Db: *settings}, logging.New(os.Stderr, "warn"))
	if err != nil {
		return err
	}
	users := postgres.NewAuthenticationStore(conn)
	u, err := users.UserByEmail(ctx, strings.ToLower(strings.TrimSpace(*email)))
	if errors.Is(err, domain.ErrNotFound) {
		return errors.New("nobody has signed up with this -email")
	} else if err != nil {
		return err
	}
	a, _, err := users.AccountOf(ctx, u.ID)
	if errors.Is(err, domain.ErrNotFound) {
		return errors.New("this user hasn't confirmed the email address yet")
	} else if err != nil {
		return err
	}
	d, err := device.New(a.ID, device.Address{Tenant: *tenant, Device: *id}, *name, *master, *delay)
	if err != nil {
		return err
	}
	if err := postgres.NewWateringStore(conn).AddDevice(ctx, d); err != nil {
		return err
	}
	fmt.Println("added", d.ID)
	return nil
}
