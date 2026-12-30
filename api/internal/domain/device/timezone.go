package device

import (
	_ "embed"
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

// PosixTimeZone translates a name such as "Europe/London" into the POSIX string that the device needs.
func PosixTimeZone(name string) (posix string, ok bool) {
	posix, ok = posixByName()[name]
	return posix, ok
}
