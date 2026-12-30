-- One row for each time a zone was open, as the device reported it.
CREATE TABLE zone_runs (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    device_id   uuid NOT NULL REFERENCES devices (id) ON DELETE CASCADE,
    zone_number integer NOT NULL CHECK (zone_number BETWEEN 1 AND 8),
    -- controller: a button or a schedule. The firmware doesn't say which.
    source      text NOT NULL CHECK (source IN ('app', 'controller')),
    user_id     uuid REFERENCES users (id) ON DELETE SET NULL,
    started_at  timestamptz NOT NULL,
    ended_at    timestamptz
);
CREATE INDEX zone_runs_newest ON zone_runs (device_id, started_at DESC, id);
CREATE UNIQUE INDEX zone_runs_open ON zone_runs (device_id, zone_number) WHERE ended_at IS NULL;
