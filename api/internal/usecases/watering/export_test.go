package watering

import (
	"context"

	"github.com/google/uuid"
)

// WaitFor returns when the device's jobs so far are finished.
func (s *ServiceImpl) WaitFor(device uuid.UUID) {
	_ = s.lanes.Do(context.Background(), device, func(context.Context) error { return nil })
}
