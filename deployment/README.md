# File file describe how to deploy the infrastructure on a kubernetes cluster.


``` kubectl create ns valvos ```

## MQTT

Run ``` ./generate-cert-key.sh ``` first to generate self signed certificates 

Create secrets for certs files

```
kubectl create secret generic mqtt-tls-certs \
  --from-file=valvos-dev-ca.crt=./certs/valvos-dev-ca.crt \
  --from-file=server-crt.crt=./certs/server.crt \
  --from-file=server-crt.key=./certs/server.key \
  -n valvos
```

``` helm upgrade -i mqtt t3n/mosquitto --namespace valvos  -f ./mqtt/values.yaml ```

### Test connectivity:

Set your broker and controller first. **The zone and schedule commands open real valves.**

```
export AQUA_BROKER_HOST=broker.example.com
export TENANT_ID=0000001
export DEVICE_ID=0000001
```

```
mosquitto_sub -h "$AQUA_BROKER_HOST" -p 8883 -t "tenant/$TENANT_ID/device/$DEVICE_ID/zone/" \
  --cafile ./certs/valvos-dev-ca.crt \
  --cert ./certs/client.crt \
  --key ./certs/client.key \
  --insecure -v
```

Publish a message

```
 mosquitto_pub -h "$AQUA_BROKER_HOST" -p 8883 -t "test/topic" \
  -m "Hello from macOS over MQTTS" \
  --cafile ./certs/valvos-dev-ca.crt \
  --cert ./certs/client.crt \
  --key ./certs/client.key \
  --insecure
  ```


mosquitto_pub -h "$AQUA_BROKER_HOST" -p 8883 -t "tenant/$TENANT_ID/device/$DEVICE_ID/zone/2/set" -d  \
  -m "1" \
  --cafile ./certs/valvos-dev-ca.crt \
  --cert ./certs/client.crt \
  --key ./certs/client.key \
  --insecure

mosquitto_pub -h "$AQUA_BROKER_HOST" -p 8883 -t "tenant/$TENANT_ID/device/$DEVICE_ID/master/set" \
  -m "0" \
  --cafile ./certs/valvos-dev-ca.crt \
  --cert ./certs/client.crt \
  --key ./certs/client.key \
  --insecure

 mosquitto_pub -h "$AQUA_BROKER_HOST" -p 8883 -t "tenant/$TENANT_ID/device/$DEVICE_ID/schedule/0/set" \
  -m '{"name":"Daytime Run","is_active":true,"steps":[{"zone":1,"time":420},{"zone":2,"time":600},{"zone":3,"time":420},{"zone":4,"time":600}]}' \
  --cafile ./certs/valvos-dev-ca.crt \
  --cert ./certs/client.crt \
  --key ./certs/client.key \
  --insecure


  mosquitto_pub -h "$AQUA_BROKER_HOST" -p 8883 -t "tenant/$TENANT_ID/device/$DEVICE_ID/schedule/1/set" \
  -m '{"name":"Quick Flush","is_active":true,"interval":10,"steps":[{"zone":1,"time":30},{"zone":2,"time":30},{"zone":3,"time":30},{"zone":4,"time":30}]}' \
  --cafile ./certs/valvos-dev-ca.crt \
  --cert ./certs/client.crt \
  --key ./certs/client.key \
  --insecure

  mosquitto_pub -h "$AQUA_BROKER_HOST" -p 8883 -t "tenant/$TENANT_ID/device/$DEVICE_ID/schedule/1/start" -m "" \
  --cafile ./certs/valvos-dev-ca.crt --cert ./certs/client.crt --key ./certs/client.key --insecure