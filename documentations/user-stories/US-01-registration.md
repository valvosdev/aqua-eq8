# US-01: Registration with email verification

> **Plane:** VLS-1 · priority: high · labels: feature, area/api, area/mobile, area/web

**As a** new user, **I want** to sign up with my name, email and password and confirm my email, **so that** I have an account that
can own my irrigation controllers.

## Scope

In:

- Sign up with name, email and password, on mobile and web.
- Confirm the email with a 6-digit code; send a new code.
- Create the user's personal account and sign them in once confirmed.

Out:

- Sign in with Google or Apple, phone numbers.
- Inviting people to an account.
- Adding a device.
- Plans, payment and the sign-up rules for self-hosted instances. Until then, sign-up is open.

## Acceptance criteria

1. **Sign up.** Given a new email, when I enter my name, email and a valid password, then an inactive user is created, a code is
   emailed, and I see the code screen naming my email address.
2. **Confirm.** Given the live code, when I enter it, then my email is verified, my account is created with me as owner, and I am
   signed in on the dashboard.
3. **Wrong code.** Given a wrong code, when I submit it, then I see that it is wrong and can try again. After 5 wrong tries, that
   code stops working and I must ask for a new one.
4. **Expired code.** Given a code older than 10 minutes, when I enter it, then it is refused and I can ask for a new one.
5. **New code.** When I ask for a new code, then the old one stops working. The button waits 60 seconds between sends. After 5
   codes in an hour, I am told when I can try again.
6. **Email already registered.** Given a verified user with that email, when I sign up, then I am told so and offered "Sign in" and
   "Reset password". Capital letters and spaces around the address make no difference.
7. **Unfinished sign-up.** Given an email that signed up but was never confirmed, when someone signs up with it again, then the new
   name and password replace the old ones, a new code is sent, and the earlier sign-up can no longer be confirmed.
8. **Invalid input.** Given an empty name, a malformed email, or a password that is too short, too long or equal to the email, when
   I leave the field or submit, then the message appears next to that field.
9. **Only one account.** Given a slow connection, when the confirm request is sent twice, then one account exists.
10. **Email not sent.** Given that the mail service fails, when I sign up, then I still reach the code screen, told that the code
    couldn't be sent and that I can ask again.

## API

`POST /api/v1/auth/register`

```json
{ "name": "Ana Pop", "email": "ana@example.com", "password": "…" }
```

`201`:

```json
{ "verification_token": "…", "email": "ana@example.com", "code_sent": true, "expires_in_seconds": 600 }
```

`POST /api/v1/auth/verify` takes `verification_token` and `code`. It answers `200` with the session described in US-02.

`POST /api/v1/auth/resend` takes `verification_token`. It answers `200` with `code_sent` and `expires_in_seconds`.

| Status | `code` | When |
| --- | --- | --- |
| 400 | `invalid_name`, `invalid_email`, `password_too_short`, `password_too_long`, `password_is_email` | Input refused |
| 400 | `invalid_code` | Wrong or expired code |
| 400 | `code_attempts_exceeded` | 5 wrong tries; ask for a new code |
| 401 | `invalid_verification_token` | Expired, or replaced by a newer sign-up |
| 409 | `email_taken` | The email belongs to a verified user. Verify and resend answer it too once the sign-up is confirmed |
| 429 | `too_many_codes` | 5 codes in an hour; includes `retry_after_seconds` |

## Screens

- **Sign up** (mobile and web): name, email, password with show/hide, "Create account", link to "Sign in".
- **Confirm email** (mobile and web): six digits that accept paste and the phone's code suggestion, "Confirm email", "Send a new
  code" with its countdown, "Use a different email".

## Data

- `users`: create the table with `name`, `email`, `password_hash`, `status`, `email_verified_at`.
- `users`, code columns: `code_hash`, `code_purpose`, `code_expires_at`, `code_attempts`, `code_sends`, `code_sends_window_start`.
- `accounts` and `account_members`: create both.
- `refresh_tokens`: create, because confirming signs the user in. Refreshing and ending sessions is US-02.

Confirming updates the user and creates the account and its owner in one transaction.

## Security notes

- The `verification_token` is signed, lasts 24 hours, and carries a fingerprint of the password hash. Without it, a stranger could
  sign up with your email and their password, and your code would then activate **their** password.
- The code is stored as an HMAC with a server secret, never as text, and is never logged.
- The email doesn't greet by name: anyone can type any name and address, and we would deliver their text to a stranger.
- The unique index on lower-case email decides a race between two sign-ups.

## Tasks

API

- [x] Migration for `users`, `accounts`, `account_members`
- [x] Change the `User` entity to `name` and remove `TenantID` and `Role`
- [x] Email and password rules, code creation and checking, send limits
- [x] `Mailer` interface with three versions chosen by `AQUA_MAIL_TRANSPORT`: Brevo, SMTP, and console for local use
- [x] The code email as text and HTML, kept in this repo and not as a Brevo template
- [x] Register, verify and resend endpoints
- [x] Per-IP rate limit on `/auth/*`
- [x] Unit tests with an injected clock; database tests for the transaction and the unique email

Shared client

- [x] Registration calls and error codes, name and code rules, with tests
- [x] What both forms do, shared by the two apps

Mobile

- [x] Sign up and confirm email screens with tests

Web

- [x] Sign up and confirm email screens with tests

Waiting for other stories

- [x] "Sign in" link on the sign-up screen (US-02)
- [x] "Reset password" link for an email already registered (US-03)
- [ ] Land on the dashboard after confirming; until then it is the start screen with a welcome (US-04)

## Depends on

- FND-01 for migrations, errors and the local mail catcher. FND-02 for the app skeletons.
- For development and production only: `valvos.dev` authenticated in Brevo, with an API key (FND-04). Local work doesn't need it.
