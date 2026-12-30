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
	texts = texttemplate.Must(texttemplate.ParseFS(files, "templates/*.txt"))
	htmls = htmltemplate.Must(htmltemplate.ParseFS(files, "templates/*.html"))
)

// VerificationCode is the email that confirms an address. It doesn't greet by name: anyone can type any name and any
// address into the sign-up form, and we would deliver their text to a stranger.
func VerificationCode(to, code string, ttl time.Duration) (Message, error) {
	return render(to, "Confirm your email for Aqua:eq8", "verify", codeData(code, ttl))
}

// ResetCode is the email with which a forgotten password is replaced.
func ResetCode(to, code string, ttl time.Duration) (Message, error) {
	return render(to, "Reset your Aqua:eq8 password", "reset", codeData(code, ttl))
}

// PasswordChanged tells the owner of an address, so that a change they didn't make doesn't go unnoticed.
func PasswordChanged(to string) (Message, error) {
	return render(to, "Your Aqua:eq8 password was changed", "changed", nil)
}

func codeData(code string, ttl time.Duration) map[string]any {
	return map[string]any{"Code": code, "Minutes": int(ttl.Minutes())}
}

func render(to, subject, template string, data any) (Message, error) {
	var text, html bytes.Buffer
	if err := texts.ExecuteTemplate(&text, template+".txt", data); err != nil {
		return Message{}, err
	}
	if err := htmls.ExecuteTemplate(&html, template+".html", data); err != nil {
		return Message{}, err
	}
	return Message{To: to, Subject: subject, Text: text.String(), HTML: html.String()}, nil
}
