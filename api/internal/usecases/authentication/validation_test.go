package authentication

import (
	"errors"
	"strings"
	"testing"
)

func TestParseName(t *testing.T) {
	for in, want := range map[string]string{
		"  Ana Pop ": "Ana Pop", "Ștefan": "Ștefan", strings.Repeat("ș", 100): strings.Repeat("ș", 100),
		"": "", "   ": "", "Ana\nBcc: x": "", strings.Repeat("a", 101): "",
	} {
		got, err := parseName(in)
		if got != want || (want == "") != errors.Is(err, ErrInvalidName) {
			t.Errorf("%q: got %q, %v", in, got, err)
		}
	}
}

func TestParseEmail(t *testing.T) {
	for in, want := range map[string]string{
		" Ana.Pop@Example.COM ": "ana.pop@example.com", "a+b@x.co": "a+b@x.co",
		"": "", "ana": "", "ana@": "", "@x.com": "", "ana@localhost": "", "ana@[1.2.3.4]": "", "a b@x.com": "",
		"Ana <ana@x.com>": "", "ana@x.com, b@x.com": "", "ana@x.com\r\nBcc: b@x.com": "", "ană@x.com": "",
		strings.Repeat("a", 250) + "@x.com": "",
	} {
		got, err := parseEmail(in)
		if got != want || (want == "") != errors.Is(err, ErrInvalidEmail) {
			t.Errorf("%q: got %q, %v", in, got, err)
		}
	}
}

func TestValidatePassword(t *testing.T) {
	for in, want := range map[string]error{
		"12345678": nil, "șșșșșșșș": nil, strings.Repeat("a", 72): nil,
		"1234567": ErrPasswordTooShort, strings.Repeat("a", 73): ErrPasswordTooLong, strings.Repeat("ș", 37): ErrPasswordTooLong,
		"ANA@example.com": ErrPasswordIsEmail,
	} {
		if err := validatePassword(in, "ana@example.com"); !errors.Is(err, want) {
			t.Errorf("%q: got %v, want %v", in, err, want)
		}
	}
}
