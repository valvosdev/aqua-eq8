#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#include <stdbool.h>
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include "esp_log.h"
#include "mqtt_client.h"
#include "esp_sntp.h"
#include "esp_err.h"

#include "device_config.h"
#include "zone_controller.h"
#include "device_mqtt.h"
#include "device_schedule.h"

// Assembly mapping anchors for external TLS asset blobs
extern const uint8_t ca_crt_start[] asm("_binary_valvos_dev_ca_crt_start");
extern const uint8_t ca_crt_end[] asm("_binary_valvos_dev_ca_crt_end");
extern const uint8_t client_crt_start[] asm("_binary_client_crt_start");
extern const uint8_t client_crt_end[] asm("_binary_client_crt_end");
extern const uint8_t client_key_start[] asm("_binary_client_key_start");
extern const uint8_t client_key_end[] asm("_binary_client_key_end");

static const char *TAG = "device_mqtt";

// Shared thread-safe component instances
static esp_mqtt_client_handle_t s_mqtt_client = NULL;
static zone_controller_handle_t s_attached_zones = NULL;

// Runtime calculated matching topics
static char *s_topic_zone_set = NULL;
static char *s_topic_master_set = NULL;
static char *s_topic_timezone_set = NULL;
static char *s_topic_state = NULL;
static char *s_topic_status = NULL;

// Events wait here for their own task. They are reported while the zone lock is held, and the MQTT client keeps its own
// lock while it handles a command that needs the zone lock. Publishing directly could therefore block both for good.
typedef struct
{
    char event[16];
    uint8_t channel;
    const char *schedule; // set: report the schedule in slot `channel`, and this is why
} state_event_t;
static QueueHandle_t s_state_events = NULL;

// Whoever keeps the schedules learns from this whether the device has them.
static void publish_schedule(uint8_t slot, const char *why)
{
    char *topic = NULL;
    char *json = device_schedule_to_json(slot, why);
    if (!json || asprintf(&topic, "%s/schedule/%d", s_topic_state, slot) < 0 ||
        esp_mqtt_client_publish(s_mqtt_client, topic, json, 0, 1, 0) < 0)
        ESP_LOGE(TAG, "Schedule %d not reported.", slot);
    free(topic);
    free(json);
}

static void report_schedule(uint8_t slot, const char *why)
{
    state_event_t event = {.channel = slot, .schedule = why};
    if (!s_state_events || xQueueSend(s_state_events, &event, 0) != pdTRUE)
        ESP_LOGE(TAG, "Schedule %d not reported.", slot);
}

static void state_publisher_task(void *arg)
{
    state_event_t next;
    char payload[64];
    while (1)
    {
        xQueueReceive(s_state_events, &next, portMAX_DELAY);
        if (next.schedule)
        {
            publish_schedule(next.channel, next.schedule);
            continue;
        }
        snprintf(payload, sizeof(payload), "{\"event\":\"%s\",\"channel\":%d}", next.event, next.channel);
        if (esp_mqtt_client_publish(s_mqtt_client, s_topic_state, payload, 0, 1, 0) < 0)
            ESP_LOGE(TAG, "Event not sent: %s", payload);
    }
}

// The whole payload, not just its beginning. An empty one is never a match.
static bool payload_is(const char *payload, int payload_len, const char *word)
{
    return payload_len == (int)strlen(word) && memcmp(payload, word, payload_len) == 0;
}

// Reads "<digit>/<action>". Returns the digit, or -1 for anything else.
static int parse_target(const char *rest, const char **action)
{
    if (rest[0] < '0' || rest[0] > '9' || rest[1] != '/')
        return -1;
    *action = rest + 2;
    return rest[0] - '0';
}

/**
 * @brief Evaluates an incoming MQTT payload and executes tasks on the zone hardware layer
 */
static void dispatch_incoming_message(const char *topic, int topic_len, const char *payload, int payload_len)
{
    if (!s_attached_zones)
    {
        ESP_LOGE(TAG, "Hardware core engine detached. Dropping routing entry execution.");
        return;
    }

    // Allocate a temporary stack buffer for safe string mutations
    char *topic_buf = malloc(topic_len + 1);
    if (!topic_buf)
        return;
    memcpy(topic_buf, topic, topic_len);
    topic_buf[topic_len] = '\0';

    device_runtime_config_t conf;
    if (device_config_load_from_nvs(&conf) != ESP_OK)
    {
        free(topic_buf);
        return;
    }

    // Precalculate standard routing base string elements
    char zone_prefix[256];
    char sched_prefix[256];
    snprintf(zone_prefix, sizeof(zone_prefix), "tenant/%s/device/%s/zone/", conf.tenant_id, conf.device_id);
    snprintf(sched_prefix, sizeof(sched_prefix), "tenant/%s/device/%s/schedule/", conf.tenant_id, conf.device_id);

    // --------------------------------------------------------------------
    // PATH 1: Zone Channel Interception (".../zone/<number>/set")
    // --------------------------------------------------------------------
    if (strncmp(topic_buf, zone_prefix, strlen(zone_prefix)) == 0)
    {
        const char *action = "";
        int zone_num = parse_target(topic_buf + strlen(zone_prefix), &action);
        bool on = payload_is(payload, payload_len, "1") || payload_is(payload, payload_len, "ON");
        bool off = payload_is(payload, payload_len, "0") || payload_is(payload, payload_len, "OFF");

        if (zone_num < 1 || zone_num > TOTAL_ZONES || strcmp(action, "set") != 0)
        {
            ESP_LOGE(TAG, "Ignored: no such zone command: %s", topic_buf);
        }
        else if (!on && !off)
        {
            ESP_LOGE(TAG, "Ignored: zone %d got %d bytes that are neither 1, ON, 0 nor OFF.", zone_num, payload_len);
        }
        else
        {
            ESP_LOGI(TAG, "Zone Control -> Slot %d updated to target state: %d", zone_num, on);
            zone_controller_set_zone(s_attached_zones, zone_num, on);
        }
    }
    // --------------------------------------------------------------------
    // PATH 2: Master Controller Parameter Designation Overwrites (".../master/set")
    // --------------------------------------------------------------------
    else if (s_topic_master_set && strcmp(topic_buf, s_topic_master_set) == 0)
    {
        // One digit. An empty payload must not remove the master.
        int target_master = payload_len == 1 ? payload[0] - '0' : -1;
        if (target_master >= 0 && target_master <= TOTAL_ZONES)
        {
            ESP_LOGW(TAG, "System Overwrite -> Relocating master bus parameters to channel: %d", target_master);
            zone_controller_set_master(s_attached_zones, target_master);

            conf.master_ch = target_master;
            device_config_save_to_nvs(&conf);
        }
        else
        {
            ESP_LOGE(TAG, "Ignored: the master must be 0 to %d.", TOTAL_ZONES);
        }
    }
    // --------------------------------------------------------------------
    // Time zone (".../timezone/set"): a POSIX string, such as "GMT0BST,M3.5.0/1,M10.5.0"
    // --------------------------------------------------------------------
    else if (s_topic_timezone_set && strcmp(topic_buf, s_topic_timezone_set) == 0)
    {
        if (payload_len < 1 || payload_len >= (int)sizeof(conf.timezone) || memchr(payload, '\0', payload_len))
        {
            ESP_LOGE(TAG, "Ignored: a time zone has 1 to %d characters.", (int)sizeof(conf.timezone) - 1);
        }
        else
        {
            char zone[sizeof(conf.timezone)] = {0};
            memcpy(zone, payload, payload_len);
            // It may come more than once. The flash is only written for something new.
            if (strcmp(zone, conf.timezone) != 0)
            {
                memcpy(conf.timezone, zone, sizeof(zone));
                if (device_config_save_to_nvs(&conf) != ESP_OK)
                    ESP_LOGE(TAG, "Time zone not saved: it is lost at the next start.");
            }
            device_schedule_set_time_zone(zone);
            ESP_LOGI(TAG, "Time zone: %s", zone);
        }
        report_schedule(0, "set"); // a schedule's report also names the time zone
    }
    // --------------------------------------------------------------------
    // PATH 3: Scheduling Engine Array Sub-Routing (".../schedule/<index>/<action>")
    // --------------------------------------------------------------------
    else if (strncmp(topic_buf, sched_prefix, strlen(sched_prefix)) == 0)
    {
        const char *action = "";
        int sched_index = parse_target(topic_buf + strlen(sched_prefix), &action);

        if (sched_index >= 0 && sched_index < MAX_SCHEDULES)
        {
            if (strcmp(action, "set") == 0)
            {
                ESP_LOGI(TAG, "Schedule Update -> Profile slot index: %d", sched_index);
                device_schedule_update_from_json(sched_index, payload, payload_len);
                report_schedule(sched_index, "set"); // also when it was refused: then the old one is reported
            }
            else if (strcmp(action, "start") == 0)
            {
                ESP_LOGW(TAG, "Schedule Trigger -> Initialising execution timeline matrix on slot: %d", sched_index);
                device_schedule_start_by_index(sched_index);
            }
            else if (strcmp(action, "stop") == 0)
            {
                esp_err_t err = device_schedule_stop_by_index(sched_index);
                ESP_LOGW(TAG, "Schedule Stop -> slot %d: %s", sched_index, err == ESP_OK ? "stopping" : "it isn't running");
            }
            else
            {
                ESP_LOGE(TAG, "Ignored: no such schedule command: %s", topic_buf);
            }
        }
        else
        {
            ESP_LOGE(TAG, "Ignored: schedules are 0 to %d: %s", MAX_SCHEDULES - 1, topic_buf);
        }
    }

    free(topic_buf);
}

/**
 * @brief MQTT Subscription Event Dispatcher Loop
 */
static void on_mqtt_event(void *handler_args, esp_event_base_t base, int32_t event_id, void *event_data)
{
    esp_mqtt_event_handle_t event = event_data;
    esp_mqtt_client_handle_t client = event->client;

    switch ((esp_mqtt_event_id_t)event_id)
    {
    case MQTT_EVENT_CONNECTED:
        ESP_LOGI(TAG, "Cloud bridge established. Syncing routing tables...");
        // Retained, so that whoever asks later knows it too. The broker replaces it with the last will when we are gone.
        if (s_topic_status && esp_mqtt_client_publish(client, s_topic_status, "{\"online\":true}", 0, 1, 1) < 0)
            ESP_LOGE(TAG, "Not reported as online.");

        if (s_topic_zone_set && s_topic_master_set)
        {
            esp_mqtt_client_subscribe(client, s_topic_zone_set, 1);
            esp_mqtt_client_subscribe(client, s_topic_master_set, 1);
            if (s_topic_timezone_set)
                esp_mqtt_client_subscribe(client, s_topic_timezone_set, 1);

            device_runtime_config_t conf;
            if (device_config_load_from_nvs(&conf) == ESP_OK)
            {
                char sched_wildcard[256];
                snprintf(sched_wildcard, sizeof(sched_wildcard), "tenant/%s/device/%s/schedule/#", conf.tenant_id, conf.device_id);
                esp_mqtt_client_subscribe(client, sched_wildcard, 1);

                ESP_LOGI(TAG, "Dynamic subscription bindings activated successfully.");
                for (int i = 0; i < MAX_SCHEDULES; i++)
                    report_schedule(i, "connect");
            }
        }
        break;

    case MQTT_EVENT_DATA:
        if (event->data_len != event->total_data_len)
        {
            // A long message comes in pieces, and only the first has a topic.
            ESP_LOGE(TAG, "Ignored: a message of %d bytes is too long.", event->total_data_len);
            break;
        }
        dispatch_incoming_message(event->topic, event->topic_len, event->data, event->data_len);
        break;

    case MQTT_EVENT_DISCONNECTED:
        ESP_LOGW(TAG, "Broker link went offline. Reconnection worker active in background.");
        break;

    case MQTT_EVENT_ERROR:
        ESP_LOGE(TAG, "Internal communication error context reported.");
        break;

    default:
        break;
    }
}

// After a failed start.
static void remove_client(void)
{
    esp_mqtt_client_destroy(s_mqtt_client);
    s_mqtt_client = NULL;
    s_attached_zones = NULL;

    free(s_topic_zone_set);
    s_topic_zone_set = NULL;
    free(s_topic_master_set);
    s_topic_master_set = NULL;
    free(s_topic_timezone_set);
    s_topic_timezone_set = NULL;
    free(s_topic_state);
    s_topic_state = NULL;
    free(s_topic_status);
    s_topic_status = NULL;
}

esp_err_t device_mqtt_start(const device_runtime_config_t *config, zone_controller_handle_t zone_engine)
{
    if (!config || !zone_engine) return ESP_ERR_INVALID_ARG;
    if (s_mqtt_client != NULL) return ESP_ERR_INVALID_STATE;

    s_attached_zones = zone_engine;

    // Allocate dynamic topics matching loaded profile values
    asprintf(&s_topic_zone_set, "tenant/%s/device/%s/zone/+/set", config->tenant_id, config->device_id);
    asprintf(&s_topic_master_set, "tenant/%s/device/%s/master/set", config->tenant_id, config->device_id);
    if (asprintf(&s_topic_timezone_set, "tenant/%s/device/%s/timezone/set", config->tenant_id, config->device_id) < 0)
        s_topic_timezone_set = NULL;
    asprintf(&s_topic_state, "tenant/%s/device/%s/state", config->tenant_id, config->device_id);
    if (asprintf(&s_topic_status, "tenant/%s/device/%s/status", config->tenant_id, config->device_id) < 0)
        s_topic_status = NULL;

    // FIX: Dynamically generate a clear, human-readable Client ID for Kubernetes logging
    char dynamic_client_id[128];
    snprintf(dynamic_client_id, sizeof(dynamic_client_id), "esp32-device-%s", config->device_id);

    // Calculate memory array bounds for custom asset binaries
    uint32_t ca_len = ca_crt_end - ca_crt_start;
    uint32_t client_crt_len = client_crt_end - client_crt_start;
    uint32_t client_key_len = client_key_end - client_key_start;

    esp_mqtt_client_config_t mqtt_cfg = {
        .broker = {
            .address.uri = config->mqtt_url,
            .verification = {
                .certificate = (const char *)ca_crt_start,
                .certificate_len = ca_len,
                .skip_cert_common_name_check = true,
            },
        },
        .credentials = {
            .client_id = dynamic_client_id, // <--- SET CLIENT ID HERE
            .authentication = {
                .certificate = (const char *)client_crt_start,
                .certificate_len = client_crt_len,
                .key = (const char *)client_key_start,
                .key_len = client_key_len,
            },
        },
        .session = {
            .keepalive = 15,
            .last_will = {
                .topic = s_topic_status,
                .msg = "{\"online\":false}",
                .qos = 1,
                .retain = 1,
            },
        },
        .network.reconnect_timeout_ms = 10000,
    };

    s_mqtt_client = esp_mqtt_client_init(&mqtt_cfg);
    if (!s_mqtt_client) {
        free(s_topic_zone_set); s_topic_zone_set = NULL;
        free(s_topic_master_set); s_topic_master_set = NULL;
        free(s_topic_timezone_set); s_topic_timezone_set = NULL;
        free(s_topic_state); s_topic_state = NULL;
        free(s_topic_status); s_topic_status = NULL;
        return ESP_ERR_NO_MEM;
    }

    esp_mqtt_client_register_event(s_mqtt_client, ESP_EVENT_ANY_ID, on_mqtt_event, NULL);
    
    // Before the start, because the schedules are reported on connecting. It is kept if the start fails.
    if (!s_state_events)
        s_state_events = xQueueCreate(32, sizeof(state_event_t));
    else
        xQueueReset(s_state_events);

    ESP_LOGI(TAG, "Booting MQTT engine using Client ID: %s", dynamic_client_id);
    esp_err_t err = esp_mqtt_client_start(s_mqtt_client);
    if (err != ESP_OK)
    {
        remove_client(); // so that a later start isn't refused as "already running"
        return err;
    }

    // Last, so that the task never sees a client that is being removed again.
    if (s_state_events && xTaskCreate(state_publisher_task, "mqtt_events", 5120, NULL, 4, NULL) == pdPASS)
        return ESP_OK;
    ESP_LOGE(TAG, "Not enough memory to report events. Commands still work.");
    return ESP_OK;
}

esp_err_t device_mqtt_publish_status(const char *event_type, uint8_t channel_num)
{
    if (!s_state_events || !s_mqtt_client)
        return ESP_ERR_INVALID_STATE;

    state_event_t event = {.channel = channel_num};
    strlcpy(event.event, event_type, sizeof(event.event));
    if (xQueueSend(s_state_events, &event, 0) != pdTRUE)
    {
        ESP_LOGE(TAG, "Too many events waiting. Dropped: %s %d", event_type, channel_num);
        return ESP_ERR_NO_MEM;
    }
    return ESP_OK;
}
