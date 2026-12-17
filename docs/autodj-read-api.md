# AutoDJ: read-only inbox
GET `/api/autodj/v1/inbox?section=orders` or `section=greetings`.
The route is separate from the editor login and does not change submissions, tickets,
draws, radio, or admin APIs. There is no write method. It excludes attachments, postcards,
account IDs, and email columns. The editorial text can itself contain personal information:
consume only the minimum needed, do not log bodies or reuse them outside the programme.

- Provision a separate random 32-byte key (base64url, no padding) via an approved secret store.
  The production Worker receives only its lowercase SHA-256 hexadecimal digest in
  `AUTODJ_READ_TOKEN_SHA256`, provisioned in the existing production secret mount.
  The authorised client retrieves the original from its own secret store and uses
  `Authorization: Bearer …` only over HTTPS. Never write either credential into the repo,
  chat, Dropbox or automation instructions. The editor password does not work here.
  Rotate/revoke by replacing/removing the digest and restarting through normal operations.
- Production stays fail-closed (401) with the secret absent, malformed or incorrect.
  Keep the browser path active until the actual production client passes a fresh read-only
  smoke check. No database migration or production data copy is needed.
- The first request defaults to the preceding 24 hours. An explicit `after_ms` is an
  epoch millisecond timestamp; follow `next.after_ms` and `next.after_id` exactly while
  `has_more` is true. Keep separate cursors for orders and greetings and persist after
  durable processing, not just receipt. An empty page has `next: null`: retain the old
  cursor. `limit` is 1–100. Keep deduplication by `source_id` and distinguish “not found”
  from transport, 401 and 503; reconcile against a recent overlapping window if a write
  becomes visible late. Do not equate this endpoint with moderation or airplay status.
- Before a production switch: verify denial with missing/wrong service key, two authorised
  read-only queries with only allowed fields, unchanged public health and editor access,
  and that the actual unattended runner can retrieve its credential without prompts.
  Fall back to the existing browser flow if the new route or its credential is unavailable.
