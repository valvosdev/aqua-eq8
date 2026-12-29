package device

import (
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestNewRefusesWhatCannotWork(t *testing.T) {
	for name, tc := range map[string]struct {
		address       Address
		name          string
		master, delay int
		ok            bool
	}{
		"good":              {Address{"0001", "1003"}, "Garden", 1, 5, true},
		"no master":         {Address{"0001", "1003"}, "Garden", 0, 0, true},
		"every device":      {Address{"0001", "+"}, "Garden", 0, 5, false},
		"everything":        {Address{"#", "1"}, "Garden", 0, 5, false},
		"other topic":       {Address{"0001", "1/zone"}, "Garden", 0, 5, false},
		"no id":             {Address{"", "1"}, "Garden", 0, 5, false},
		"id longer than 63": {Address{"1", strings.Repeat("1", 64)}, "Garden", 0, 5, false},
		"no name":           {Address{"1", "1"}, " ", 0, 5, false},
		"master 9":          {Address{"1", "1"}, "Garden", 9, 5, false},
		"negative delay":    {Address{"1", "1"}, "Garden", 1, -1, false},
	} {
		d, err := New(uuid.New(), tc.address, tc.name, tc.master, tc.delay)
		if (err == nil) != tc.ok {
			t.Errorf("%s: err = %v", name, err)
		}
		if err == nil && (len(d.Zones) != 8 || d.HasMaster() != (tc.master > 0)) {
			t.Errorf("%s: %+v", name, d.Zones)
		}
	}
}
