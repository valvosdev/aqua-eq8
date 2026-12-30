ALTER TABLE users
    -- Wrong passwords in a row. Changed only by one UPDATE, so that parallel guesses all count.
    ADD COLUMN failed_login_count  integer NOT NULL DEFAULT 0,
    ADD COLUMN locked_until        timestamptz,
    -- Access tokens issued before this are refused.
    ADD COLUMN sessions_revoked_at timestamptz,
    ADD COLUMN last_login_at       timestamptz;
