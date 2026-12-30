# US-02: Login with lockout after 5 failed attempts

> **Plane:** VLS-2 · priority: high · labels: feature, area/api, area/mobile, area/web

**As a** registered user, **I want** to sign in with my email and password and stay signed in, **so that** I can reach my controllers
quickly while nobody else can guess their way in.

## Scope

In:

- Sign in, stay signed in, sign out, on mobile and web.
- Lock the account for 15 minutes after 5 wrong passwords.

Out:

- Biometric unlock, two-factor sign-in.
- A list of signed-in devices.
- Unlocking by an administrator.

## Acceptance criteria

1. **Sign in.** Given a verified user, when I enter the right email and password, then I land on the dashboard.
2. **Wrong details.** Given a wrong password or an unknown email, when I sign in, then I see the same message for both: "Email or
   password is incorrect". My email stays in the field.
3. **Lock.** Given 4 wrong passwords in a row, when I enter a 5th, then the account is locked for 15 minutes and I see how long is
   left and a link to reset my password.
4. **While locked.** Given a locked account, when I enter even the right password, then I am refused with the time left, and the lock
   is not extended.
5. **After the lock.** Given 15 minutes have passed, when I sign in with the right password, then it works. If I am wrong, I have
   5 tries again.
6. **Count resets.** Given some wrong passwords, when I sign in correctly, then the count returns to zero.
7. **Reset unlocks.** Given a locked account, when I reset my password (US-03), then I can sign in at once.
8. **Parallel guesses.** Given many wrong passwords sent at the same moment, then the count is exact and the account locks.
9. **Unconfirmed email.** Given I never confirmed my email, when I enter the right password, then a new code is sent and I see the
   code screen from US-01.
10. **Stay signed in.** Given I signed in within the last 30 days, when I reopen the app or reload the page, then I am still signed
    in. When an access token expires, I notice nothing.
11. **Sign out.** When I sign out, then this session ends on the server, stored tokens are removed, and going back doesn't show the
    dashboard.
12. **Stolen session.** Given a refresh token that was already used, when it is used again, then that session ends and must sign in
    again. Two requests from the same client at the same moment don't cause this.
13. **Signed-in areas.** Given I am signed out, when I open a dashboard address, then I see sign-in, and afterwards the page I asked
    for.

## API

`POST /api/v1/auth/login` takes `email` and `password`. `200`:

```json
{
  "access_token": "…",
  "refresh_token": "…",
  "expires_in_seconds": 900,
  "user": { "id": "…", "name": "Ana Pop", "email": "ana@example.com" },
  "account": { "id": "…", "name": "Ana Pop", "role": "OWNER" }
}
```

With `X-Client: web`, `refresh_token` is left out of the body and set as an `HttpOnly` cookie.

`POST /api/v1/auth/refresh` returns a new pair. `POST /api/v1/auth/logout` answers `204`. `GET /api/v1/me` returns `user` and
`account`.

| Status | `code` | When |
| --- | --- | --- |
| 401 | `invalid_credentials` | Wrong password or unknown email |
| 401 | `invalid_session` | Refresh token expired, revoked or reused |
| 403 | `email_unverified` | Right password, email not confirmed; includes `verification_token`, `code_sent`, `expires_in_seconds`, and `retry_after_seconds` when this hour's codes are used up |
| 403 | `user_disabled` | Blocked by an administrator |
| 409 | `refresh_conflict` | This refresh token was replaced less than 10 seconds ago; try again |
| 423 | `account_locked` | Locked; includes `retry_after_seconds` |
| 429 | `rate_limited` | Too many requests from this address |

## Screens

- **Login** (mobile and web) is the first screen: email, password with show/hide, "Log in", links to "Forgot password?" and "Sign up".
- Password managers and autofill work on both.
- The locked message counts down and re-enables the button at zero.
- **Sign out** is on the account page, one tap from the dashboard.

## Data

- `users`: add `failed_login_count`, `locked_until`, `sessions_revoked_at`, `last_login_at`.
- `refresh_tokens`: created by US-01 with `user_id`, `family_id`, `token_hash`, `expires_at`, `used_at`, `revoked_at`.

A lock is separate from `status`. `BLOCKED` stays an administrator's decision.

## Security notes

- Count failures in a single `UPDATE … RETURNING`. Reading, adding and saving would let parallel guesses slip through.
- Check the password for unknown emails too, against a fixed hash, so the answer takes the same time.
- Access tokens name their session, and every signed-in request checks that it hasn't ended. Signing out therefore works at once
  and not only when the token expires.
- Signing out needs the server. Without a connection the user is told, and stays signed in.
- Accept only the expected signing algorithm when reading a token.
- For 10 seconds after a refresh, the previous token is answered with "try again" instead of ending the session, so two browser
  tabs don't sign the user out.

## Tasks

API

- [x] Fix token expiry in `authentication.go`; default to 15 minutes
- [x] Migration for the lock columns
- [x] Lock logic with its settings: 5 failures, 15 minutes
- [x] Login, refresh with replacement and reuse detection, logout, `GET /me`
- [x] Refuse access tokens issued before `sessions_revoked_at`
- [x] Web cookie handling and allowed origins
- [x] Tests: lock timing, parallel failures on a real database, token reuse, unverified and blocked users

Shared client

- [x] Session handling with a single refresh at a time, with tests

Mobile

- [x] Sign in screen, secure storage, protected navigation, sign out, tests

Web

- [x] Sign in screen, protected routes, return to the requested page, sign out, tests

Waiting for other stories

- [x] "Forgot password?" on the sign-in screen, and in the locked message (US-03)
- [x] Move "Sign out" to the account page, and clear loaded data when the session ends (US-04)

## Depends on

- US-01, for users, accounts and the code screen.
