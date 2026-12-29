# US-03: Forgot password

> **Plane:** VLS-3 · priority: high · labels: feature, area/api, area/mobile, area/web

**As a** user who forgot my password or got locked out, **I want** to set a new one with a code sent to my email, **so that** I get
back in without asking anyone.

## Scope

In:

- Ask for a code, enter it, choose a new password, on mobile and web.
- Lift a lock and end all other sessions.

Out:

- Changing the password while signed in.
- Changing the email address.

## Acceptance criteria

1. **Ask for a code.** When I enter my email, then I see "If an account exists for ana@example.com, we've sent a code", whether or not it
   exists.
2. **Enter the code.** Given the live code, when I enter it, then I can choose a new password.
3. **New password.** Given a right code, when I choose a valid password, then it is saved, I am signed in, and I land on the
   dashboard.
4. **Lock lifted.** Given my account is locked, when I finish the reset, then the lock and the failure count are gone. The lock
   doesn't stop me from entering the code.
5. **Other sessions end.** Given I am signed in elsewhere, when I reset my password, then those sessions must sign in again.
6. **One use.** Given a code or a finished reset, when either is used again, then it is refused.
7. **Wrong or expired code.** Given a wrong or expired code, when I enter it, then I am told the code is wrong or has expired and can
   ask for a new one. After 5 wrong tries, that code stops working.
8. **Too slow.** Given I entered the code more than 10 minutes ago, when I save the new password, then I am told to start again.
9. **Never confirmed.** Given I signed up but never confirmed my email, when I finish the reset, then my email counts as confirmed
   and my account is created, because the code proved the address is mine.
10. **Blocked users.** Given an administrator blocked me, when I ask for a code, then I see the same message as everyone and no code is
    sent.
11. **Too many requests.** Given 5 codes in an hour, when I ask again, then I see the same message as in 1, and no email is sent.
12. **Told about it.** When my password is reset, then I get an email saying so, without the password.

## API

| Call | Body | Answer |
| --- | --- | --- |
| `POST /api/v1/auth/password/forgot` | `email` | Always `202` with `expires_in_seconds` |
| `POST /api/v1/auth/password/forgot/verify` | `email`, `code` | `200` with `reset_token`, `expires_in_seconds` |
| `POST /api/v1/auth/password/reset` | `reset_token`, `password` | `200` with the session from US-02 |

| Status | `code` | When |
| --- | --- | --- |
| 400 | `invalid_code` | Wrong, expired or used up, or no such user: the same answer for all |
| 400 | `password_too_short`, `password_too_long`, `password_is_email` | Password refused |
| 401 | `invalid_reset_token` | Expired or already used |
| 429 | `rate_limited` | Too many requests from this address |

## Screens

One flow in three steps, mobile and web:

1. **Forgot password**: email, filled in from the sign-in screen, "Send code".
2. **Enter code**: six digits, "Continue", "Send a new code" with a 60-second countdown.
3. **New password**: password with show/hide, "Save new password".

Going back a step keeps what was entered, and going on again with the same email doesn't send another code within 60 seconds. Leaving
the flow drops the code and the reset token.

## Data

- Uses the code columns from US-01 with purpose `reset`. A `reset` code can't confirm an email, nor the other way round.
- `users`: add `password_changed_at`.

## Security notes

- The email is sent after the response, so the time taken doesn't reveal whether the account exists.
- The reset token is signed, lasts 10 minutes, and carries a fingerprint of the current password hash. Changing the password makes it
  useless, with nothing to store.
- Asking for a code doesn't end sessions or change the password, so a stranger can't disturb anyone by asking.

## Tasks

API

- [x] Migration for `password_changed_at`
- [x] Forgot, verify and reset endpoints; reset token
- [x] End all sessions, clear the lock, share the activation step with US-01
- [x] Emails: reset code, password changed
- [x] Tests: same answer for unknown users, locked user can reset, one use, sessions ended

Shared client

- [x] API calls and error codes

Mobile

- [x] Three-step flow with tests

Web

- [x] Three-step flow with tests

## Depends on

- US-01 for codes and email, US-02 for sessions and the lock.
