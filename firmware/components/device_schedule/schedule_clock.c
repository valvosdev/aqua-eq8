#include "schedule_clock.h"

#define DAY_MIN (24 * 60)
// Further back than any clock is ever set back.
#define LOOK_BACK_MIN (3 * 60)

// What the clock on the wall shows, in minutes since it showed 1 January 1970.
static int64_t wall_minute(int64_t minute)
{
    time_t at = (time_t)(minute * 60);
    struct tm t;
    localtime_r(&at, &t);
    int64_t years = t.tm_year - 70;
    // 1972 was the first leap year after 1970, and there is none missing before 2100.
    int64_t days = years * 365 + (years + 1) / 4 + t.tm_yday;
    return days * DAY_MIN + t.tm_hour * 60 + t.tm_min;
}

bool schedule_clock_is_due(time_t now, uint8_t hour, uint8_t minute, uint8_t days)
{
    int64_t m = now / 60;
    int64_t wall = wall_minute(m);

    // Set back lately, and this minute was there before?
    int64_t back = (wall_minute(m - LOOK_BACK_MIN) + LOOK_BACK_MIN) - wall;
    if (back > 0 && wall_minute(m - back) == wall)
        return false;

    // Usually this is one minute. Right after the clock was set forward it is all that was left out.
    for (int64_t w = wall_minute(m - 1) + 1; w <= wall; w++)
    {
        int weekday = (w / DAY_MIN + 4) % 7; // 1 January 1970 was a Thursday
        if (w % DAY_MIN == hour * 60 + minute && (days == 0 || (days & (1 << weekday))))
            return true;
    }
    return false;
}
