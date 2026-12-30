#!/bin/sh
# Test certificates for the local broker. Never use these anywhere else: the keys are readable by everyone on this machine.
set -eu
cd /certs
if [ -f complete ]; then
  echo "certificates exist"
  exit 0
fi

openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 3650 -subj "/CN=aqua-eq8 local CA" -keyout ca.key -out ca.crt

sign() { # name, common name, extensions
  openssl req -newkey rsa:2048 -nodes -sha256 -subj "/CN=$2" -keyout "$1.key" -out "$1.csr"
  printf '%s\n' "$3" > "$1.ext"
  openssl x509 -req -sha256 -days 3650 -in "$1.csr" -CA ca.crt -CAkey ca.key -CAcreateserial -extfile "$1.ext" -out "$1.crt"
  rm "$1.csr" "$1.ext"
}
sign server mosquitto "subjectAltName=DNS:localhost,DNS:mosquitto,IP:127.0.0.1"
sign client api "extendedKeyUsage=clientAuth"

chmod 644 ./*.key ./*.crt
touch complete
