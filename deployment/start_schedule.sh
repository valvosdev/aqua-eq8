#!/bin/bash

# Check if both parameters are provided
if [ "$#" -ne 2 ]; then
    echo "Usage: $0 <deviceId> <scheduleNumber>"
    exit 1
fi

: "${AQUA_BROKER_HOST:?Set it to the address of your broker}"
: "${TENANT_ID:?Set it to the tenant id of your controller}"
DEVICE_ID=$1
SCHEDULE_NUM=$2

# Validate schedule number is between 0 and 3
if ! [[ "$SCHEDULE_NUM" =~ ^[0-3]$ ]]; then
    echo "Error: Schedule number must be between 0 and 3."
    exit 1
fi

# Execute the MQTT publish command to start
mosquitto_pub -h "$AQUA_BROKER_HOST" -p 8883 -t "tenant/${TENANT_ID}/device/${DEVICE_ID}/schedule/${SCHEDULE_NUM}/start" -m "" \
  --cafile ./certs/valvos-dev-ca.crt --cert ./certs/client.crt --key ./certs/client.key --insecure
