# Database changes

One file per change: `0001_users_and_accounts.sql`, `0002_…`. Numbers have four digits and only go up.

- Files run in order, once each, in their own transaction. Don't write `BEGIN` or `COMMIT`.
- Never edit a file that has reached `development`: add a new one. The program refuses changed files.
- The previous version of the API must keep working with the new schema, so that a release can be rolled back.
- Run them with `make migrate` in `api/`.
