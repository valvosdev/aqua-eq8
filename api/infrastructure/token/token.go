// Package token derives a separate key for each purpose from the one secret the operator sets, so that a token or code
// made for one purpose never passes for another.
package token

import (
	"crypto/hkdf"
	"crypto/sha256"
)

type Purpose string

const (
	Access       Purpose = "access"
	Verification Purpose = "verification"
	Code         Purpose = "code"
	Reset        Purpose = "reset"
)

func Key(secret string, p Purpose) []byte {
	key, err := hkdf.Key(sha256.New, []byte(secret), nil, "aqua-eq8 "+string(p), 32)
	if err != nil {
		panic(err) // only for an impossible key length
	}
	return key
}
