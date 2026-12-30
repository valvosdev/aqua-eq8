-- Whether the device is connected to the broker. Empty until its firmware reports that.
ALTER TABLE devices ADD COLUMN online boolean;
