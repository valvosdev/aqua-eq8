CREATE TABLE users (
    id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at              timestamptz NOT NULL DEFAULT now(),
    updated_at              timestamptz NOT NULL DEFAULT now(),
    name                    text NOT NULL,
    email                   text NOT NULL,
    password_hash           text NOT NULL,
    status                  text NOT NULL DEFAULT 'INACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE', 'BLOCKED')),
    email_verified_at       timestamptz,
    -- The one live code, as an HMAC, and what it is for.
    code_hash               text NOT NULL DEFAULT '',
    code_purpose            text NOT NULL DEFAULT '',
    code_expires_at         timestamptz,
    code_attempts           integer NOT NULL DEFAULT 0,
    code_sends              integer NOT NULL DEFAULT 0,
    code_sends_window_start timestamptz
);
-- Decides a race between two sign-ups with the same address.
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

CREATE TABLE accounts (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    name       text NOT NULL,
    timezone   text NOT NULL DEFAULT 'UTC'
);

CREATE TABLE account_members (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    account_id uuid NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    role       text NOT NULL CHECK (role IN ('OWNER', 'OPERATOR', 'VIEWER')),
    UNIQUE (account_id, user_id)
);
CREATE INDEX account_members_user_id ON account_members (user_id);
