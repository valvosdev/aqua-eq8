package mailer

import (
	"bytes"
	"embed"
	htmltemplate "html/template"
	texttemplate "text/template"
	"time"
)

//go:embed templates
var files embed.FS

var (
	verifyText = texttemplate.Must(texttemplate.ParseFS(files, "templates/verify.txt"))
	verifyHTML = htmltemplate.Must(htmltemplate.ParseFS(files, "templates/verify.html"))
)

// VerificationCode is the email that confirms an address. It doesn't greet by name: anyone can type any name and any
// address into the sign-up form, and we would deliver their text to a stranger.
func VerificationCode(to, code string, ttl time.Duration) (Message, error) {
	data := map[string]any{"Code": code, "Minutes": int(ttl.Minutes())}
	var text, html bytes.Buffer
	if err := verifyText.Execute(&text, data); err != nil {
		return Message{}, err
	}
	if err := verifyHTML.Execute(&html, data); err != nil {
		return Message{}, err
	}
	return Message{To: to, Subject: "Confirm your email for Aqua:eq8", Text: text.String(), HTML: html.String()}, nil
}
