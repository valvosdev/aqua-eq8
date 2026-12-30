package device

import (
	_ "embed"
	"slices"
	"strings"
	"sync"
)

//go:generate go run timezones_gen.go

//go:embed timezones.txt
var timeZones string

var posixByName = sync.OnceValue(func() map[string]string {
	out := map[string]string{}
	for line := range strings.Lines(timeZones) {
		name, posix, _ := strings.Cut(strings.TrimSpace(line), " ")
		out[name] = posix
	}
	return out
})

// regions are the time zones that are named after places. The others are old names and fixed offsets, which have no summer
// time.
var regions = []string{"Africa/", "America/", "Antarctica/", "Arctic/", "Asia/", "Atlantic/", "Australia/", "Europe/", "Indian/", "Pacific/"}

// TimeZones are the names to choose from, in alphabetical order.
var TimeZones = sync.OnceValue(func() []string {
	out := []string{"UTC"}
	for name := range posixByName() {
		if slices.ContainsFunc(regions, func(region string) bool { return strings.HasPrefix(name, region) }) {
			out = append(out, name)
		}
	}
	slices.Sort(out)
	return out
})

// PosixTimeZone translates a name such as "Europe/London" into the POSIX string that the device needs.
func PosixTimeZone(name string) (posix string, ok bool) {
	posix, ok = posixByName()[name]
	return posix, ok
}
