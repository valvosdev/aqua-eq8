package postgres

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/valvosdev/aqua-eq8/api/internal/domain/device"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/pairing"
	"github.com/valvosdev/aqua-eq8/api/internal/usecases/watering"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// activityLength is how many runs a device comes with.
const activityLength = 10

// WateringStore keeps devices, zones and commands in PostgreSQL.
type WateringStore struct{ db *gorm.DB }

var (
	_ watering.Store = (*WateringStore)(nil)
	_ pairing.Store  = (*WateringStore)(nil)
)

func NewWateringStore(db *gorm.DB) *WateringStore { return &WateringStore{db} }

func (s *WateringStore) InTx(ctx context.Context, fn func(watering.Store) error) error {
	return s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error { return fn(&WateringStore{tx}) })
}

// AddDevice saves a new device with its zones. It isn't part of watering.Store: only cmd/device adds devices this way.
func (s *WateringStore) AddDevice(ctx context.Context, d *device.Device) error {
	return wrap("add device", s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error { return tx.Create(d).Error }))
}

// AddFirstDevice does the same for an account without a device. Otherwise it returns pairing.ErrDeviceExists.
func (s *WateringStore) AddFirstDevice(ctx context.Context, d *device.Device) error {
	return s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		// Locking the account: two requests at once must not both find no device.
		var a struct{ ID uuid.UUID }
		err := tx.Table("accounts").Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ?", d.AccountID).Select("id").Take(&a).Error
		if err != nil {
			return wrap("lock account", err)
		}
		var count int64
		if err := tx.Model(&device.Device{}).Where("account_id = ?", d.AccountID).Count(&count).Error; err != nil {
			return wrap("count devices", err)
		}
		if count > 0 {
			return pairing.ErrDeviceExists
		}
		var l device.Location
		if err := tx.Where("account_id = ? AND id = ?", d.AccountID, d.LocationID).Take(&l).Error; err != nil {
			return wrap("find location", err)
		}
		if err := tx.Create(d).Error; err != nil {
			return wrap("add device", err)
		}
		d.Location = &l
		return nil
	})
}

func byNumber(db *gorm.DB) *gorm.DB { return db.Order("number") }

func bySlot(db *gorm.DB) *gorm.DB { return db.Order("slot") }

func (s *WateringStore) Devices(ctx context.Context, accountID uuid.UUID) ([]device.Device, error) {
	var out []device.Device
	err := s.db.WithContext(ctx).Preload("Zones", byNumber).Preload("Schedules", bySlot).Preload("Location").Where("account_id = ?", accountID).Order("created_at, id").Find(&out).Error
	if err != nil {
		return nil, wrap("list devices", err)
	}
	return out, s.addActivity(ctx, out)
}

// addActivity reads the latest runs of all these devices at once.
func (s *WateringStore) addActivity(ctx context.Context, devices []device.Device) error {
	if len(devices) == 0 {
		return nil
	}
	at := make(map[uuid.UUID]*device.Device, len(devices))
	ids := make([]uuid.UUID, len(devices))
	for i := range devices {
		ids[i] = devices[i].ID
		at[ids[i]] = &devices[i]
	}
	var runs []device.ZoneRun
	err := s.db.WithContext(ctx).Raw(`
		SELECT r.*, u.name AS user_name
		FROM devices d
		JOIN LATERAL (SELECT * FROM zone_runs WHERE device_id = d.id ORDER BY started_at DESC, id LIMIT @limit) r ON true
		LEFT JOIN users u ON u.id = r.user_id
		WHERE d.id IN @ids
		ORDER BY r.started_at DESC, r.id`, map[string]any{"limit": activityLength, "ids": ids}).Scan(&runs).Error
	for _, r := range runs {
		d := at[r.DeviceID]
		d.Activity = append(d.Activity, r)
	}
	return wrap("list runs", err)
}

func (s *WateringStore) Device(ctx context.Context, accountID, id uuid.UUID) (*device.Device, error) {
	d, err := findDevice(s.db.WithContext(ctx).Where("account_id = ? AND id = ?", accountID, id))
	if err != nil {
		return nil, err
	}
	one := []device.Device{*d}
	return &one[0], s.addActivity(ctx, one)
}

func (s *WateringStore) LockDevice(ctx context.Context, id uuid.UUID) (*device.Device, error) {
	return s.lock(ctx, "id = ?", id)
}

func (s *WateringStore) LockDeviceByAddress(ctx context.Context, a device.Address) (*device.Device, error) {
	return s.lock(ctx, "mqtt_tenant_id = ? AND mqtt_device_id = ?", a.Tenant, a.Device)
}

// lock takes the lock first and reads the zones afterwards, so it sees what the previous holder wrote. NO KEY UPDATE
// doesn't stop others from adding rows that refer to the device.
func (s *WateringStore) lock(ctx context.Context, where string, args ...any) (*device.Device, error) {
	return findDevice(s.db.WithContext(ctx).Clauses(clause.Locking{Strength: "NO KEY UPDATE"}).Where(where, args...))
}

func findDevice(db *gorm.DB) (*device.Device, error) {
	var d device.Device
	if err := db.Preload("Zones", byNumber).Preload("Schedules", bySlot).Preload("Location").Take(&d).Error; err != nil {
		return nil, wrap("find device", err)
	}
	return &d, nil
}

func (s *WateringStore) SaveSeen(ctx context.Context, deviceID uuid.UUID, at time.Time) error {
	return wrap("save last seen", s.db.WithContext(ctx).Model(&device.Device{}).Where("id = ?", deviceID).Update("last_seen_at", at).Error)
}

func (s *WateringStore) SaveOnline(ctx context.Context, deviceID uuid.UUID, online bool) error {
	return wrap("save online", s.db.WithContext(ctx).Model(&device.Device{}).Where("id = ?", deviceID).Update("online", online).Error)
}

func (s *WateringStore) SaveZone(ctx context.Context, z *device.Zone) error {
	return wrap("save zone", s.db.WithContext(ctx).Save(z).Error)
}

func (s *WateringStore) SaveSchedule(ctx context.Context, x *device.Schedule) error {
	return wrap("save schedule", s.db.WithContext(ctx).Save(x).Error)
}

func (s *WateringStore) SaveTimeZone(ctx context.Context, deviceID uuid.UUID, zone string) error {
	return wrap("save time zone", s.db.WithContext(ctx).Model(&device.Device{}).Where("id = ?", deviceID).Update("time_zone", zone).Error)
}

func (s *WateringStore) SaveClockSend(ctx context.Context, d *device.Device) error {
	return wrap("save time zone to send", s.db.WithContext(ctx).Model(&device.Device{}).Where("id = ?", d.ID).
		Updates(map[string]any{"clock_send_at": d.ClockSendAt, "clock_attempts": d.ClockAttempts}).Error)
}

func (s *WateringStore) RunsSince(ctx context.Context, deviceIDs []uuid.UUID, since time.Time) ([]device.ZoneRun, error) {
	var out []device.ZoneRun
	err := s.db.WithContext(ctx).Omit("UserName").Where("device_id IN ? AND started_at >= ?", deviceIDs, since).Find(&out).Error
	return out, wrap("list runs since", err)
}

func (s *WateringStore) AddRun(ctx context.Context, r *device.ZoneRun) error {
	return wrap("add run", s.db.WithContext(ctx).Clauses(clause.OnConflict{DoNothing: true}).Create(r).Error)
}

func (s *WateringStore) EndRun(ctx context.Context, deviceID uuid.UUID, zone int, at time.Time) error {
	return wrap("end run", s.db.WithContext(ctx).Model(&device.ZoneRun{}).
		Where("device_id = ? AND zone_number = ? AND ended_at IS NULL", deviceID, zone).Update("ended_at", at).Error)
}

func (s *WateringStore) AddCommand(ctx context.Context, c *device.Command) error {
	return wrap("add command", s.db.WithContext(ctx).Create(c).Error)
}

func (s *WateringStore) SaveCommand(ctx context.Context, c *device.Command) error {
	return wrap("save command", s.db.WithContext(ctx).Save(c).Error)
}

func (s *WateringStore) MarkSent(ctx context.Context, id uuid.UUID) error {
	return wrap("mark command sent", s.db.WithContext(ctx).Model(&device.Command{}).
		Where("id = ? AND status = ?", id, device.Pending).Update("status", device.Sent).Error)
}

func (s *WateringStore) Command(ctx context.Context, accountID, id uuid.UUID) (*device.Command, error) {
	return findCommand(s.db.WithContext(ctx).
		Where("id = ? AND device_id IN (SELECT id FROM devices WHERE account_id = ?)", id, accountID))
}

func (s *WateringStore) CommandByKey(ctx context.Context, userID uuid.UUID, key string) (*device.Command, error) {
	return findCommand(s.db.WithContext(ctx).Where("user_id = ? AND idempotency_key = ?", userID, key))
}

func findCommand(db *gorm.DB) (*device.Command, error) {
	var c device.Command
	if err := db.Take(&c).Error; err != nil {
		return nil, wrap("find command", err)
	}
	return &c, nil
}

func (s *WateringStore) OpenCommands(ctx context.Context, deviceID uuid.UUID) ([]device.Command, error) {
	var out []device.Command
	err := s.db.WithContext(ctx).Where("device_id = ? AND status IN ('pending', 'sent')", deviceID).Order("created_at, id").Find(&out).Error
	return out, wrap("list open commands", err)
}

func (s *WateringStore) DevicesWithWork(ctx context.Context, now time.Time) ([]uuid.UUID, error) {
	var out []uuid.UUID
	err := s.db.WithContext(ctx).Raw(`
		SELECT device_id FROM commands WHERE status IN ('pending', 'sent') AND expires_at <= @now
		UNION
		SELECT device_id FROM zones WHERE close_at <= @now
		UNION
		SELECT device_id FROM schedules WHERE send_at <= @now
		UNION
		SELECT id FROM devices WHERE clock_send_at <= @now`, map[string]any{"now": now}).Scan(&out).Error
	return out, wrap("list devices with work", err)
}
