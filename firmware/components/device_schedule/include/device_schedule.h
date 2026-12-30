#ifndef DEVICE_SCHEDULE_H
#define DEVICE_SCHEDULE_H

#include <stdint.h>
#include <stdbool.h>
#include "esp_err.h"
#include "zone_controller.h"

#ifdef __cplusplus
extern "C" {
#endif

#define MAX_SCHEDULES   4
#define SCHEDULE_NAME_LEN 32
#define SCHEDULE_EVERY_DAY 0x7F
#define SCHEDULE_MAX_PAUSE_SEC 3600

typedef struct {
    uint8_t zone_num;            // 1 to 8
    uint32_t runtime_seconds;    // Default: 420 (7 minutes)
} schedule_step_t;

typedef struct {
    char name[SCHEDULE_NAME_LEN];
    bool is_active;              // Enabled or disabled
    bool has_time_trigger;       // true if start hour/minute are valid
    uint8_t start_hour;          // 0-23
    uint8_t start_minute;        // 0-59
    uint32_t interval_between_sec; // Default: 20 seconds
    uint8_t total_steps;         // Number of valid steps populated
    uint8_t days;                // Bit 0 is Sunday. 0 is every day: older firmware left this byte empty
    schedule_step_t steps[8];    // Sequence array for zones
} schedule_profile_t;

typedef struct {
    schedule_profile_t profiles[MAX_SCHEDULES];
} schedule_storage_t;

/**
 * @brief Initialises the background scheduler thread engine and NVS defaults.
 */
esp_err_t device_schedule_init(zone_controller_handle_t zone_engine);

/**
 * @brief Sets the time zone that schedules run by. It isn't stored here.
 * @param posix such as "GMT0BST,M3.5.0/1,M10.5.0"
 */
void device_schedule_set_time_zone(const char *posix);

/**
 * @brief Starts execution of a specific schedule profile by its array index.
 * @param index 0 to (MAX_SCHEDULES - 1)
 */
esp_err_t device_schedule_start_by_index(uint8_t index);

/**
 * @brief Stops the running schedule, if there is one, and closes every zone.
 * @note Returns at once; the zones close a moment later.
 */
void device_schedule_stop_current(void);

/**
 * @brief The same, but only if this schedule is the one running.
 * @return ESP_ERR_INVALID_STATE if it isn't
 */
esp_err_t device_schedule_stop_by_index(uint8_t index);

/**
 * @brief Safely parses a JSON packet string modifying a specific schedule array slot.
 * @return ESP_ERR_INVALID_ARG if a value is out of range; then nothing is changed
 */
esp_err_t device_schedule_update_from_json(uint8_t index, const char *json_str, size_t length);

/**
 * @brief The stored schedule as JSON, with the same fields plus the time zone and `why` it is reported.
 * @return NULL without memory. Free it with free().
 */
char *device_schedule_to_json(uint8_t index, const char *why);

#ifdef __cplusplus
}
#endif

#endif // DEVICE_SCHEDULE_H
