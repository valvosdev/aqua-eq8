package watering

import (
	"context"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
)

// RenameZones changes the names of these zones, all or none. An empty name goes back to the zone's number.
func (s *ServiceImpl) RenameZones(ctx context.Context, who Caller, deviceID uuid.UUID, names map[int]string) (*device.Device, error) {
	if _, err := s.Device(ctx, who, deviceID); err != nil {
		return nil, err
	}
	if !who.mayWater() {
		return nil, ErrNotAllowed
	}
	err := s.inTx(ctx, func(tx Store) error {
		d, err := tx.LockDevice(ctx, deviceID)
		if err != nil {
			return orNotFound(err, ErrDeviceNotFound)
		}
		for number, name := range names {
			z := d.Zone(number)
			if z == nil {
				return ErrZoneNotFound
			}
			name = strings.TrimSpace(name)
			if !utf8.ValidString(name) || utf8.RuneCountInString(name) > device.MaxZoneName || strings.ContainsFunc(name, unicode.IsControl) {
				return ErrInvalidZoneName.With(map[string]any{"number": number})
			}
			if name == "" {
				name = device.DefaultZoneName(number)
			}
			if z.Name == name {
				continue
			}
			z.Name = name
			if err := tx.SaveZone(ctx, z); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return s.Device(ctx, who, deviceID)
}
