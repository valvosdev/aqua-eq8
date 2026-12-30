//go:build ignore

// Writes timezones.txt from this computer's time zone files: each name with the POSIX string at the end of its file.
// Run it on an up-to-date system. Go's own copy can be a year old, and countries change their rules.
package main

import (
	"bytes"
	"fmt"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

func main() {
	root, err := filepath.EvalSymlinks("/usr/share/zoneinfo")
	if err != nil {
		log.Fatal(err)
	}
	var out []string
	err = filepath.WalkDir(root, func(path string, f fs.DirEntry, err error) error {
		if err != nil || f.IsDir() {
			return err
		}
		name, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		data, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		// Linux has extra copies in posix/ and right/.
		if !bytes.HasPrefix(data, []byte("TZif")) || slices.Contains([]string{"Factory", "posixrules", "localtime"}, name) ||
			strings.HasPrefix(name, "posix/") || strings.HasPrefix(name, "right/") {
			return nil
		}
		lines := bytes.Split(data, []byte("\n"))
		posix := string(lines[len(lines)-2])                                // the file ends with "\n<posix>\n"
		if posix == "" || len(posix) > 63 || len(lines[len(lines)-1]) > 0 { // 63 fit on the device
			return fmt.Errorf("%s: %q", name, posix)
		}
		out = append(out, fmt.Sprintf("%s %s\n", name, posix))
		return nil
	})
	if err != nil {
		log.Fatal(err)
	}
	slices.Sort(out)
	if err := os.WriteFile("timezones.txt", []byte(strings.Join(out, "")), 0o644); err != nil {
		log.Fatal(err)
	}
}
