-- The time zone the device keeps, as a POSIX string. Empty until it reports its schedules.
ALTER TABLE devices ADD COLUMN time_zone text;

-- What the user wants in each of the device's four slots.
CREATE TABLE schedules (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now(),
    device_id     uuid NOT NULL REFERENCES devices (id) ON DELETE CASCADE,
    slot          integer NOT NULL CHECK (slot BETWEEN 1 AND 4),
    name          text NOT NULL DEFAULT '',
    is_active     boolean NOT NULL DEFAULT false,
    -- Minutes after midnight, in the device's time zone. Empty: it only runs when started by hand.
    start_minute  integer CHECK (start_minute BETWEEN 0 AND 1439),
    -- One bit per weekday, the lowest is Sunday.
    days          integer NOT NULL DEFAULT 127 CHECK (days BETWEEN 1 AND 127),
    pause_seconds integer NOT NULL DEFAULT 0 CHECK (pause_seconds BETWEEN 0 AND 3600),
    steps         jsonb NOT NULL DEFAULT '[]',
    -- When the device reported exactly this. Empty: it may still have something else.
    saved_at      timestamptz,
    -- When to send it next, and how often it was sent since the last change.
    send_at       timestamptz,
    attempts      integer NOT NULL DEFAULT 0,
    UNIQUE (device_id, slot)
);
CREATE INDEX schedules_send_at ON schedules (send_at) WHERE send_at IS NOT NULL;

-- Nothing is sent for these until the device reports its schedules, which only firmware from January 2027 does.
INSERT INTO schedules (device_id, slot) SELECT d.id, s FROM devices d, generate_series(1, 4) s;
