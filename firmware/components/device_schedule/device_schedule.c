#include <stdio.h>
#include <stdlib.h>
#include <stddef.h>
#include <string.h>
#include <time.h>
#include <sys/time.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/semphr.h"
#include "esp_log.h"
#include "nvs_flash.h"
#include "cJSON.h"
#include "device_schedule.h"
#include "schedule_clock.h"

static const char *TAG = "device_schedule";
#define NVS_SCHED_NAMESPACE "sprink_sched"

// The byte for the days was unused before, so schedules saved by older firmware can still be read.
_Static_assert(offsetof(schedule_profile_t, days) == 41 && sizeof(schedule_profile_t) == 108, "stored schedules would be lost");

static zone_controller_handle_t attached_engine = NULL;
static schedule_storage_t system_schedules;
static SemaphoreHandle_t sched_mutex = NULL;
static TaskHandle_t execution_task_handle = NULL;
static bool sequence_running = false; // from the request to start until the zones are closed
static uint8_t running_index = 0;


// Loads values from NVS or applies factory defaults if empty
static void load_schedules_from_nvs_or_default(void)
{
    nvs_handle_t handle;
    size_t required_size = sizeof(schedule_storage_t);

    if (nvs_open(NVS_SCHED_NAMESPACE, NVS_READWRITE, &handle) == ESP_OK)
    {
        esp_err_t err = nvs_get_blob(handle, "config_blob", &system_schedules, &required_size);
        if (err != ESP_OK)
        {
            ESP_LOGW(TAG, "NVS empty. Generating baseline default 7-min sequence layout...");
            memset(&system_schedules, 0, sizeof(schedule_storage_t));

            // Generate standard Profile 1 Factory Defaults
            schedule_profile_t *p1 = &system_schedules.profiles[0];
            strncpy(p1->name, "Factory Default", SCHEDULE_NAME_LEN - 1);
            p1->is_active = true;
            p1->has_time_trigger = false;  // Initial profile cannot be triggered by time until set
            p1->interval_between_sec = 20; // 20-second gap between moving channels
            p1->total_steps = 8;

            for (int i = 0; i < 8; i++)
            {
                p1->steps[i].zone_num = i + 1;
                p1->steps[i].runtime_seconds = 420; // 7 minutes
            }

            nvs_set_blob(handle, "config_blob", &system_schedules, sizeof(schedule_storage_t));
            nvs_commit(handle);
        }
        nvs_close(handle);
    }
}

// Waits, but not beyond a request to stop. Returns true if there was one.
static bool stopped_while_waiting(uint32_t seconds)
{
    return ulTaskNotifyTake(pdTRUE, (TickType_t)seconds * configTICK_RATE_HZ) > 0;
}

// Background worker managing sequential countdown timers
static void sequence_runner_task(void *pvParameters)
{
    uint8_t index = (uint8_t)(uintptr_t)pvParameters;
    schedule_profile_t active_profile;
    bool stopped = false;

    xSemaphoreTake(sched_mutex, portMAX_DELAY);
    memcpy(&active_profile, &system_schedules.profiles[index], sizeof(schedule_profile_t));
    xSemaphoreGive(sched_mutex);

    ESP_LOGW(TAG, "EXECUTING SCHEDULE SEQUENCE: [%s]", active_profile.name);

    for (int i = 0; i < active_profile.total_steps && !stopped; i++)
    {
        uint8_t current_zone = active_profile.steps[i].zone_num;
        uint32_t active_run = active_profile.steps[i].runtime_seconds;
        if (active_run > ZONE_MAX_RUN_SEC)
            active_run = ZONE_MAX_RUN_SEC; // the zone would close by then anyway

        ESP_LOGI(TAG, "Step %d/%d -> Activating Zone %d for %lu seconds", i + 1, active_profile.total_steps, current_zone, active_run);

        // Open the target valve relay cleanly via our public driver API
        zone_controller_set_zone(attached_engine, current_zone, true);

        // Count down the target watering runtime
        stopped = stopped_while_waiting(active_run);

        // Close the target valve relay cleanly
        zone_controller_set_zone(attached_engine, current_zone, false);

        // If this isn't the last channel, run the soak/rest interval gap delay
        if (!stopped && i < (active_profile.total_steps - 1) && active_profile.interval_between_sec > 0)
        {
            ESP_LOGW(TAG, "Soak Interval active. Waiting out %lu second inter-channel buffer window...", active_profile.interval_between_sec);
            stopped = stopped_while_waiting(active_profile.interval_between_sec);
        }
    }

    if (stopped)
    {
        // Whoever stops a schedule wants no water at all, so zones opened by hand close too.
        for (int i = 1; i <= TOTAL_ZONES; i++)
        {
            zone_controller_set_zone(attached_engine, i, false);
        }
        ESP_LOGW(TAG, "Schedule stopped on request. All zones closed.");
    }
    else
    {
        ESP_LOGI(TAG, "Schedule sequence completed successfully.");
    }

    // Under the lock, so that nobody can notify a task that is gone.
    xSemaphoreTake(sched_mutex, portMAX_DELAY);
    sequence_running = false;
    execution_task_handle = NULL;
    xSemaphoreGive(sched_mutex);
    vTaskDelete(NULL);
}

// Call it with the lock held.
static esp_err_t start_sequence_locked(uint8_t index)
{
    if (sequence_running)
        return ESP_ERR_INVALID_STATE;
    if (xTaskCreate(sequence_runner_task, "seq_run", 4096, (void *)(uintptr_t)index, 5, &execution_task_handle) != pdPASS)
    {
        execution_task_handle = NULL;
        ESP_LOGE(TAG, "Not enough memory to run a schedule.");
        return ESP_ERR_NO_MEM;
    }
    // Here and not in the task, so that a second request right after the first is refused. The task can't finish before
    // this, because it needs the lock.
    sequence_running = true;
    running_index = index;
    return ESP_OK;
}

// Starts what is due. It looks more often than once a minute, so that no minute is skipped, and handles each one once.
static void time_trigger_watchdog_task(void *pvParameters)
{
    time_t handled = 0; // the last minute, counted from 1970
    while (1)
    {
        vTaskDelay(pdMS_TO_TICKS(10000));

        time_t now;
        struct tm timeinfo;
        time(&now);
        localtime_r(&now, &timeinfo);

        // REQUIREMENT: Validate system time is synchronized with network before performing action
        // In POSIX/ESP-IDF, tm_year starts from 1900. If year is < 2020, time is un-synced/lost.
        if (timeinfo.tm_year < 120)
        {
            continue;
        }
        // The clock may be set back a little, which must not start a schedule twice.
        time_t minute = now / 60;
        if (minute <= handled && handled - minute < 60)
        {
            continue;
        }

        if (xSemaphoreTake(sched_mutex, pdMS_TO_TICKS(100)) == pdTRUE)
        {
            handled = minute;
            if (!sequence_running)
            {
                for (uint8_t i = 0; i < MAX_SCHEDULES; i++)
                {
                    schedule_profile_t *p = &system_schedules.profiles[i];
                    if (p->is_active && p->has_time_trigger && p->total_steps > 0 &&
                        schedule_clock_is_due(now, p->start_hour, p->start_minute, p->days))
                    {
                        ESP_LOGW(TAG, "Time trigger matched for profile %d! Dispatched asynchronously.", i);
                        start_sequence_locked(i);
                        break;
                    }
                }
            }
            xSemaphoreGive(sched_mutex);
        }
    }
}

esp_err_t device_schedule_init(zone_controller_handle_t zone_engine)
{
    if (!zone_engine)
        return ESP_ERR_INVALID_ARG;
    attached_engine = zone_engine;

    sched_mutex = xSemaphoreCreateMutex();
    if (!sched_mutex)
        return ESP_ERR_NO_MEM;

    load_schedules_from_nvs_or_default();

    xTaskCreate(time_trigger_watchdog_task, "sched_watch", 3072, NULL, 4, NULL);
    return ESP_OK;
}

void device_schedule_set_time_zone(const char *posix)
{
    // Under the lock, so that nobody reads the time zone or the local time meanwhile. There is none yet at start-up.
    if (sched_mutex)
        xSemaphoreTake(sched_mutex, portMAX_DELAY);
    setenv("TZ", posix, 1);
    tzset();
    if (sched_mutex)
        xSemaphoreGive(sched_mutex);
}

esp_err_t device_schedule_start_by_index(uint8_t index)
{
    if (index >= MAX_SCHEDULES)
        return ESP_ERR_INVALID_ARG;

    xSemaphoreTake(sched_mutex, portMAX_DELAY);
    esp_err_t err = start_sequence_locked(index);
    xSemaphoreGive(sched_mutex);
    if (err == ESP_ERR_INVALID_STATE)
        ESP_LOGE(TAG, "Cannot spin up schedule sequence: Another profile is active.");
    return err;
}

// Only asks. The task closes its zones and ends by itself: deleting it could leave a lock taken for good, and then no
// valve could be closed any more.
static esp_err_t stop_sequence(int index)
{
    esp_err_t err = ESP_ERR_INVALID_STATE;
    xSemaphoreTake(sched_mutex, portMAX_DELAY);
    if (sequence_running && (index < 0 || index == running_index))
    {
        xTaskNotifyGive(execution_task_handle);
        err = ESP_OK;
    }
    xSemaphoreGive(sched_mutex);
    return err;
}

void device_schedule_stop_current(void)
{
    stop_sequence(-1);
}

esp_err_t device_schedule_stop_by_index(uint8_t index)
{
    return index < MAX_SCHEDULES ? stop_sequence(index) : ESP_ERR_INVALID_ARG;
}

// Reads a number if there is one. Returns false if it is out of range.
static bool read_number(const cJSON *root, const char *name, int min, int max, int *out)
{
    const cJSON *item = cJSON_GetObjectItem(root, name);
    if (!cJSON_IsNumber(item))
        return true;
    *out = item->valueint;
    return item->valueint >= min && item->valueint <= max;
}

// What is missing keeps its value.
static bool read_profile(const cJSON *root, schedule_profile_t *p)
{
    const cJSON *item;
    if ((item = cJSON_GetObjectItem(root, "name")) && cJSON_IsString(item))
        strncpy(p->name, item->valuestring, SCHEDULE_NAME_LEN - 1); // fills the rest with zeros
    if ((item = cJSON_GetObjectItem(root, "is_active")) && cJSON_IsBool(item))
        p->is_active = cJSON_IsTrue(item);
    if ((item = cJSON_GetObjectItem(root, "has_time")) && cJSON_IsBool(item))
        p->has_time_trigger = cJSON_IsTrue(item);

    int hour = p->start_hour, minute = p->start_minute, days = p->days, pause = p->interval_between_sec;
    if (!read_number(root, "hour", 0, 23, &hour) || !read_number(root, "minute", 0, 59, &minute) ||
        !read_number(root, "days", 1, SCHEDULE_EVERY_DAY, &days) || !read_number(root, "interval", 0, SCHEDULE_MAX_PAUSE_SEC, &pause))
        return false;
    p->start_hour = hour;
    p->start_minute = minute;
    p->days = days;
    p->interval_between_sec = pause;

    const cJSON *steps = cJSON_GetObjectItem(root, "steps");
    if (!cJSON_IsArray(steps))
        return true;
    int total = cJSON_GetArraySize(steps);
    if (total > 8)
        return false;
    memset(p->steps, 0, sizeof(p->steps));
    for (int i = 0; i < total; i++)
    {
        const cJSON *step = cJSON_GetArrayItem(steps, i);
        int zone = 0, seconds = 0; // both are needed
        if (!read_number(step, "zone", 1, TOTAL_ZONES, &zone) || !read_number(step, "time", 1, ZONE_MAX_RUN_SEC, &seconds) ||
            zone == 0 || seconds == 0)
            return false;
        p->steps[i].zone_num = zone;
        p->steps[i].runtime_seconds = seconds;
    }
    p->total_steps = total;
    return true;
}

esp_err_t device_schedule_update_from_json(uint8_t index, const char *json_str, size_t length)
{
    if (index >= MAX_SCHEDULES || !json_str)
        return ESP_ERR_INVALID_ARG;

    cJSON *root = cJSON_ParseWithLength(json_str, length);
    if (!root)
        return ESP_ERR_INVALID_STATE;

    // Changes go to a copy first, so that a bad value leaves the schedule as it was.
    xSemaphoreTake(sched_mutex, portMAX_DELAY);
    schedule_profile_t next = system_schedules.profiles[index];
    bool ok = read_profile(root, &next);
    if (ok && memcmp(&next, &system_schedules.profiles[index], sizeof(next)) != 0)
    {
        system_schedules.profiles[index] = next;

        // Backup mutations instantly to local storage
        nvs_handle_t handle;
        if (nvs_open(NVS_SCHED_NAMESPACE, NVS_READWRITE, &handle) == ESP_OK)
        {
            nvs_set_blob(handle, "config_blob", &system_schedules, sizeof(schedule_storage_t));
            nvs_commit(handle);
            nvs_close(handle);
        }
        ESP_LOGI(TAG, "Schedule Profile slot %d cleanly written to NVS partition.", index + 1);
    }
    xSemaphoreGive(sched_mutex);
    cJSON_Delete(root);
    if (!ok)
        ESP_LOGE(TAG, "Ignored: schedule %d has a value out of range.", index);
    return ok ? ESP_OK : ESP_ERR_INVALID_ARG;
}

char *device_schedule_to_json(uint8_t index, const char *why)
{
    if (index >= MAX_SCHEDULES)
        return NULL;
    xSemaphoreTake(sched_mutex, portMAX_DELAY);
    schedule_profile_t p = system_schedules.profiles[index];
    cJSON *root = cJSON_CreateObject();
    const char *zone = getenv("TZ");
    cJSON_AddStringToObject(root, "why", why);
    cJSON_AddStringToObject(root, "tz", zone ? zone : ""); // copied while nobody can change it
    xSemaphoreGive(sched_mutex);

    cJSON_AddStringToObject(root, "name", p.name);
    cJSON_AddBoolToObject(root, "is_active", p.is_active);
    cJSON_AddBoolToObject(root, "has_time", p.has_time_trigger);
    cJSON_AddNumberToObject(root, "hour", p.start_hour);
    cJSON_AddNumberToObject(root, "minute", p.start_minute);
    cJSON_AddNumberToObject(root, "days", p.days ? p.days : SCHEDULE_EVERY_DAY);
    cJSON_AddNumberToObject(root, "interval", p.interval_between_sec);
    cJSON *steps = cJSON_AddArrayToObject(root, "steps");
    for (int i = 0; i < p.total_steps && i < 8; i++)
    {
        cJSON *step = cJSON_CreateObject();
        cJSON_AddNumberToObject(step, "zone", p.steps[i].zone_num);
        cJSON_AddNumberToObject(step, "time", p.steps[i].runtime_seconds);
        cJSON_AddItemToArray(steps, step);
    }
    char *json = cJSON_PrintUnformatted(root);
    cJSON_Delete(root);
    return json;
}
