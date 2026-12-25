#!/usr/bin/env bash
# Provided script (not an exercise): regenerates the PEM certificates for lab 2.2, exercise 3.
# The committed .pem files came from this script; you never need to run it for the lab.
#
# Needs OpenSSL 3.4 or newer (for -not_before/-not_after). Git Bash on Windows ships one, and so
# does Ubuntu 26.04. Private keys go to a temporary folder that is deleted at the end, so no key
# is ever committed. Every run makes new keys, so the certificates change but the tests don't.
#
#   bash labs/exercises/2.2-networking/fixtures/tls/make-fixtures.sh
#
# The chain mirrors a public CA: a root (kept offline in real life), an intermediate that signs
# server certificates, and leaves. Validity windows are fixed (2030-2045), so the tests choose
# `now` instead of depending on today's date.
set -euo pipefail
cd "$(dirname "$0")"

keys="$(mktemp -d)"
trap 'rm -rf "$keys"' EXIT

# key <name>: a new P-256 key (the curve most public TLS certificates use).
key() {
  openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$keys/$1.key"
}

# config <name> <common name> <extension lines...>: an OpenSSL config with the subject and one
# [ext] section, so nothing depends on the system's openssl.cnf.
config() {
  local name="$1" cn="$2"
  shift 2
  {
    printf '[req]\ndistinguished_name = dn\nprompt = no\n[dn]\nCN = %s\n[ext]\n' "$cn"
    printf '%s\n' "$@"
  } >"$keys/$name.cnf"
}

# self_signed <name> <serial> <not before> <not after>
self_signed() {
  openssl req -x509 -new -key "$keys/$1.key" -config "$keys/$1.cnf" -extensions ext \
    -set_serial "$2" -not_before "$3" -not_after "$4" -out "$1.pem"
}

# issue <name> <issuer> <serial> <not before> <not after>: <issuer> signs <name>'s request.
issue() {
  openssl req -new -key "$keys/$1.key" -config "$keys/$1.cnf" -out "$keys/$1.csr"
  openssl x509 -req -in "$keys/$1.csr" -CA "$2.pem" -CAkey "$keys/$2.key" \
    -extfile "$keys/$1.cnf" -extensions ext \
    -set_serial "$3" -not_before "$4" -not_after "$5" -out "$1.pem"
}

CA_EXT=(
  'basicConstraints = critical, CA:TRUE'
  'keyUsage = critical, keyCertSign, cRLSign'
  'subjectKeyIdentifier = hash'
)
INTERMEDIATE_EXT=(
  'basicConstraints = critical, CA:TRUE, pathlen:0'
  'keyUsage = critical, keyCertSign, cRLSign'
  'subjectKeyIdentifier = hash'
  'authorityKeyIdentifier = keyid:always'
)
SERVER_EXT=(
  'basicConstraints = critical, CA:FALSE'
  'keyUsage = critical, digitalSignature'
  'extendedKeyUsage = serverAuth'
  'subjectKeyIdentifier = hash'
  'authorityKeyIdentifier = keyid:always'
)

# The trusted chain.
key root
config root 'Lab Root CA' "${CA_EXT[@]}"
self_signed root 1 20300101000000Z 20450101000000Z

key intermediate
config intermediate 'Lab Intermediate CA' "${INTERMEDIATE_EXT[@]}"
issue intermediate root 2 20300101000000Z 20400101000000Z

# The same intermediate (same name and key) re-issued with a short validity, the way a CA
# renews an intermediate. Leaves signed by the intermediate verify against either one.
config intermediate-expiring 'Lab Intermediate CA' "${INTERMEDIATE_EXT[@]}"
openssl req -new -key "$keys/intermediate.key" -config "$keys/intermediate-expiring.cnf" \
  -out "$keys/intermediate-expiring.csr"
openssl x509 -req -in "$keys/intermediate-expiring.csr" -CA root.pem -CAkey "$keys/root.key" \
  -extfile "$keys/intermediate-expiring.cnf" -extensions ext \
  -set_serial 3 -not_before 20300101000000Z -not_after 20310630235959Z -out intermediate-expiring.pem

key leaf
config leaf 'api.example.test' "${SERVER_EXT[@]}" 'subjectAltName = DNS:api.example.test, IP:127.0.0.1'
issue leaf intermediate 10 20310101000000Z 20320101000000Z

key wildcard
config wildcard '*.example.test' "${SERVER_EXT[@]}" 'subjectAltName = DNS:*.example.test'
issue wildcard intermediate 11 20310101000000Z 20320101000000Z

# Only a common name, no subjectAltName: modern clients must not accept it for the name.
key cn-only
config cn-only 'api.example.test' "${SERVER_EXT[@]}"
issue cn-only intermediate 12 20310101000000Z 20320101000000Z

# A leaf without a keyUsage extension and with CA:FALSE, then a certificate signed with ITS key:
# the attack that worked against clients that didn't check basicConstraints.
key plain
config plain 'plain.example.test' 'basicConstraints = CA:FALSE' 'subjectKeyIdentifier = hash' \
  'authorityKeyIdentifier = keyid:always' 'subjectAltName = DNS:plain.example.test'
issue plain intermediate 13 20310101000000Z 20320101000000Z

key evil
config evil 'bank.example.test' "${SERVER_EXT[@]}" 'subjectAltName = DNS:bank.example.test'
issue evil plain 14 20310101000000Z 20320101000000Z

# A self-signed server certificate, like a quick `openssl req -x509` dev cert.
key self-signed
config self-signed 'api.example.test' 'basicConstraints = critical, CA:FALSE' \
  'subjectKeyIdentifier = hash' 'subjectAltName = DNS:api.example.test'
self_signed self-signed 20 20310101000000Z 20320101000000Z

# A different CA the client doesn't trust.
key other-root
config other-root 'Other Root CA' "${CA_EXT[@]}"
self_signed other-root 30 20300101000000Z 20450101000000Z

key other-leaf
config other-leaf 'api.example.test' "${SERVER_EXT[@]}" 'subjectAltName = DNS:api.example.test'
issue other-leaf other-root 31 20310101000000Z 20320101000000Z

# An attacker's chain that copies the trusted names exactly, with its own keys.
key fake-root
config fake-root 'Lab Root CA' "${CA_EXT[@]}"
self_signed fake-root 40 20300101000000Z 20450101000000Z

key fake-intermediate
config fake-intermediate 'Lab Intermediate CA' "${INTERMEDIATE_EXT[@]}"
issue fake-intermediate fake-root 41 20300101000000Z 20400101000000Z

key fake-leaf
config fake-leaf 'api.example.test' "${SERVER_EXT[@]}" 'subjectAltName = DNS:api.example.test, IP:127.0.0.1'
issue fake-leaf fake-intermediate 42 20310101000000Z 20320101000000Z

echo "Wrote $(ls -1 ./*.pem | wc -l) certificates to $(pwd)"
