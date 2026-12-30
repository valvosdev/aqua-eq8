package device

import (
	"strings"
	"testing"
	"time"
)

func TestPosixTimeZone(t *testing.T) {
	for name, want := range map[string]string{
		"Europe/London":  "GMT0BST,M3.5.0/1,M10.5.0",
		"Asia/Calcutta":  "IST-5:30", // an old name that phones still use
		"UTC":            "UTC0",
		"":               "",
		"Europe":         "",
		"europe/london":  "",
		"GMT0BST,M3.5.0": "",
	} {
		if got, ok := PosixTimeZone(name); got != want || ok != (want != "") {
			t.Errorf("%q: %q, %v", name, got, ok)
		}
	}
	if len(posixByName()) < 400 {
		t.Errorf("only %d time zones", len(posixByName()))
	}
	for name, posix := range posixByName() {
		// UTC is also what location takes for a string it can't read.
		if location(posix) == time.UTC || len(posix) > 63 || strings.ContainsAny(posix, " \"\\") {
			t.Errorf("%s: %q", name, posix)
		}
	}
}
