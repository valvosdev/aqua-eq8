-- Since when the device should have the plan, but hasn't confirmed it. Empty once it has, and before anything was sent.
ALTER TABLE schedules ADD COLUMN waiting_since timestamptz;
