// Runs on a computer, without the controller:
//   cc -Wall -Wextra -I ../components/device_schedule/include test_schedule_clock.c ../components/device_schedule/schedule_clock.c -o /tmp/clock && /tmp/clock
#include <stdio.h>
#include <stdlib.h>
#include "schedule_clock.h"

static int failures = 0;

// Goes through every minute from `from` on, and compares the starts with `want`, which ends with 0.
static void expect(const char *what, const char *zone, time_t from, int hours, int hour, int minute, int days, const time_t *want)
{
    setenv("TZ", zone, 1);
    tzset();
    for (time_t t = from; t < from + hours * 3600; t += 60)
    {
        bool due = schedule_clock_is_due(t + 7, hour, minute, days);
        if (due != (*want == t))
        {
            printf("FAILED %s: %s at %ld\n", what, due ? "started" : "didn't start", (long)t);
            failures++;
        }
        if (*want == t)
            want++;
    }
    if (*want != 0)
    {
        printf("FAILED %s: not all starts came\n", what);
        failures++;
    }
}

int main(void)
{
    const char *london = "GMT0BST,M3.5.0/1,M10.5.0", *cuba = "CST5CDT,M3.2.0/0,M11.1.0/1", *lord_howe = "<+1030>-10:30<+11>-11,M10.1.0,M4.1.0";
    const time_t march = 1806105600;   // 2027-03-27 00:00 UTC; the clock changes a day later at 01:00 UTC
    const time_t october = 1824854400; // 2027-10-30 00:00 UTC; the same
    const time_t day = 86400, h = 3600, m = 60;

    expect("ordinary days", london, march - 3 * day, 72, 6, 30, 0,
           (time_t[]){march - 3 * day + 6 * h + 30 * m, march - 2 * day + 6 * h + 30 * m, march - day + 6 * h + 30 * m, 0});
    expect("left out 1:00", london, march, 72, 1, 0, 0, (time_t[]){march + h, march + day + h, march + 2 * day, 0});
    expect("left out 1:30", london, march, 72, 1, 30, 0, (time_t[]){march + h + 30 * m, march + day + h, march + 2 * day + 30 * m, 0});
    expect("2:00, the first that exists", london, march, 48, 2, 0, 0, (time_t[]){march + 2 * h, march + day + h, 0});
    expect("twice 1:00", london, october, 72, 1, 0, 0, (time_t[]){october, october + day, october + 2 * day + h, 0});
    expect("twice 1:30", london, october, 72, 1, 30, 0, (time_t[]){october + 30 * m, october + day + 30 * m, october + 2 * day + h + 30 * m, 0});
    expect("2:00, after it", london, october, 72, 2, 0, 0, (time_t[]){october + h, october + day + 2 * h, october + 2 * day + 2 * h, 0});
    expect("only Sundays", london, march, 72, 1, 30, 1, (time_t[]){march + day + h, 0});
    expect("not on Sundays", london, march, 72, 1, 30, 0x7E, (time_t[]){march + h + 30 * m, march + 2 * day + 30 * m, 0});
    // Sunday 14 March 2027, 05:00 UTC: midnight itself is left out, and the start still belongs to Sunday.
    expect("midnight left out", cuba, 1804896000, 60, 0, 30, 1, (time_t[]){1805000400, 0});
    // Half an hour back on Sunday 4 April 2027, 15:00 UTC on Saturday.
    expect("half an hour twice", lord_howe, 1806710400, 48, 1, 45, 0, (time_t[]){1806763500, 1806851700, 0});
    expect("no summer time", "IST-5:30", march, 48, 0, 0, 0, (time_t[]){march + 18 * h + 30 * m, march + day + 18 * h + 30 * m, 0});
    expect("no time zone", "", march, 24, 0, 0, 0, (time_t[]){march, 0});

    printf(failures ? "%d failures\n" : "all right\n", failures);
    return failures != 0;
}
