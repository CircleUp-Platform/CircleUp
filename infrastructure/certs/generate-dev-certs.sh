#!/usr/bin/env bash
set -euo pipefail
umask 077

# Generates local development CA, Group Service server certificate, and Expense Service
# client certificate for mutual TLS (mTLS) gRPC communication.
# NEVER commit generated keys or certificates to Git.

OUT_DIR="${1:-$(dirname "$0")/generated}"
DAYS="${CERT_DAYS:-365}"

mkdir -p -m 700 "$OUT_DIR"

echo "Generating CircleUp development mTLS certificates in: $OUT_DIR"

# 1. Local development CA
openssl genrsa -out "$OUT_DIR/ca.key" 4096
openssl req -x509 -new -nodes -key "$OUT_DIR/ca.key" -sha256 -days "$DAYS" \
  -subj "/CN=CircleUp-Dev-Root-CA/O=CircleUp" \
  -out "$OUT_DIR/ca.crt"

# 2. Group Service certificate (serverAuth for :9093 + clientAuth for calling User Service :9091)
cat > "$OUT_DIR/group-server.ext" <<EOF
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth,clientAuth
subjectAltName=DNS:circleup-group,DNS:localhost
EOF

openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$OUT_DIR/group-server.key"
openssl req -new -key "$OUT_DIR/group-server.key" \
  -subj "/CN=circleup-group/O=CircleUp" \
  -out "$OUT_DIR/group-server.csr"
openssl x509 -req -in "$OUT_DIR/group-server.csr" \
  -CA "$OUT_DIR/ca.crt" -CAkey "$OUT_DIR/ca.key" -CAcreateserial \
  -out "$OUT_DIR/group-server.crt" -days "$DAYS" -sha256 \
  -extfile "$OUT_DIR/group-server.ext"

# 3. Expense Service client certificate (SAN: DNS:circleup-expense)
cat > "$OUT_DIR/expense-client.ext" <<EOF
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=clientAuth
subjectAltName=DNS:circleup-expense
EOF

openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$OUT_DIR/expense-client.key"
openssl req -new -key "$OUT_DIR/expense-client.key" \
  -subj "/CN=circleup-expense/O=CircleUp" \
  -out "$OUT_DIR/expense-client.csr"
openssl x509 -req -in "$OUT_DIR/expense-client.csr" \
  -CA "$OUT_DIR/ca.crt" -CAkey "$OUT_DIR/ca.key" -CAcreateserial \
  -out "$OUT_DIR/expense-client.crt" -days "$DAYS" -sha256 \
  -extfile "$OUT_DIR/expense-client.ext"

# 4. Media Service client certificate (SAN: DNS:circleup-media)
cat > "$OUT_DIR/media-client.ext" <<EOF
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=clientAuth
subjectAltName=DNS:circleup-media
EOF

openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$OUT_DIR/media-client.key"
openssl req -new -key "$OUT_DIR/media-client.key" \
  -subj "/CN=circleup-media/O=CircleUp" \
  -out "$OUT_DIR/media-client.csr"
openssl x509 -req -in "$OUT_DIR/media-client.csr" \
  -CA "$OUT_DIR/ca.crt" -CAkey "$OUT_DIR/ca.key" -CAcreateserial \
  -out "$OUT_DIR/media-client.crt" -days "$DAYS" -sha256 \
  -extfile "$OUT_DIR/media-client.ext"

# 5. User Service server certificate (SAN: DNS:circleup-user, DNS:localhost)
cat > "$OUT_DIR/user-server.ext" <<EOF
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=DNS:circleup-user,DNS:localhost
EOF

openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$OUT_DIR/user-server.key"
openssl req -new -key "$OUT_DIR/user-server.key" \
  -subj "/CN=circleup-user/O=CircleUp" \
  -out "$OUT_DIR/user-server.csr"
openssl x509 -req -in "$OUT_DIR/user-server.csr" \
  -CA "$OUT_DIR/ca.crt" -CAkey "$OUT_DIR/ca.key" -CAcreateserial \
  -out "$OUT_DIR/user-server.crt" -days "$DAYS" -sha256 \
  -extfile "$OUT_DIR/user-server.ext"

# 6. Auth Service client certificate (SAN: DNS:circleup-auth)
cat > "$OUT_DIR/auth-client.ext" <<EOF
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=clientAuth
subjectAltName=DNS:circleup-auth
EOF

openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$OUT_DIR/auth-client.key"
openssl req -new -key "$OUT_DIR/auth-client.key" \
  -subj "/CN=circleup-auth/O=CircleUp" \
  -out "$OUT_DIR/auth-client.csr"
openssl x509 -req -in "$OUT_DIR/auth-client.csr" \
  -CA "$OUT_DIR/ca.crt" -CAkey "$OUT_DIR/ca.key" -CAcreateserial \
  -out "$OUT_DIR/auth-client.crt" -days "$DAYS" -sha256 \
  -extfile "$OUT_DIR/auth-client.ext"

# 7. Call and Location Service client certificates
for service in call location; do
  client="$OUT_DIR/$service-client"
  cat > "$client.ext" <<EOF
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=clientAuth
subjectAltName=DNS:circleup-$service
EOF

  openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$client.key"
  openssl req -new -key "$client.key" \
    -subj "/CN=circleup-$service/O=CircleUp" \
    -out "$client.csr"
  openssl x509 -req -in "$client.csr" \
    -CA "$OUT_DIR/ca.crt" -CAkey "$OUT_DIR/ca.key" -CAcreateserial \
    -out "$client.crt" -days "$DAYS" -sha256 \
    -extfile "$client.ext"
done

# 8. Notification Service server certificate (SAN: DNS:circleup-notification, DNS:localhost)
if [ ! -f "$OUT_DIR/notification-server.crt" ]; then
  cat > "$OUT_DIR/notification-server.ext" <<EOF
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=DNS:circleup-notification,DNS:localhost
EOF

  openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$OUT_DIR/notification-server.key"
  openssl req -new -key "$OUT_DIR/notification-server.key" \
    -subj "/CN=circleup-notification/O=CircleUp" \
    -out "$OUT_DIR/notification-server.csr"
  openssl x509 -req -in "$OUT_DIR/notification-server.csr" \
    -CA "$OUT_DIR/ca.crt" -CAkey "$OUT_DIR/ca.key" -CAcreateserial \
    -out "$OUT_DIR/notification-server.crt" -days "$DAYS" -sha256 \
    -extfile "$OUT_DIR/notification-server.ext"
fi

# 9. Report Service client certificate (SAN: DNS:circleup-report)
if [ ! -f "$OUT_DIR/report-client.crt" ]; then
  cat > "$OUT_DIR/report-client.ext" <<EOF
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=clientAuth
subjectAltName=DNS:circleup-report
EOF

  openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$OUT_DIR/report-client.key"
  openssl req -new -key "$OUT_DIR/report-client.key" \
    -subj "/CN=circleup-report/O=CircleUp" \
    -out "$OUT_DIR/report-client.csr"
  openssl x509 -req -in "$OUT_DIR/report-client.csr" \
    -CA "$OUT_DIR/ca.crt" -CAkey "$OUT_DIR/ca.key" -CAcreateserial \
    -out "$OUT_DIR/report-client.crt" -days "$DAYS" -sha256 \
    -extfile "$OUT_DIR/report-client.ext"
fi

# 10. Event Service client certificate (SAN: DNS:circleup-event)
if [ ! -f "$OUT_DIR/event-client.crt" ]; then
  cat > "$OUT_DIR/event-client.ext" <<EOF
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=clientAuth
subjectAltName=DNS:circleup-event
EOF

  openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$OUT_DIR/event-client.key"
  openssl req -new -key "$OUT_DIR/event-client.key" \
    -subj "/CN=circleup-event/O=CircleUp" \
    -out "$OUT_DIR/event-client.csr"
  openssl x509 -req -in "$OUT_DIR/event-client.csr" \
    -CA "$OUT_DIR/ca.crt" -CAkey "$OUT_DIR/ca.key" -CAcreateserial \
    -out "$OUT_DIR/event-client.crt" -days "$DAYS" -sha256 \
    -extfile "$OUT_DIR/event-client.ext"
fi

# 11. Location Service client certificate (SAN: DNS:circleup-location)
if [ ! -f "$OUT_DIR/location-client.crt" ]; then
  cat > "$OUT_DIR/location-client.ext" <<EOF
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=clientAuth
subjectAltName=DNS:circleup-location
EOF

  openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$OUT_DIR/location-client.key"
  openssl req -new -key "$OUT_DIR/location-client.key" \
    -subj "/CN=circleup-location/O=CircleUp" \
    -out "$OUT_DIR/location-client.csr"
  openssl x509 -req -in "$OUT_DIR/location-client.csr" \
    -CA "$OUT_DIR/ca.crt" -CAkey "$OUT_DIR/ca.key" -CAcreateserial \
    -out "$OUT_DIR/location-client.crt" -days "$DAYS" -sha256 \
    -extfile "$OUT_DIR/location-client.ext"
fi

# 12. Chat Service client certificate (SAN: DNS:circleup-chat)
if [ ! -f "$OUT_DIR/chat-client.crt" ]; then
  cat > "$OUT_DIR/chat-client.ext" <<EOF
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=clientAuth
subjectAltName=DNS:circleup-chat
EOF

  openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out "$OUT_DIR/chat-client.key"
  openssl req -new -key "$OUT_DIR/chat-client.key" \
    -subj "/CN=circleup-chat/O=CircleUp" \
    -out "$OUT_DIR/chat-client.csr"
  openssl x509 -req -in "$OUT_DIR/chat-client.csr" \
    -CA "$OUT_DIR/ca.crt" -CAkey "$OUT_DIR/ca.key" -CAcreateserial \
    -out "$OUT_DIR/chat-client.crt" -days "$DAYS" -sha256 \
    -extfile "$OUT_DIR/chat-client.ext"
fi

# Clean up temporary CSR/extension/serial files
rm -f "$OUT_DIR"/*.csr "$OUT_DIR"/*.ext "$OUT_DIR"/*.srl

# Local Docker Desktop / WSL2 caveat:
# CircleUp service containers run as non-root appuser (UID 10001). Keeping service keys at 0600
# root:root blocks bind-mounted reads inside containers. Keep ca.key restricted to 0600, and make
# local dev service keys readable by UID 10001 (0644 in local dev; use secret-manager ownership in prod).
chmod 600 "$OUT_DIR/ca.key"
chmod 644 "$OUT_DIR"/*-client.key "$OUT_DIR"/*-server.key
chmod 644 "$OUT_DIR"/*.crt

echo "Done. Generated/verified CA, group-server, user-server, notification-server, expense-client, media-client, auth-client, call-client, location-client, report-client, and event-client certs in $OUT_DIR"
