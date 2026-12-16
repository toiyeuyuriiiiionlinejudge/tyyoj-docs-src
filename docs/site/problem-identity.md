# Problem identity, URLs and contest access

## What survives a rename

Migration 020 adds a unique 64-character lowercase hexadecimal UID generated from 32 random bytes for problems (also exposed as `problemid` in API DTOs). Migration 021 extends immutable 64-character hex identifiers (`tyyoj_shared::identity::Hex64Id`) to `users.userid`, `contests.contestid`, `organizations.orgid`, and `problem_groups.groupid`, while preserving human-friendly slugs (`/user/{ident}`, `/contest/{ident}`, `/organization/{ident}`) alongside `{type}id` lookups. PostgreSQL preserves numeric foreign keys and reserves issued UIDs in `problem_identity`, even after deletion. A clone gets a new UID. A restore of the same database retains the original. Knowing a UID grants no access.

The five editable URLs are `/problem/{code}`, `/contest/{key}`, `/organization/{slug}`, `/blog/{slug}` and `/problems?group={shortname}`. Saving a new name releases the old one immediately. It returns HTTP 404 until reused, then identifies only its new owner. Refresh saved links manually. There are no aliases. Reverting into an occupied name returns 409.

Editors send the original `expected_uid` for a problem or `expected_id` for a contest, organization or blog. A conflict or stale editor returns 409. Reload and compare the identity before retrying. Contest mappings include `problem_uid`. Group administrators use `POST /api/v2/admin/problem-groups` and `PUT /api/v2/admin/problem-groups/{id}` with `name`, `shortname`, `description` and, for an edit, `expected_shortname`. The group filter uses the URL name. Membership uses `problem_group_id`. Vietnamese names get initial ASCII forms and deterministic collision suffixes. These groups are independent of RBAC.

## Access and participation

Both statement URLs below check the same grants. The direct URL selects a single eligible contest for a contest-only problem. Multiple contests require an explicit choice when there is no standalone context. An ambiguous POST returns 409 with `CONTEXT_SELECTION_REQUIRED`. For independent practice use `practice=true`. An invalid explicit contest fails even if a different context is available. A private organization grant depends on current membership or administrative access.

Choose **Leave Contest** in the header and confirm. The authenticated endpoint affects only your registration. Repeated requests leave `leave_count` unchanged. Withdrawal records `left_at` and closes contest-derived access to private statements, PDF export, chat, source, feedback and submission history. Other grants still apply to the problem. They do not unlock the withdrawn contest’s private submissions. Authorized staff retain their existing permissions.

Re-register in the original mode. Windows, invitation lists, membership, access codes, bans and disqualification are checked again. The participation and virtual clocks keep running. Scores, attempts, penalties and rating history remain. The server clears `left_at`, sets `last_rejoined_at` and records transitions in `contest_membership_events`. Active counts exclude withdrawn users.

## API examples

Use a bearer token. Replace example identifiers with values read from the API. Responses show selected fields.

```http
GET /api/v2/problem/shoesort
GET /api/v2/contest/round1/problem/shoesort
```

```json
{"data":{"code":"shoesort","uid":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef","access_context":{"type":"contest","contest_key":"round1","contest_id":7,"can_submit":true},"requires_context_selection":false}}
```

```http
POST /api/v2/problem/shoesort/submit
Content-Type: application/json

{"contest_key":"round1","contest_id":7,"language":"PY3","source_code":"print(5)","problem_uid":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"}
```

```http
POST /api/v2/contest/round1/leave
```

```json
{"status":"success","data":{"contest_key":"round1","is_registered":false,"has_left":true,"can_rejoin":true}}
```

```http
POST /api/v2/contest/round1/register
Content-Type: application/json

{"is_virtual":false,"spectate":false}
```

```http
PUT /api/v2/admin/problem/shoesort
Content-Type: application/json

{"expected_uid":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef","code":"shoesort2026"}
```

## Bridge, cache and storage

The `handshake_v2` bridge requires an updated worker. Discovery, jobs, retries, pretests, system tests, rejudging and updates use UIDs. Never mix old workers or queued legacy payloads into this deployment. Drain Redis priority streams p0 through p3. Problem ZIP sessions retain the target UID and check permissions again on completion. Restart sessions created before 020. The only grading directory is `$TYYOJ_PROBLEMS_DIR/<uid>/`.

Public detail keys include UID, revision and language. Authenticated requests use private, no-store responses. Socket.IO checks protected rooms against the API and rechecks delayed delivery. Membership and URL changes invalidate client data across connected tabs. Previously downloaded copies remain outside server control.

A PDF stored at `/media/{id}` and attached to a problem requires access to at least one linked statement. Third-party public links remain subject to the hosting provider’s policy. Data editors send `X-Problem-Uid`. For `POST /api/v2/uploads/init`, send `target_uid` alongside `target_code` to detect a stale tab.

## Isolated verification

Migration cases A–K passed with 20 SQLx versions. The original problem received AC before the rename and on rejudge. The replacement received AC for its own answer and WA for the old answer. The browser suite checked withdrawal and keyboard behavior in both languages and both themes. The regression suites A–E run within unit tests.

## Upgrade from 019

Run all isolated checks on 17729 first. Keep a private directory on the same filesystem as the problem volume, record old image IDs and preserve the previous frontend bundle. Check available space for two backups and a full copy of the data. The following commands assume the production environment and an absolute, new `CHECKPOINT` directory outside the checkout.

```bash
set -euo pipefail
scripts="$TYYOJ_ROOT/tyyoj-infra/scripts"
mkdir -m 700 "$CHECKPOINT"
export TYYOJ_UID_RECOVERY="$CHECKPOINT"
TYYOJ_BACKUP_DIR="$CHECKPOINT/initial" "$scripts/backup_prod.sh"
backups=("$CHECKPOINT"/initial/*/)
export TYYOJ_UID_BACKUP="${backups[0]}"
"$scripts/restore_prod.sh" --verify-only "$TYYOJ_UID_BACKUP"
"$scripts/deploy_prod_port7729.sh"
```

Deployment checks the inventory, stops ingress, drains grading, stops application writers, verifies a second backup, runs SQLx and verifies the UID copy before starting the new stack. Expect 20 successful migrations. The isolated migration suite tests the old SHA-384, deterministic group collisions, immutable identity and replay.

Keep writers stopped on any mismatch. Inspect `mapped.tsv` and `recovery/manifest.json` privately. For an interrupted copy after SQLx, run the commands below. Resolve orphan, missing or conflicting entries first. Only clear the pending marker after verification. Run the deployment again, check both health routes on 7729, compare historical counts and submission hashes and confirm a judge is online.

```bash
volume="$(podman volume inspect tyyoj_problems_data --format '{{.Mountpoint}}')"
storage() {
  podman unshare python3 "$scripts/problem_storage.py" "$1" \
    --root "$volume" --inventory "$CHECKPOINT/mapped.tsv" --recovery "$CHECKPOINT/recovery"
}
storage apply
storage verify
mv "$HOME/.cache/tyyoj/uid-cutover.pending" "$CHECKPOINT/completed"
```

For rollback before writes resume, keep ingress closed. Use `storage rollback` to verify and return the originals. Restore the matching quiescent database from `snapshots/`, old images, configuration and frontend together. Verify the backup with `restore_prod.sh --verify-only` first. Never start 019 against UID storage. If writes have resumed, reconcile them before any restore.
