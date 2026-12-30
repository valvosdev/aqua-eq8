-- Where controllers stand.
CREATE TABLE locations (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    account_id uuid NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    name       text NOT NULL,
    address    text NOT NULL DEFAULT '',
    -- A name such as "Europe/London", never an offset: that would be wrong for half of the year.
    time_zone  text NOT NULL,
    UNIQUE (id, account_id)
);
CREATE INDEX locations_account_id ON locations (account_id);

ALTER TABLE devices
    -- Empty for controllers from before there were locations: they keep the time zone they have.
    ADD COLUMN location_id    uuid,
    -- When to send the location's time zone next, and how often it was sent since the last change.
    ADD COLUMN clock_send_at  timestamptz,
    ADD COLUMN clock_attempts integer NOT NULL DEFAULT 0,
    -- Only a location of the same account, and none can be deleted while a controller is there.
    ADD CONSTRAINT devices_location FOREIGN KEY (location_id, account_id) REFERENCES locations (id, account_id);
CREATE INDEX devices_location_id ON devices (location_id);
CREATE INDEX devices_clock_send_at ON devices (clock_send_at) WHERE clock_send_at IS NOT NULL;
