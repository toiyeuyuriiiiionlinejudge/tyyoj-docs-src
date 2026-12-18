# REST API v2, RBAC & Real-Time Interfaces

> For a 019 upgrade, first follow [Problem identity, URLs and contest access](/site/problem-identity.md).

All backend REST endpoints are served under `/api/v2/` behind Nginx Port `7729` (`http://localhost:7729/api/v2/`), with compatible auth aliases mounted under `/api/auth/`.

---

## 1. Authentication, Session Cookies & Admin Tiers

- **Login, Registration & Profile**:
  - `POST /api/v2/login` (aliases: `/api/v2/auth/login`, `/api/auth/login`, `/api/login`) — Argon2id + legacy Django PBKDF2 auto-upgrade.
  - `POST /api/v2/register` (aliases: `/api/v2/auth/register`, `/api/auth/register`, `/api/register`; SPA route `/register`) — gated by persisted `misc_config('allow_registration')` (defaults to `true` when unset; managed via `PUT /api/v2/admin/config`).
  - `GET/PATCH /api/v2/me` (aliases: `/api/v2/auth/me`, `/api/me`, `/api/auth/me`) and `POST /api/auth/logout` (`/api/v2/auth/logout`).
  - Raw passwords bypass HTML/script-injection transforms so arbitrary printable symbols work cleanly alongside password complexity/HIBP checks, while non-password profile fields (`username`, `email`, `first_name`, `last_name`) enforce `reject_script_injection`.
- **Sessions**: Both login and registration persist a bearer token in `user_tokens`, attach `Set-Cookie: tyyoj_session=<token>; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000` (`; Secure` when HTTPS is terminated), and return `{ status, token, user }` (registration also includes `activation_key` and the full `user` DTO). Both `tyyoj_session` and legacy `tyyoj_token` cookies, as well as `Authorization: Bearer`, are accepted.
- **2FA**: TOTP provisioning & step anti-replay (`last_totp_step`), WebAuthn FIDO2 registration & monotonic `sign_count` verification.
- **Role Hierarchy (`admin_tier`)**:
  - `owner`: Full superuser + secret settings (`media_base_url`, `cloudflared` tunnel provisioning, admin tier assignment).
  - `super_admin`: Platform administration, user bans/impersonation, judges, media quota management.
  - `content_admin` & `curator`: Scoped authoring/curation and media storage quotas (2 GB / 512 MB defaults).
  - Regular users receive generic sanitized error payloads without internal stack traces or PostgreSQL constraint leaks.

---

## 2. Core Endpoints Overview

| Domain | Endpoints | Notes |
|---|---|---|
| **Health** | `GET /api/health`, `GET /api/v2/health` | Returns `environment` (`development` / `test` / `production`), `database`, `redis`, `ide_runner` (`up` / `down`), `online_judges` |
| **Problems** | `GET/POST /api/v2/problems`, `GET/POST /api/v2/admin/problems`, `GET/PUT/DELETE /api/v2/problem/{code}`, `POST /api/v2/problem/{code}/submit`, `GET /my-last-submission`, `POST /api/v2/admin/problems/{code}/checker`, `PUT/DELETE /translations/{lang}`, `POST/GET /data` | Single-flight Redis cache, minimal creation (`code` + `name` -> `201 Created`), nullable `difficulty_rating` (`NULL` = Unrated / `Chưa xác định` or `1..=4000`), `?unrated=true`, `?min_rating=&max_rating=&sort=rating_asc\|rating_desc` (`NULLS LAST`), immediate custom checker compile-on-upload (`testlib.h` bundled offline), `io_method`/`io_input_file`/`io_output_file`, caller-scoped `last_submission`, `short_circuit` (`false` default), `testcase_visibility` (`case_verdict_only` default) |
| **Users & Profiles** | `GET /api/v2/users`, `GET /api/v2/user/{username}`, `GET/PUT/PATCH /api/v2/me/profile` | Public rankings (excludes inactive/banned/unlisted users) and complete profile fields (`first_name`, `last_name`, `display_name_override`, `school`, `website_url`, `timezone` IANA-validated, `default_language`, `ui_language`, sanitized `bio`/`about`, `badges`, `display_badge`, `rating_brackets`) |
| **Submissions, Rejudge & IDE** | `POST /api/v2/problem/{code}/submit`, `GET /api/v2/submissions`, `GET /api/v2/problem/{code}/submission/{hash}`, `GET /api/v2/submission/{id_or_hash}`, `POST /api/v2/submission/{id_or_hash}/rejudge` (`/abort`), `POST /api/v2/admin/problems/{code}/rejudge`, `POST /api/v2/contest/{key}/rejudge`, `POST /api/v2/ide/run`, `/api/v2/ide/cloud*` | Submit (`201`, `status: "queued"`) issues deterministic 64-char SHA-256 `public_id` + 7-char `short_id` alongside `problem_code` (`PA` partial verdict supported for `testlib.h` `quitp()`); submission lookup resolves canonical `problem_code` + 64-char hash, unique `>=7`-char prefix, or legacy numeric ID; `p3` priority rejudge queue drained actively across `p0 > p1 > p2 > p3`; `tyyoj-ide-runner` handles both isolated Live IDE execution and custom checker compilation |
| **Contests** | `GET/POST /api/v2/contests`, `GET/PUT/DELETE /api/v2/contest/{key}`, `/register`, `/participate`, `/scoreboard`, `/clarifications`, `/problem/{code}`, `/problem/{code}/submit`, `/export-statements` | 6 scoring formats, virtual/spectator/private access gating, Redis scoreboard cache, start-time problem gating, A4 statement packet export |
| **Contest Anti-Cheat** | `GET /api/v2/contest/{key}/anticheat`, `POST /flags/{flag_id}/dismiss`, `POST/DELETE /bans/{user_id}*`, `GET /api/v2/contest-id/{id}/can-admin` | Tokenized Winnowing plagiarism flags, auto/manual temporary contest bans (`403`), realtime ACL |
| **Settings, Avatars & Backgrounds** | `GET/PATCH/PUT /api/v2/user/settings`, `GET/PUT /api/v2/me/profile`, `POST/DELETE /api/v2/user/settings/avatar`, `GET /avatars/{id}.webp`, `POST/DELETE /api/v2/me/background`, `PUT /api/v2/me/background/settings`, `GET /backgrounds/{sha256}.webp` | EXIF-stripped WebP pipelines: `min(dim, 512)` 1:1 avatars (`7d` cache) & proportional `<= 1920x1080` PNG/JPEG/WebP custom backgrounds (`1y` immutable cache, configurable opacity `20..95` & blur `0..24`), plus complete personal profile & timezone synchronization |
| **Uploads & Media** | `POST /api/v2/uploads/init`, `PUT /uploads/{id}/chunk/{idx}`, `POST /uploads/{id}/complete`, `POST /api/media/upload`, `GET /media/{id}` | SHA-256 verified 2 MB chunks (256 MB cap), centralized Media Library picker, magic-byte validation (`png`/`jpeg`/`webp`/`gif`/`pdf`), safe `inline` allowlist + `attachment` fallback |
| **Admin Site Settings & `BASE_URL`** | `GET/PUT /api/v2/admin/settings`, `GET/PUT /api/v2/admin/config` | Global-admin-only (`owner`/`super_admin`) dynamic `base_url` stored in `misc_config('base_url')` with `http(s)://` validation |
| **Judges GUI** | `GET /api/v2/status`, `GET/POST /api/v2/admin/judges`, `PUT/DELETE /admin/judges/{id}`, `POST /regenerate-key`, `POST /toggle-block` | 64-char CSPRNG key generation, `yaml` + Podman provisioning snippet generator |
| **Cloudflared (Owner)** | `GET/PUT /api/v2/admin/cloudflared`, `POST /restart`, `GET /logs` | Encrypts tokens/credentials at rest, writes `0600` `config.yml`, manages `tyyoj-cloudflared` |
| **Community & Defense** | `/api/v2/blogs*`, `/organizations*`, `/tickets*`, `/comments*`, `POST /api/v2/shorten` | Active `reject_script_injection` (`400 Bad Request`), SSRF validation on URLs |

---

## 3. Problem Difficulty Ratings & User Rating Brackets

Problems use nullable numeric `difficulty_rating` (`INTEGER NULL DEFAULT NULL`, range `1..=4000`, `NULL` = **Unrated / `Chưa xác định`**) defined in `tyyoj-shared/src/difficulty.rs`, replacing legacy `problems.difficulty` (`1..=5` stars):

| Rating Range | Canonical Tier | Color |
|---|---|---|
| `NULL` / `<= 0` | Unrated | Neutral Slate/Zinc |
| `1–1199` | Newbie | Gray |
| `1200–1399` | Pupil | Green |
| `1400–1599` | Specialist | Cyan |
| `1600–1899` | Expert | Blue |
| `1900–2099` | Candidate Master | Violet |
| `2100–2399` | Master | Orange |
| `2400+` | Grandmaster | Red |

- **Filtering & Sorting (`GET /api/v2/problems`)**:
  - `?unrated=true` filters strictly for Unrated (`difficulty_rating IS NULL`) problems.
  - `?min_rating=<int>&max_rating=<int>` filters problems within the numeric rating range.
  - `?progress_status=all|untried|partial|solved` filters problems by the authenticated user's finalized solving state (`untried`, `partial` for attempted & unsolved, or `solved`), while guests only populate `untried` (`0` for `partial`/`solved`).
  - `?sort=rating_asc` / `rating_desc` orders problems by `difficulty_rating` with `NULLS LAST` (keeping Unrated problems neatly at the end); `?sort=progress&order=asc|desc` (or `progress_asc` / `progress_desc`) orders problems deterministically by solved state, completion ratio, best score, attempt flag, and code.
- **Per-User Progress Enrichment (`GET /api/v2/problems` & `GET /api/v2/contest/{key}`)**:
  - Both endpoints return `user_best_score` (`number | null` — `null` for unauthenticated guests, `0.0` when untried by an authenticated caller), `user_is_solved` (`boolean`), `user_has_attempted` (`boolean`), and `user_best_submission_id` (`string | null`, 64-char hex `public_id` of the finalized `full`-phase submission achieving the highest score, tie-breaking `AC` first then newest timestamp).
  - Unauthenticated requests on `/api/v2/problems` read/write isolated Redis directory caches keyed per filter/sort signature (`tyyoj:cache:probs:v1:`), while authenticated requests bypass the shared cache cleanly so per-user progress never leaks across callers.
- **Legacy `1..=5` Conversion**: Legacy `1..=5` star payloads and filter values automatically convert to `800`, `1200`, `1600`, `2000`, and `2400`.
- **Profile Rating Brackets (`GET /api/v2/user/:username`)**: Returns `rating_brackets` across 8 brackets: `<1000`, `1000-1199`, `1200-1399`, `1400-1599`, `1600-1899`, `1900-2099`, `2100-2399`, and `2400+`.

---

## 4. Socket.IO Real-Time Protocol (`/socket.io/`)

`tyyoj-realtime` multiplexes updates over authenticated WebSockets:
- Handshake tokens (`auth.token`, `Authorization: Bearer`, `tyyoj_token`/`tyyoj_session` cookies) are validated at handshake when supplied (invalid tokens fail connection).
- Public feeds are `judge_status_public`, `submissions_feed` and `contests_feed`. Submission and contest subscriptions require backend authorization.
- Privileged rooms (`admin`, `judge_status_admin`, `user:<id>`, `contest_admin:<contest_id>`) enforce strict server-side ACLs without `is_staff` bypasses; `emit_submission_by_id` preserves `public_id`, `short_id`, and `problem_code` in `submission_update` events, suppresses private drafts from public feeds, and masks frozen contest verdicts (`?`); public judge telemetry (`judge_status_update`) strips internal hostnames, `/var/` paths, load averages, and slot diagnostics.
- `contest_admin:<contest_id>` verifies membership via `/api/v2/auth/me` and `GET /api/v2/contest-id/{id}/can-admin` (allowing `owner`/`super_admin`/`is_superuser`, `moss_contest` permission, contest editors/organization admins, or contest role members) and streams live `anticheat_flag`, `anticheat_ban` (also emitted to `user:<user_id>`), and `contest_security_event` events.

---

## 5. TCP Judge Bridge Protocol (`:9999`)

`tyyoj-backend` listens for `tyyoj-judge` workers on TCP port `9999` using big-endian `u32` length-prefixed zlib-compressed JSON (`!I` framing from `tyyoj-shared`). Every judge authenticates via constant-time key verification and receives `judge_connected:<name>` / `judge_disconnected:<name>` lifecycle synchronization.

---

## 6. Blog & Editorial API

| Domain | Endpoints | Notes |
|---|---|---|
| **Blogs** | `GET /api/v2/blog` (`/blogs`) | List with `?page`, `?per_page`, `?tag`, `?org`, `?q`, `?global_only`, `?lang`; Redis single-flight `tyyoj:cache:blog:v1:` cache |
| | `GET /api/v2/blog/meta` | Blog metadata overview |
| | `GET /api/v2/blog/authors-lookup` | Map blog IDs to author user IDs |
| | `GET/POST /api/v2/blog-tags` | Tag registry: list or create tags |
| | `GET/PUT/DELETE /api/v2/blog/:slug` | Retrieve, update, delete blog by slug; SSRF validation on `og_image` (`http(s)://`, `/media/`, `/avatars/`); `ammonia` script-injection rejection |
| | `GET/POST /api/v2/blog/:slug/comments` | Redis rate-limited comments; `DELETE /api/v2/blog/:slug/comments/:id` |
| | `PUT/DELETE /api/v2/blog/:slug/translations/:lang` | Manage `vi`/`en` bilingual translations |
| **Admin Blogs** | `GET/POST /api/v2/admin/blogs` | Admin CRUD for all blogs |
| | `GET/PUT/DELETE /api/v2/admin/blogs/:id` | Admin edit/delete by ID |
| | `GET/POST /api/v2/admin/blog-tags` | Admin tag registry |
| | `DELETE /api/v2/admin/blog-tags/:id` | Admin delete tag; cascade reassignment |

---

## 7. Admin Account, Organization & Full-Site RBAC Model

Every mutating or restricted endpoint enforces `401 Unauthorized` for guests and `403 Forbidden` when explicit ownership, organization admin status (`organization_admins` / `organization_members.is_admin`), contest role, or RBAC permissions (`view_user`, `add_user`, `change_user`, `delete_user`, `change_profile`, `view_group`, `add_group`, `change_group`, `delete_group`, etc.) are absent — generic `is_staff` or `curator` flags never bypass permission checks:

| Scope | Endpoints | Security & Behavior |
|---|---|---|
| **Users Directory** | `GET/POST /api/v2/admin/users` | Paginated search/filter (`?q=&status=&tier=&page=&per_page=`), Argon2id creation, password strength/HIBP validation, script-injection & IP CIDR allowlist validation; tier/group/permission assignment requires `owner`/`super_admin`/`is_superuser` |
| **User Studio** | `GET/PUT/DELETE /api/v2/admin/users/:id` | Full account, group RBAC (`user_groups`), direct `user_permissions`, extended profile (`first_name`, `last_name`, `display_name_override`, `badges`, `display_badge`, `comment_mute`, `is_unlisted`, `ban_reason`, `internal_notes`, `ip_allowlist`, `current_contest_id`); deactivating/banning revokes all active tokens across `user_tokens` & Redis; `change_profile` alone no longer grants `change_user` |
| **Organizations** | `GET /api/v2/organization/:slug`, `PUT /settings`, `POST/DELETE /admins*`, `GET /billing` | Server computes explicit `can_*` & `is_*` capability flags (all `false` for guests); cross-org problem/contest/blog IDOR rejected (`403`); sole-admin leave/demotion lock (`400`) & capacity lock |
| **Credentials & Avatar** | `POST /api/v2/admin/users/:id/password`, `/reset-2fa`, `DELETE /webauthn/:cred_id`, `DELETE /avatar` | Admin password reset validates password strength and immediately revokes active user sessions; strict `owner` `403 Forbidden` isolation prevents non-owners from viewing/editing/deleting any `owner` account or assigning `admin_tier = 'owner'` |
| **RBAC Groups** | `GET/POST /api/v2/admin/groups` | List `auth_groups` + `group_permissions` and picker catalogs; create reusable RBAC permission groups |

---

## 8. Contest Anti-Cheat, Watermarking & Security Telemetry

### 8.1 Organizer & Moderator Anti-Cheat APIs

Contest settings on `contests` expose `anticheat_enabled` (default `true`), `anticheat_auto_ban` (`false`), `anticheat_similarity_threshold` (`0.85`, clamped `0.1..=1.0`), `anticheat_flag_threshold` (`3`, clamped `1..=100`), and `anticheat_ban_duration_minutes` (`60`, clamped `1..=43200`).

| Endpoint | Authorization | Behavior |
|---|---|---|
| `GET /api/v2/contest-id/{id}/can-admin` | Authenticated contest admin/staff | Returns `{ allowed: true }` (`403` otherwise) for `tyyoj-realtime` `contest_admin:<contest_id>` ACL validation |
| `GET /api/v2/contest/{key}/anticheat` | Contest organizer / staff / `moss_contest` | Returns `config`, up to `200` `flags` (with matched submission source snippets), and `200` `bans` |
| `POST /api/v2/contest/{key}/anticheat/flags/{flag_id}/dismiss` | Contest organizer / staff / `moss_contest` | Marks a similarity flag `status = 'dismissed'` with `reviewed_at` and `reviewed_by` |
| `POST /api/v2/contest/{key}/anticheat/bans/{user_id}/ban` | Contest organizer / staff / `moss_contest` | Issues a manual temporary submission ban (`reason` XSS-checked, `duration_minutes` clamped `1..=43200`) and emits `anticheat_ban` |
| `POST /api/v2/contest/{key}/anticheat/bans/{user_id}/unban` (`DELETE .../bans/{user_id}`) | Contest organizer / staff / `moss_contest` | Deactivates active temporary anti-cheat bans (`is_active = FALSE`, sets `unbanned_at` and `unbanned_by`) |

### 8.2 Contest Problem Gating, Pretests & Full System Testing

- **`GET /api/v2/contest/{key}/problem/{code}`** (and `GET /api/v2/problem/{code}?contest={key}`):
  - Rejects unauthenticated guests (`401`) and non-privileged callers without contest visibility, active non-disqualified registration (`contest_registrations`), or `NOW() >= start_time` (respecting personal/virtual start times; `403`).
  - Attaches per-user `contest_banned_until` status without adding client screenshot-blocking overlays or watermarks.
- **`POST /api/v2/contest/{key}/problem/{code}/submit`**: Rejects active anti-cheat (`contest_anticheat_bans`) or permanent (`contest_banned_users`) contest bans with `403 Forbidden` (including `banned_until` for temporary bans), and runs the tokenized Winnowing similarity scan for non-staff submissions when `anticheat_enabled` is true.
- **`GET /api/v2/contest/{key}/export-statements`** (alias `GET /api/v2/contests/{key}/export-statements`; supports `?lang=vi|en`):
  - Enforces strict contest RBAC (`403` for guests/regular users when a contest is private, access-code locked without unlocked registration, or before `start_time`; contest organizers, global admins, and designated contest testers/problem-editors may export ahead of `start_time`).
  - Returns ordered contest metadata (`key`, `name`, `duration_minutes`, `format_name`, `organization_name`, `site_name`, `rules_markdown`) and problems (`label`, `order_index`, `code`, `name`, `points`, `time_limit`, `memory_limit`, `input_file`, `output_file`, raw `statement`/`description`, `samples`, `pdf_url`) while strictly omitting `editorial`.
- **Contest Pretests & System Testing Controls** (`contests` / `submissions` / `submission_testcases`):
  - Contests support `enable_pretests`, `auto_system_test`, `system_test_pretest_passed_only`, and `count_pretest_points`, plus live progress fields (`system_test_status`, `system_test_started_at`, `system_test_finished_at`, `system_test_total`, `system_test_completed`).
  - Submission payloads include `grading_phase` (`"pretest"` | `"full"`), `pretest_passed`, `include_pretest_points`, and `is_virtual`; per-testcase items expose `is_pretest`.
  - **`POST /api/v2/contest/{key}/system-test`** (RBAC: `rejudge_submission`, site admin, or contest organizer; supports `{ "pretest_passed_only": bool }`): Atomically transitions `system_test_status` (`<> 'running' -> 'running'`, returning `409 Conflict` if already active), skips virtual submissions (`is_virtual = true`), optionally finalizes failed pretests without re-queueing, re-queues eligible official submissions in `"full"` mode onto priority tier `p3`, and emits `system_test_update` telemetry to `contest:<key>`.
  - **`GET /api/v2/contest/{key}/system-test/status`**: Returns live `{ system_test_status, total, completed, progress_percent, started_at, finished_at }` for status banners and UI polling.
  - Background post-contest scheduler polls ready `enable_pretests = TRUE AND auto_system_test = TRUE AND end_time <= NOW()` contests every `3s`, claiming them atomically with `FOR UPDATE SKIP LOCKED` and logging any unexpected dispatch failure into `system_error_logs` (`subsystem = 'contest'`).

---

## 9. Live IDE Cloud Code Storage & Problem Test Runner

- **Unified Multi-Testcase Runner (`POST /api/v2/ide/run`)**: Both `/liveide` and `/problem/{code}` share the multi-testcase Expected/Diff/Stderr runner (`Output`, line-by-line `Diff` highlighting trailing whitespace, and clickable compiler line diagnostics).
- **Cloud Code Storage Endpoints (`/api/v2/ide/cloud`)**:
  - `GET /api/v2/ide/cloud`: Lists the caller's files sorted by `is_pinned DESC, updated_at DESC` (supports `?q=`, `?folder=`, `?language=`), plus distinct `folders` and `quota`.
  - `GET /api/v2/ide/cloud/{id}`: Retrieves `{ id, folder, filename, language, source_code, testcases, is_pinned, size_bytes, created_at, updated_at }` owned by `auth_user.id`.
  - `POST /api/v2/ide/cloud`: Creates a new cloud file (`201 Created`) preserving raw programming syntax (`<iostream>`, `<`, `>`) verbatim while sanitizing `filename`/`folder` metadata (`400 Bad Request` on traversal or script tags).
  - `PUT /api/v2/ide/cloud/{id}`: Updates file metadata, code, testcases, or pin status, recomputing `size_bytes` and `updated_at`.
  - `DELETE /api/v2/ide/cloud/{id}`: Permanently deletes a cloud file (`{ deleted: true }`).
- **Ownership & Quotas**: Guests receive `401 Unauthorized`; cross-user access returns `404 Not Found`. Regular accounts are limited to `100` files, `256 KB` per file, and `5 MB` total (`413 Payload Too Large`), while `owner` accounts have unlimited storage.

---

## 10. System Error Logging, Secret Redaction & Role-Aware Diagnostics

All `/api/*` error responses (`4xx`/`5xx`) and unhandled panics are captured centrally by `error_logger_middleware` into the PostgreSQL `system_error_logs` table (`010_system_error_logs.sql`) with a correlation code **`ERR-YYYYMMDD-XXXXXX`** (`error_id`) and automatic secret redaction (`[REDACTED]`):

- **Strict DB-Verified Response Shaping**:
  - **Guests, standard users, `content_admin`, `curator`**: Receive strictly generic safe error fields `{ "error": "...", "error_id": "ERR-..." }`, even if client requests inject spoofed headers or `?debug=1` query parameters.
  - **Global Admins (`owner`, `super_admin`, `is_superuser`)**: Additionally receive `{ "subsystem", "detail", "diagnostics": { "step", "exit_code", "stderr", "stdout", "hint" } }` directly in error responses and inside `/admin?tab=logs`.

| Endpoint | Authorization | Purpose |
|---|---|---|
| `POST /api/v2/client-errors` | Authenticated user (`20 / 60s` rate limit) | Write-only UI/API failure reporter returning `201 Created` `{ status: "recorded", error_id }` |
| `GET /api/v2/admin/logs` | `RequireGlobalAdmin` (`owner` / `super_admin` / `is_superuser`) | Paginated search (`?q=&subsystem=&severity=&resolved=&page=&per_page=`) + 24h & open summary counters |
| `GET /api/v2/admin/logs/{id}` | `RequireGlobalAdmin` | Inspect single entry with full scrubbed `admin_detail` and `diagnostics_json` |
| `POST /api/v2/admin/logs/{id}/resolve` | `RequireGlobalAdmin` | Mark error log resolved/reopened (`is_resolved`, `resolved_at`, `resolved_by`) |
| `DELETE /api/v2/admin/logs/prune` | `RequireGlobalAdmin` | Prune aged logs (`?older_than_days=<n>`, returns `{ deleted_count }`) |
| `GET /api/v2/admin/judges` | `owner` / `super_admin` / `is_superuser` | Full judge inventory with `auto_start`, `container_name`, `last_crash_*`, and live Podman runtime status |
| `PUT /api/v2/admin/judges/{id}/auto-start` | `owner` / `super_admin` / `is_superuser` | Enable/disable watchdog `auto_start` and update validated `container_name` (re-enabling clears `auto_start_disabled_by_crash`) |
| `POST /api/v2/admin/judges/{id}/start` | `owner` / `super_admin` / `is_superuser` | Trigger manual start through the shared verification & crash circuit-breaker pipeline (`error_id` + diagnostics on crash) |
| `DELETE /api/v2/admin/judges/{id}` | `owner` / `super_admin` / `is_superuser` | Remove stale offline judge rows (returns `409 Conflict` while live/online) |

Public `/api/v2/status` and `/api/v2/judges` strictly strip internal `container_name`, `auto_start`, `last_crash_reason`, `last_crash_error_id`, and host telemetry from non-admin callers.

---

## 11. Problem Edit Permissions & Owner-Only Admin Audit Log with Safe Revert

### 11.1 Problem `can_edit` & Edit API Authorization

- **`GET /api/v2/problem/{code}`** and **`GET /api/v2/contest/{key}/problem/{code}`**: Include server-computed boolean `can_edit` evaluated against `can_user_edit_problem` (`owner`, `super_admin`, `edit_all_problem`, problem primary author, co-authors in `problem_authors`, designated curators in `problem_curators`, and owning organization admins when permitted; always `false` for unauthenticated guests and standard users).
- **`ProblemDetailView`**: Renders the **Edit** shortcut button (`data-testid="problem-edit-btn"`) beside **Testcases / Data**, navigating to `/admin/problems/{code}`, strictly when `can_edit === true`.
- **`GET/PUT /api/v2/admin/problems/{code}`**: Enforces `can_user_edit_problem` on both metadata reads and saves, rejecting unauthorized staff tiers (including unprivileged `curator` accounts) and regular users with `403 Forbidden`.

### 11.2 Immutable Admin Audit Log, Diff Preview & Transactional Revert

Every administrative and privileged mutation (problems, translations, checkers/settings, problem testdata metadata, contests, user tiers/permissions/bans, judges, site config/settings, Cloudflared config, blogs, organizations, media) is recorded append-only into `admin_audit_logs` (`016_admin_audit_logs.sql`, consolidated into `001_initial_schema.sql`) with reference code **`AUD-YYYYMMDD-XXXXXX`**, `actor_user_id`, `actor_username`, `actor_role`, `client_ip`, `action` (`'create' | 'update' | 'delete' | 'revert'`), `before_snapshot`, `after_snapshot`, `changed_fields`, `revertible`, and `reverted_from_audit_id`.

- **Automatic Secret Scrubbing**: Passwords, `password_hash`, `totp_secret`, `tunnel_token`, `credentials_json`, judge `auth_key`, and internal tokens are automatically stripped or masked (`[REDACTED]`) before storage. Binary problem ZIP uploads, Cloudflared token updates, judge key rotations, and media binary actions are recorded with `revertible = false`.
- **Append-Only Guarantee**: No `DELETE` or purge endpoint exists for `admin_audit_logs`. Executing a revert appends a new `action = 'revert'` entry linked via `reverted_from_audit_id`.
- **Safety Guards on Revert**:
  - Reverting `problem_checker` restores `checker`, `checker_args`, `custom_checker_file`, writes `checker_source` back to disk, re-synthesizes `init.yml`, and automatically compiles against `testlib.h` via `compile_and_store_problem_checker`.
  - Reverting `user` records atomically enforces `FOR UPDATE` row locks rejecting **self-lockout/self-demotion** and preventing demoting/deactivating/banning the **last active owner** (`409 Conflict`).
  - Reverting `site_settings` updates PostgreSQL `misc_config` (`base_url`, `media_base_url`, `allow_registration`) and synchronizes in-memory `SITE_CONFIG` atomically.

| Endpoint | Authorization | Purpose |
|---|---|---|
| `GET /api/v2/admin/audit-logs` | `RequireGlobalAdmin` (`owner` / `super_admin` / `is_superuser`) | Paginated audit search & filter (`?q=&actor=&entity_type=&action=&revertible=&from=&to=&page=&per_page=`) with 24h & revert KPIs |
| `GET /api/v2/admin/audit-logs/{id}` | `RequireGlobalAdmin` | Fetch single entry (numeric `id` or `AUD-...`) with full redacted snapshots, field `diffs`, and `child_reverts` |
| `GET /api/v2/admin/audit-logs/{id}/revert-preview` | `RequireGlobalAdmin` | Compare live state (`current_snapshot`) vs `target_snapshot`, returning `diffs`, `warnings`, `can_revert`, and `blocked_reason` |
| `POST /api/v2/admin/audit-logs/{id}/revert` | `RequireGlobalAdmin` | Execute transactional restore of `before_snapshot` (optional `{ "note" }`), recompile custom checker if needed, and log a new `action = 'revert'` row |

---

## 12. PvP Arena (1v1 Mode) & Daily Check-In Streak (UTC+7)

TYYOJ provides a real-time **1v1 Ranked PvP Arena** backed by a dedicated `pvp_points` economy earned through matches and UTC+7 (`Asia/Ho_Chi_Minh`) **Daily Check-In Streaks**.

### 12.1 Daily Check-In Rules (`Asia/Ho_Chi_Minh`)

- Each calendar day in `UTC+7` (`00:00`–`23:59 +07:00`), authenticated accounts can claim one daily reward along a repeating **7-day consecutive cycle** (default `[10, 15, 20, 25, 30, 40, 60]`).
- Missing a calendar day resets `checkin_streak` back to `1` on the next claim while preserving `checkin_best_streak`. Every reward and match settlement is recorded immutably in `pvp_point_ledger`.
- **Endpoints**:
  - `GET /api/v2/checkin/status`: Returns `{ checked_in_today, current_streak, best_streak, effective_display_streak, next_cycle_day, today_reward, rewards_7d, pvp_points, next_reset_at_utc }`.
  - `POST /api/v2/checkin/claim`: Transactionally awards today's points (`200 OK`) or returns `409 Conflict` if already claimed today.

### 12.2 1v1 Matchmaking, Problem Selection & Live Presence

- **Balance & Dodge Penalty Guard**: Entering the queue (`POST /api/v2/pvp/queue/join`) requires `pvp_points >= stake_points` (default `20`), rejects users with an active `pvp_queue_ban_until` (`429 PVP_QUEUE_BANNED`), and returns `state: "queued" | "ready_check" | "matched"`.
- **15-Second Ready-Check & Priority Requeue**: Matchmaking pairs closest ratings (`ORDER BY priority_boost DESC, queued_at ASC`) into a `'pending'` `pvp_ready_checks` prompt (`pvp_ready_check_created` / `pvp_ready_check_update`). Both players accept via `POST /api/v2/pvp/ready-check/{id}/respond` (`accept`) to start the duel. Declining or timing out cancels the prompt (`pvp_ready_check_cancelled`), applies a linear daily queue cooldown `min(pvp_ready_penalty_max_secs, pvp_ready_penalty_base_secs * daily_miss_count)` (default `15s * N`, max `86400s`, resetting at UTC+7 midnight), and priority-requeues the ready/non-declining opponent with `priority_boost = 1`.
- **Unified Global Leaderboards & Profile Stats**: `/api/v2/rankings` (aliases `/api/v2/users`) supports `tab=overall|pvp|streak` (`win_rate` included for PvP; live UTC+7 streak decay computed for Streak), alongside `GET /api/v2/leaderboard/streaks`. `GET /api/v2/user/{username}` returns both `pvp_stats` (with up to 5 recent matches) and `checkin_stats`, while `GET /api/v2/auth/me` exposes `checked_in_today`, `checkin_enabled`, and `pvp_queue_ban_until`.
- **Expanding Matchmaking Windows**: Matchmaking pairs closest ratings within widening time windows (`±200` for `<15s`, `±400` for `<30s`, `±800` for `<45s`, any rating after `45s`) using row-level `FOR UPDATE SKIP LOCKED`.
- **Fresh Problem Selection**: Computes average rating `(r1 + r2) / 2` from `profiles.rating` (falling back to solved rated problems' average, or pure random selection when unrated with zero solves), expands rating bands `[±200, ±400, ±800, any]`, and excludes any problem previously `AC`'d by either player.
- **Submission Privacy & First-AC Instant Win**: Submissions inside an active PvP match (`POST /api/v2/pvp/match/{id}/submit`) remain hidden from opponents and public lists while active. The first `AC` (`grading_phase = 'full'`) ends the match immediately (`+stake_points` winner / `-stake_points` loser clamped at `0`).
- **5-Minute Disconnect Grace & Global Floating Rejoin**: Leaving `/pvp/match/{id}` or losing socket presence sends `POST /api/v2/pvp/match/{id}/presence` (`{ "state": "left" }`, starting a `300s` `forfeit_deadline`). Returning sends `{ "state": "connected" }`, clearing the timer. If a player stays offline past `forfeit_deadline`, the watchdog settles `forfeit_disconnect`; if both expire simultaneously, `draw_both_disconnect` deducts `draw_penalty_points` from both.
- **1-Hour Timeout Tiebreaker Cascade**: Matches expiring at `duration_secs` (default `3600s`) resolve by: (1) highest `best_score`, (2) lowest `(best_score_at - started_at) + wrong_subs_before_best * wrong_sub_penalty_secs` (`300s` per wrong submission before achieving `best_score`), (3) fewest `submission_count`. Equal totals settle as `draw_timeout` (`-draw_penalty_points` each, validated strictly `0 <= draw_penalty_points < stake_points`).

| Endpoint | Authorization | Purpose |
|---|---|---|
| `GET /api/v2/pvp/overview` | `AuthUser` | Returns user PvP stats, active queue entry, `pending_ready_check`, queue cooldown info, `queue_size`, `active_match`, and platform settings |
| `POST /api/v2/pvp/queue/join` | `AuthUser` | Joins `1v1` queue (`400` if disabled or `< stake_points`, `429 PVP_QUEUE_BANNED` on ready-check cooldown, `409` if already matched/pending) |
| `POST /api/v2/pvp/queue/leave` | `AuthUser` | Removes caller from matchmaking queue |
| `POST /api/v2/pvp/ready-check/{id}/respond` | Pending participant | Accepts (`accept`) or declines (`decline`) a pending 15s match ready-check prompt |
| `GET /api/v2/pvp/active` | `AuthUser` | Lightweight active-match, pending ready-check, and queue ban summary for global modals/floating Rejoin card |
| `GET /api/v2/pvp/match/{id}` | Match participant | Isolated problem statement, participant metrics (no opponent code), and caller's own submissions (`403` otherwise) |
| `POST /api/v2/pvp/match/{id}/presence` | Match participant | Updates `connected` or `left` presence (`application/json` & `text/plain` compatible) |
| `POST /api/v2/pvp/match/{id}/submit` | Match participant | Submits solution exclusively to active PvP match |
| `POST /api/v2/pvp/match/{id}/surrender` | Match participant | Forfeits active match immediately (`finish_reason = 'surrender'`) |
| `GET /api/v2/pvp/history` | `AuthUser` | Paginated personal PvP match history (`outcome`, scores, finish reason, `points_delta`) |
| `GET /api/v2/pvp/leaderboard` / `GET /api/v2/rankings?tab=pvp` | Public | Ranked PvP leaderboard with `win_rate`, sorted by `pvp_points DESC, pvp_wins DESC, id ASC` |
| `GET /api/v2/leaderboard/streaks` / `GET /api/v2/rankings?tab=streak` | Public | Ranked Daily Check-In streak leaderboard computed with live UTC+7 decay |
| `GET /api/v2/admin/checkin/overview` | `RequireGlobalAdmin` | Daily Check-In KPI summary, recent claims, and top streak holders |
| `PUT /api/v2/admin/checkin/settings` | `RequireGlobalAdmin` | Toggles `checkin_enabled` and edits 7-day check-in rewards (audited in `admin_audit_logs`) |
| `POST /api/v2/admin/checkin/users/{user_id}/adjust` | `RequireGlobalAdmin` | Adjusts a user's current/best streak or resets today's UTC+7 claim (audited) |
| `GET /api/v2/admin/pvp/overview` | `RequireGlobalAdmin` | Live queue, pending ready-checks, active/recent matches, and active dodge cooldowns |
| `GET/PUT /api/v2/admin/pvp/settings` | `RequireGlobalAdmin` | Inspect or update PvP, ready-check cooldowns & check-in config (`draw_penalty_points < stake_points`), audited under `site_settings` |
| `POST /api/v2/admin/pvp/matches/{match_id}/cancel` | `RequireGlobalAdmin` | Safely cancels an active PvP match with `admin_cancelled` and zero point transfer (audited) |
| `POST /api/v2/admin/pvp/users/{user_id}/adjust` | `RequireGlobalAdmin` | Adjusts `pvp_points` (recording `pvp_point_ledger`) and/or clears dodge cooldowns (audited) |

---

## 13. Verified User Role (50 MiB), Lossless WebP Media Vault, SMTP Placeholder & 5-Channel Realtime Chat

### 13.1 Verified Role, SMTP Verification Placeholder & Quota Economics

- **Storage Quotas (`users.is_verified` & `users.storage_quota_bytes`)**:
  - Unverified standard accounts (`is_verified = false`, `admin_tier = 'none'`): `0 bytes` upload quota (`403 VERIFIED_ROLE_REQUIRED`).
  - **Verified User** (`is_verified = true`, granted manually via `PUT /api/v2/admin/users/{id}/verified`): unlocks **`52,428,800` bytes (`50 MiB`)** personal storage pool shared across `/media` (Personal Media Vault) and Chat WebP image attachments (`POST /api/v2/media/me/upload`, audited in `admin_audit_logs`).
  - Staff / Admin / Owner (`is_staff = true`, `is_superuser = true`, or `admin_tier != 'none'`): unlimited storage pool unless an explicit override is configured.
- **Email Verification Placeholder (`"in_development"`)**:
  - `GET /api/v2/auth/verification-status`: returns `{ is_verified, verified_at, verified_method, smtp_status: "in_development", used_bytes, quota_bytes, remaining_bytes }`.
  - `POST /api/v2/auth/verification/smtp/request`: returns `501 Not Implemented` with `{ status: "in_development" }` while automated SMTP links remain under development.

### 13.2 Max-Effort Lossless WebP Optimization (`tyyoj-media`)

- `POST /internal/compress-webp` inside `tyyoj-media` (authenticated strictly via `x-tyyoj-internal-key`, never exposed publicly via Nginx) filters input by magic bytes (`PNG`, `JPEG`, `WebP`, `GIF`, `BMP <= 20 MiB`), converts still images to pure **lossless `VP8L` WebP** (`cwebp -lossless -z 9 -m 6 -mt -metadata none`), converts multi-frame GIF animations to **lossless animated WebP** (`gif2webp -m 6 -min_size -mt -metadata none`), and strips all EXIF/ICC metadata cleanly.
- PostgreSQL `FOR UPDATE` quota locking commits only compressed final `size_bytes`, cleaning up partial files atomically on any failure or `413 STORAGE_QUOTA_EXCEEDED`.
- `/api/v2/admin/media/upload` preserves exact raw bytes by default for arbitrary asset types and activates lossless WebP optimization when opt-in header `x-tyyoj-compress-webp: true` is present.

### 13.3 5-Channel Realtime Chat, Anti-Cheat Locks & Moderation

| Channel Scope | Deterministic Key | Access & Privacy Policy |
|---|---|---|
| Global Lobby | `global:lobby` | Available to all authenticated users unless locked by active PvP/Contest or muted |
| Direct Message | `dm:<min_uid>:<max_uid>` | Enforces `users.chat_allow_dm` (`everyone | org_only | none`), `chat_user_blocks`, and DM `"Seen"` cursor tracking |
| Organization | `org:<organization_id>` | Scoped strictly to organization members & admins (`is_org_member_user` / `is_org_admin_user`) |
| PvP Match Chat | `pvp:<match_id>` | Participants & global admins only; active while external channels are locked |
| Contest Chat & Q&A | `contest:<contest_id>` | Contest-scoped announcements + private contestant-to-organizer clarifications (`clarification_only` before `end_time`, automatically opening to `'open'` discussion after `end_time`) |

- **Authoritative Anti-Cheat External Chat Locks (`check_user_chat_lock`)**:
  - While participating in an active 1v1 PvP match (`pvp_matches.status = 'active'`), `global`, `dm`, and `org` endpoints + `chat:channel:*` Socket.IO room subscriptions return **`403 CHAT_LOCKED_IN_PVP`** (allowing only that match's `pvp:<match_id>` channel).
  - While registered/participating in a running contest with `contests.lock_external_chat = true`, external channels return **`403 CHAT_LOCKED_IN_CONTEST`** (allowing only that contest's `contest:<contest_id>` channel).
- **Endpoints**:
  - `GET /api/v2/chat/bootstrap`, `POST /api/v2/chat/dm`, `GET /api/v2/chat/contest/{key}/channel`, `GET /api/v2/chat/pvp/{match_id}/channel`
  - `GET/POST /api/v2/chat/channels/{id}/messages` (JSON + multipart lossless WebP upload), `POST .../read`, `POST .../typing`, `GET /api/v2/chat/channels/access`
  - `PUT/DELETE /api/v2/chat/messages/{id}`, `POST /api/v2/chat/messages/{id}/reactions`, `POST /api/v2/chat/messages/{id}/pin`
  - `GET/PUT /api/v2/chat/privacy`, `GET/POST /api/v2/chat/blocks`, `DELETE /api/v2/chat/blocks/{user_id}`, `GET /api/v2/chat/presence`, `GET /api/v2/chat/users/search`
  - `GET /api/v2/admin/chat/overview`, `PUT /api/v2/admin/chat/settings`, `GET /api/v2/admin/chat/messages`, `GET/POST /api/v2/admin/chat/mutes`, `POST /api/v2/admin/chat/mutes/{id}/lift` (all audited in `admin_audit_logs`).

---

## 14. Official Contest Lock, Priority Contest Tracker, Bidirectional Compression & Parallel `pwrite` Uploads

### 14.1 Official Contest Live Lock & Floating Contest Tracker

- **Server-Side Official Lock (`contests.is_official = TRUE`)**:
  - When a non-staff participant is inside an active **live** official contest window (`is_virtual = FALSE`, `left_at IS NULL`, `NOW() < ends_at`), requests targeting any other contest (`GET /api/v2/contest/{key}`, `POST .../register`, contest-scoped problem/submit routes) return `403 Forbidden` with `{ "error": "OFFICIAL_CONTEST_LOCK_ACTIVE", "official_contest": { id, key, name, ends_at } }`.
  - Site staff (`owner`, `super_admin`, `admin`, `moderator`, `is_staff`, `is_superuser`), contest organizers/testers/curators, virtual participants, and standalone problem practice remain exempt.
- **Single Priority Contest & Tracker API**:
  - `PUT /api/v2/user/priority-contest` (`{ "contest_id": number | null }`): Pins at most 1 non-ended contest to `profiles.priority_contest_id`.
  - `GET /api/v2/user/active-contests-tracker`: Returns tracked live/pinned contests sorted strictly as **Official Live > Priority > Soonest Ending** for the bottom-left collapsible `FloatingContestTracker`.

### 14.2 HTTP Gzip Decompression, `ETag` `304 Not Modified` & Parallel `pwrite` Uploads

- **Compression & Validation:** Axum mounts `RequestDecompressionLayer` alongside `CompressionLayer` (bounded by route `DefaultBodyLimit`) so large JSON submits decompress transparently while public catalogs (`/api/v2/problems`, `/api/v2/contests`, `/api/v2/blog`, `/api/v2/rankings`, `/api/v2/languages`) emit deterministic SHA-256 `ETag` headers and return `304 Not Modified` on `If-None-Match`.
- **Parallel Resumable Chunked Upload (`upload_sessions`):**
  - `POST /api/v2/uploads/sessions` (alias `/api/v2/uploads/init`) pre-allocates a `0600` `staged.bin` file and returns `max_concurrency` (`TYYOJ_UPLOAD_MAX_CONCURRENCY`, default `6`).
  - `PUT /api/v2/uploads/sessions/{id}/chunks/{index}` accepts out-of-order parallel chunks with optional `X-Chunk-SHA256` (`422 CHUNK_CHECKSUM_MISMATCH` on mismatch), writes at exact offset `index * chunk_size` via `pwrite(2)` (`FileExt::write_all_at`), and updates `received_chunk_meta` atomically via PostgreSQL `jsonb ||`.
  - `GET /api/v2/uploads/sessions/{id}` reports received chunks for resume; `POST .../finalize` verifies full-file SHA-256 via 1 MiB streaming (`422 FILE_CHECKSUM_MISMATCH` on mismatch); `DELETE /api/v2/uploads/sessions/{id}` cancels and removes staging artifacts.


