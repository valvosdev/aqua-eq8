CREATE TABLE devices (
    id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at           timestamptz NOT NULL DEFAULT now(),
    updated_at           timestamptz NOT NULL DEFAULT now(),
    account_id           uuid NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    -- The ids stored on the device. They are part of its topics.
    mqtt_tenant_id       text NOT NULL,
    mqtt_device_id       text NOT NULL,
    name                 text NOT NULL,
    -- How long the device waits between opening the master valve and the zone.
    master_delay_seconds integer NOT NULL DEFAULT 5 CHECK (master_delay_seconds >= 0),
    last_seen_at         timestamptz,
    UNIQUE (mqtt_tenant_id, mqtt_device_id)
);
CREATE INDEX devices_account_id ON devices (account_id);

CREATE TABLE zones (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    device_id   uuid NOT NULL REFERENCES devices (id) ON DELETE CASCADE,
    number      integer NOT NULL CHECK (number BETWEEN 1 AND 8),
    name        text NOT NULL,
    -- What the device reported last, and when.
    state       text NOT NULL DEFAULT 'off' CHECK (state IN ('off', 'on')),
    reported_at timestamptz,
    is_master   boolean NOT NULL DEFAULT false,
    -- The device itself closes a zone after 7200 seconds.
    max_seconds integer NOT NULL DEFAULT 3600 CHECK (max_seconds BETWEEN 1 AND 7200),
    ends_at     timestamptz,
    -- When the API next sends "off". Saved before "on" is sent, so that a restart can't leave a valve open.
    close_at    timestamptz,
    UNIQUE (device_id, number)
);
CREATE INDEX zones_close_at ON zones (close_at) WHERE close_at IS NOT NULL;

CREATE TABLE commands (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    device_id       uuid NOT NULL REFERENCES devices (id) ON DELETE CASCADE,
    user_id         uuid REFERENCES users (id) ON DELETE SET NULL,
    kind            text NOT NULL CHECK (kind IN ('on', 'off', 'stop')),
    zone_number     integer,
    seconds         integer,
    status          text NOT NULL CHECK (status IN ('pending', 'sent', 'done', 'failed')),
    reason          text,
    idempotency_key text,
    -- Without an answer by then, the command has failed.
    expires_at      timestamptz NOT NULL,
    settled_at      timestamptz
);
CREATE INDEX commands_open ON commands (device_id, expires_at) WHERE status IN ('pending', 'sent');
CREATE UNIQUE INDEX commands_idempotency_key ON commands (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
