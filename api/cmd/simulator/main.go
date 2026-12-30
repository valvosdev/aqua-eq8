// Command simulator is a controller without valves, for developing against a local broker. It uses the API's AQUA_MQTT_*
// settings and refuses to run unless AQUA_ENVIRONMENT is local.
package main

import (
	"context"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/valvosdev/aqua-eq8/api/infrastructure/config"
	"github.com/valvosdev/aqua-eq8/api/infrastructure/logging"
	"github.com/valvosdev/aqua-eq8/api/internal/mqtt"
	"github.com/valvosdev/aqua-eq8/api/internal/simdevice"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run() error {
	var o simdevice.Options
	flag.StringVar(&o.Tenant, "tenant", "", "the device's tenant id")
	flag.StringVar(&o.Device, "device", "", "the device's id")
	flag.IntVar(&o.Master, "master", 0, "the master zone, 0 for none")
	flag.DurationVar(&o.MasterDelay, "master-delay", 5*time.Second, "wait between the master and a zone")
	flag.Parse()
	if o.Tenant == "" || o.Device == "" {
		return fmt.Errorf("-tenant and -device are needed")
	}
	cfg, err := config.NewConfig()
	if err != nil {
		return err
	}
	if !cfg.IsLocal() { // a real device with the same id would lose its connection
		return fmt.Errorf("the simulator only runs with AQUA_ENVIRONMENT=local")
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	if _, err := simdevice.Start(ctx, mqtt.OptionsFrom(cfg), o, logging.New(os.Stdout, cfg.Log.Level)); err != nil {
		return err
	}
	<-ctx.Done()
	return nil
}
