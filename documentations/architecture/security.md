# Security

Legend: 🟢 exists today · 🟣 new, to be built · 🟠 open question

Water runs when the wrong person gets in, so the device side matters as much as sign-in.

## Sign-in rules 🟢

| Rule | Value | Setting |
| --- | --- | --- |
| Password | 8 characters to 72 bytes, and not the email address. No forced symbols | |
| Password storage | bcrypt 🟢 | |
| Wrong passwords before a lock | 5 | `AQUA_AUTH_MAX_LOGIN_FAILURES` |
| Lock | 15 minutes; a password reset lifts it at once | `AQUA_AUTH_LOCKOUT` |
| Code | 6 random digits, 10 minutes, one use | `AQUA_AUTH_CODE_TTL` |
| Wrong tries per code | 5, then that code is void | `AQUA_AUTH_MAX_CODE_ATTEMPTS` |
| Codes sent | 5 per hour per user | `AQUA_AUTH_MAX_CODE_SENDS` |
| Access token | 15 minutes | `AQUA_JWT_TOKEN_EXPIRY` |
| Refresh token | 30 days, replaced on every use | `AQUA_JWT_REFRESH_TOKEN_EXPIRY` |
| Requests per IP on `/auth/*` | 20 per minute | `AQUA_AUTH_RATE_LIMIT` |

- **Codes and refresh tokens are stored only as hashes.** Codes use HMAC with a server secret, because a plain hash of six digits
  can be reversed by trying them all.
- **A reused refresh token ends that whole session.** It means a copy exists. In the first 10 seconds it only gets "try again",
  because two browser tabs share one token.
- **Every signed-in request checks its session** in the database, so signing out or blocking a user works at once. An open live
  stream checks every 25 seconds.
- **SQL never reaches the logs,** because its values hold email addresses.
- **A password reset ends every session.** Access tokens issued before `sessions_revoked_at` are refused. The user
  gets an email saying the password was changed.
- **A reset token works once.** It carries a fingerprint of the old password hash, so the new password makes it useless.
- **Access, verification and reset tokens are signed with different keys**, so one can't pass for another. All keys are derived from
  the one `AQUA_JWT_SECRET`. Refresh tokens are random values.
- **The per-IP limit counts the caller's own address.** Behind a proxy, list it in `AQUA_TRUSTED_PROXIES`; otherwise everyone shares
  one limit. Refresh and sign-out have their own count of the same size. `X-Forwarded-For` from anyone else is ignored. While Redis is down there is no limit.

### Does an account exist?

Forgot password never reveals it: the answer is the same, and the lookup and the email happen after it, so its timing gives nothing
away either. Registration does ("already registered"), and so does the lock message after 5 tries. We accept
that for clearer messages, with the per-IP limit making bulk checks slow.

## Who may do what 🟣

| | Owner | Operator | Viewer |
| --- | --- | --- | --- |
| See devices, zones, history | Yes | Yes | Yes |
| Start and stop zones | Yes | Yes | No |
| Rename zones | Yes | Yes | No |
| Edit schedules | Yes | Yes | No |
| Add or remove devices, change master valve | Yes | No | No |
| Manage members | Yes | No | No |

v1 creates only owners. Every query filters by account, and another account's device answers `404`, not `403`.

## Device identity

Today 🟢:

- Every device is built with the **same client certificate and private key**, from `deployment/certs/`.
- The broker configuration has **no access rules**. Anyone holding that certificate can read and command every device.
- The firmware **doesn't check the broker's name** (`skip_cert_common_name_check`).
- Secure Boot and Flash Encryption are off, so the key can be read from a device's flash.
- The BLE setup PIN is the same on every device and printed in the source. Whoever is in range while a controller waits for setup can
  take it. The session itself is encrypted (SRP6a, AES-GCM), so nobody can read the Wi-Fi password on the way.
- The app doesn't store the Wi-Fi name or password, and the server never gets them. The controller keeps both, readable in its flash.
- The broker also opens port 9001 (WebSocket) **without TLS**. Nothing uses it.

This is acceptable for one owner's devices on a private network. It isn't for a second customer, and paid hosting depends on fixing it.

Needed before a second customer 🟣:

1. **A certificate per device**, its common name being the device id. The broker already uses the certificate name as the username
   (`use_identity_as_username`).
2. **Access rules by that name:** `pattern readwrite tenant/+/device/%u/#`. The API gets its own certificate with access to all
   devices.
3. The broker's name in its certificate, and the check switched on.
4. Port 9001 closed.
5. A BLE PIN per device, printed on its label.
6. Certificates and broker address delivered during BLE setup, not built into the firmware. Published firmware must contain no key, and
   the same firmware must work with our hosting and with someone's own server.
7. Flash Encryption and Secure Boot on production units. Both are permanent on the chip, so try them on a spare board first.

## Main threats

| Threat | Answer |
| --- | --- |
| Password guessing | Lock, per-IP limit |
| Locking someone out on purpose | The lock is short and a reset lifts it. Buttons on the device always work |
| Signing up with someone else's email | The account is inactive until the code is entered, and the code works only together with that sign-up's own token (US-01) |
| Stolen phone | Refresh token in secure storage; a password reset ends all sessions |
| Script injection on the web | Refresh token unreadable by scripts, access token only in memory, strict content security policy |
| Access to another account's device | Account filter in every query, tested for every endpoint |
| A valve left open | Maximum run time on the device, not only in the API |
| Replayed or repeated command | Command ids remembered by the device; commands never retained |

## Secrets

Never in the repo, in these documents or in logs. Locally they live in a git-ignored `.env`, on the cluster in Kubernetes Secrets.
`deployment/certs/` is git-ignored and must stay so.
