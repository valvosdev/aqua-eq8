#ifndef SCHEDULE_CLOCK_H
#define SCHEDULE_CLOCK_H

#include <stdbool.h>
#include <stdint.h>
#include <time.h>

/**
 * @brief Whether a daily start is due in the minute of `now`, by the local clock.
 *
 * Every start comes exactly once a day, also when the clock changes. One in the hour that is left out when summer time
 * begins is due right after the change. In the hour that comes twice when it ends, only the first time counts.
 *
 * @param days bit 0 is Sunday; 0 is every day
 */
bool schedule_clock_is_due(time_t now, uint8_t hour, uint8_t minute, uint8_t days);

#endif // SCHEDULE_CLOCK_H
