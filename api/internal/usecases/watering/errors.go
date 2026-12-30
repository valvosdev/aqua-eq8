package watering

import "github.com/valvosdev/aqua-eq8/api/infrastructure/apperr"

var (
	ErrDeviceNotFound  = apperr.New(apperr.NotFound, "device_not_found", "This controller doesn't exist.")
	ErrZoneNotFound    = apperr.New(apperr.NotFound, "zone_not_found", "This zone doesn't exist.")
	ErrCommandNotFound = apperr.New(apperr.NotFound, "command_not_found", "This command doesn't exist.")

	ErrScheduleNotFound = apperr.New(apperr.NotFound, "schedule_not_found", "A controller has schedules 1 to 4.")
	ErrInvalidSchedule  = apperr.New(apperr.Validation, "invalid_schedule", "Something in this schedule isn't possible.")

	ErrInvalidZoneName = apperr.New(apperr.Validation, "invalid_zone_name", "A zone's name can have up to 40 characters.")

	ErrInvalidDuration = apperr.New(apperr.Validation, "invalid_duration", "Choose how long to water, up to the zone's limit.")
	ErrInvalidKey      = apperr.New(apperr.Validation, "invalid_idempotency_key", "The Idempotency-Key is longer than 100 characters.")

	ErrNotAllowed = apperr.New(apperr.Forbidden, "not_allowed", "You can look, but not change anything.")

	ErrAlreadyOn = apperr.New(apperr.Conflict, "zone_already_on", "This zone is already on.")
	ErrStarting  = apperr.New(apperr.Conflict, "zone_starting", "This zone is already starting.")
	ErrIsMaster  = apperr.New(apperr.Conflict, "zone_is_master", "The master valve opens by itself with any other zone.")
	ErrKeyReused = apperr.New(apperr.Conflict, "idempotency_key_reused", "This Idempotency-Key was used for another command.")

	ErrDeviceBusy        = apperr.New(apperr.TooManyRequests, "device_busy", "Too many commands for this controller. Try again in a moment.")
	ErrBrokerUnavailable = apperr.New(apperr.Unavailable, "broker_unavailable", "The controller can't be reached at the moment.")
)
