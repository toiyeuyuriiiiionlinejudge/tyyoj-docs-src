# System Architecture & Multi-Repository Overview

> For a 019 upgrade, first follow [Problem identity, URLs and contest access](/site/problem-identity.md).

**Toi Yêu Yuri Online Judge (`TYYOJ`)** is architected as a decoupled, high-concurrency platform partitioned across **9 independent Git repositories** under `toiyeuyuriiiiionlinejudge`.

---

## 1. Multi-Repository Ecosystem

| Repository | Stack | Responsibilities |
|---|---|---|
| `tyyoj-src` | Markdown, GitHub Actions, Packaging | Source-build umbrella overview & Rust-only GHCR CI/CD release pipeline |
| `tyyoj` | Podman Compose, Bash Scripts | Lightweight Prebuilt Product distribution repo (`deploy_prebuilt.sh`) |
| `tyyoj-docs-src` | Offline Docsify | Bilingual build-from-source documentation portal (`tyyoj-src`) |
| `tyyoj-docs` | Offline Docsify | Default bilingual Prebuilt Product documentation served at `/docs/` |
| `tyyoj-shared` | Rust | Domain models, numeric difficulty tiers (`src/difficulty.rs`), 14 verdicts, 6 contest scoring formats, Elo math, URL SSRF guards, natural sort, `!I` + zlib TCP wire codec |
| `tyyoj-backend` | Rust (Axum, SQLx, Redis) | REST API v2 (`:8000`), consolidated SQLx PostgreSQL schema (`001_initial_schema.sql`), 33-permission RBAC + 4 admin tiers, TCP Bridge (`:9999`), 1:1 WebP avatars, active script-injection blocking, single-flight Redis caching, Cloudflared provisioning |
| `tyyoj-judge` | Rust (Tokio, `ptrace`, `wait4`) | Sandboxed code execution worker connecting via `:9999`, instant MLE (`SIGKILL`), custom checkers (`testlib.h`) |
| `tyyoj-realtime` | Node.js, Socket.IO | Authenticated WebSocket broadcast gateway (`:3000`) with per-IP throttling & telemetry redaction |
| `tyyoj-frontend` | React 19, TypeScript, Vite, Tailwind | Offline-bundled SPA (CodeMirror 6, KaTeX, Command Palette `Ctrl+K`, WebP assets, full `vi`/`en` parity, Light/Dark themes) |
| `tyyoj-media` | Node.js, KaTeX | Offline KaTeX SVG renderer with memory LRU + Redis cache and SSRF-hardened HMAC `/camo/` proxy (`:8081`) |
| `tyyoj-infra` | Podman, Nginx, Python, Bash | Unified Port `7729` Nginx reverse proxy, Podman Compose & Quadlet units, DB rebaseline automation, production-isolated test harness (`:7729`) |

---

## 2. Request Flow & Redis-First Topology

```text
[Client / Browser / Contestant]
         │  HTTP/HTTPS (Edge or Cloudflare Tunnel -> http://tyyoj-nginx:7729)
         ▼
  [Nginx Ingress :7729]  (CSP, rate limit, gzip, proxy_cache, WebSocket upgrade)
   ├── / ──────────────────────────────► [tyyoj-frontend dist/] (React SPA + /logo.webp)
   ├── /docs/ ─────────────────────────► [tyyoj-docs docs/] (Offline Docsify Portal)
   ├── /socket.io/ ────────────────────► [tyyoj-realtime :3000]
   ├── /api/media/ & /camo/ ───────────► [tyyoj-media :8081] ──► [Redis :6379]
   └── /api/, /media/, /avatars/ ──────► [tyyoj-backend :8000]
                                           ├── PostgreSQL 17 (:5432, pool=50, 001_initial_schema.sql)
                                           ├── Redis 7.4 (:6379, rate limit + single-flight cache + locks)
                                           ├── Podman (`tyyoj-cloudflared` + rootless `podman.socket`)
                                           ├── HTTP Proxy (`tyyoj-ide-net`, internal) ──► [tyyoj-ide-runner :8090]
                                           └── TCP Bridge (:9999, !I + zlib JSON) ◄──► [tyyoj-judge]
```

> **Note on RabbitMQ Removal:** TYYOJ uses **Redis-First** architecture for sliding-window rate limiting, single-flight cache coalescing, distributed locks, math SVG caching, and low-latency state coordination without operating a separate RabbitMQ broker.

---

## 3. PostgreSQL Schema (`001_initial_schema.sql`)

The complete PostgreSQL 17 schema (including immutable 64-character hex identifiers `problems.uid`, `users.userid`, `contests.contestid`, `organizations.orgid`, and `problem_groups.groupid`) is defined in `tyyoj-backend/migrations/001_initial_schema.sql` and embedded at compile time via `sqlx::migrate!("./migrations")`.

| Domain | Key Tables & Capabilities |
|---|---|
| **Identity, Auth & RBAC** | `users` (4-tier `admin_tier`, ban/mute flags), `profiles` (`site_theme`, `language`, `performance_points`, editor/math/timezone preferences, sandboxed `custom_script`, `avatar_id`/`avatar_url`), `user_tokens`, `user_2fa` (TOTP `last_totp_step`), WebAuthn credentials (`sign_count`), `user_avatars`, `permissions` / `user_permissions`, `navbar`, `misc_config` |
| **Problems & Testdata** | `problems` (`difficulty_rating INTEGER` `1..=4000` default `NULL`, visibility policies, license/source/tags/types, language allowlist), bilingual translations, `testcases`, `problem_data` archives/YAML/checkers, `problem_testcases`, `problem_groups`, `problem_authors`, `problem_curators`, `problem_testers`, `problem_banned_users` |
| **Judging & Submissions** | `judge_judge` (hashed `auth_key_hash` + `auth_key_prefix`, load, ping, slots, languages), `languages`, `submissions`, `submission_testcases` |
| **Contests** | `contests` (partial active-key unique index, freeze, 6 scoring formats, rating, visibility), bilingual translations, `contest_problems`, `contest_registrations`, staff roles, private users, scoreboard viewers, rating exclusions, bans, announcements, clarifications |
| **Organizations** | `organizations`, bilingual translations, `organization_members`, `organization_admins`, `organization_join_requests`, `organization_quota_grants`, `organization_problem_tags` |
| **Editorial, Media & Ops** | `blogs`, bilingual translations, `blog_post_authors`, `blog_tags`, `blog_post_tags`, polymorphic `comments` (`target_type`/`target_id`), `tickets`/`ticket_messages`, `short_urls`, `audit_logs`, `admin_audit_logs` (`AUD-*` snapshots, diffs & reverts), `system_error_logs`, `media_files` (SHA-256), `upload_sessions`, singleton `cloudflared_config` (`id = 1`), composite scale indexes |

### 3.1 Schema Cleanup & Removed Legacy Artifacts

Consolidation removed unused tables, columns, views, and redundant indexes/constraints:
- `profiles.language_id` (removed unused column)
- `comments.contest_id` (replaced by normalized `target_type` / `target_id`)
- `contest_participations` view (removed unused view)
- Redundant indexes `idx_organization_members_org_user` and `idx_contest_registrations_contest`
- Redundant inline `contests_key_key` constraint (superseded by soft-delete partial unique key)
- Legacy `problems.difficulty` (`1..=5` stars, replaced by numeric `problems.difficulty_rating`)

### 3.2 Rebaselining Existing Databases (`001`–`018`)

Fresh databases initialize directly from `001_initial_schema.sql`. Existing databases previously migrated with incremental `001`–`018` files must be rebaselined **once** before booting the consolidated backend:

```bash
cd "$TYYOJ_ROOT/tyyoj-infra/scripts"
./rebaseline_sqlx_migrations.sh --yes
```

See [Production Setup Guide — Rebaseline Legacy Databases](../PRODUCTION_SETUP.md#rebaseline-legacy-databases) for the full backup-and-upgrade sequence.

### 3.3 Admin Account & Profile Management (`002_admin_user_profile_management.sql`)

`tyyoj-backend/migrations/002_admin_user_profile_management.sql` extends `001_initial_schema.sql` cleanly:
- **`users` additions:** `first_name`, `last_name`, `last_login`.
- **`profiles` additions:** `display_name_override`, `badges`, `display_badge`, `last_access_time`, `last_ip`, `comment_mute`, `is_unlisted`, `allow_tagging`, `internal_notes`, `ban_reason`, `ip_allowlist`, `current_contest_id`.
- **RBAC Group tables:** `auth_groups`, `group_permissions`, `user_groups` combined with `user_permissions` during token extraction (`src/permissions/mod.rs`).
- **One-Time `.env` Bootstrap Lock:** `misc_config('initial_owner_bootstrapped') = 'true'` set transactionally inside `src/db/seeder.rs` alongside `EXISTS(SELECT 1 FROM users WHERE admin_tier = 'owner')`, guaranteeing `INITIAL_OWNER_*` credentials from `.env` or `.env.production` are consumed strictly once.
- **Persistent Registration Toggle & Sessions:** `misc_config('allow_registration')` persists the public registration gate (defaulting to `'true'` when unset), while `POST /api/v2/register` (SPA `/register` route in `LoginView`) inserts the user, default profile, and `user_tokens` session alongside `Set-Cookie: tyyoj_session=...`.

### 3.4 Contest Anti-Cheat Engine & Schema Cleanup (`003_contest_anticheat_and_security.sql`, `004_remove_security_events_and_clean_bios.sql`)

`tyyoj-backend/migrations/003_contest_anticheat_and_security.sql` adds contest integrity columns and audit tables with composite lookup indexes (while `004_remove_security_events_and_clean_bios.sql` drops the deprecated client screenshot telemetry table and cleans legacy double-escaped `&amp;` strings in user bios):
- **`contests` additions:** `anticheat_enabled` (`TRUE`), `anticheat_auto_ban` (`FALSE`), `anticheat_similarity_threshold` (`0.85`), `anticheat_flag_threshold` (`3`), `anticheat_ban_duration_minutes` (`60`).
- **`contest_anticheat_flags`:** Stores similarity pairs per `(contest_id, problem_id, submission_id, matched_submission_id)`, `similarity` (`0.0..=1.0`), `matched_fingerprints`, `status` (`'open' | 'dismissed' | 'confirmed'`), and reviewer attribution (`reviewed_at`, `reviewed_by`).
- **`contest_anticheat_bans`:** Stores contest-scoped temporary submission bans (`reason`, `flag_count`, `banned_at`, `banned_until`, `is_active`, `unbanned_at`, `unbanned_by`).

---

## 4. Numeric Problem Difficulty Ratings (`tyyoj-shared/src/difficulty.rs`)

Problems are rated by `problems.difficulty_rating` (`INTEGER`, valid range `1..=4000`, default `NULL`), replacing legacy `1..=5` star difficulties:

| Rating Range | Canonical Tier | Color |
|---|---|---|
| `NULL` | Unrated | Neutral |
| `1–1199` | Newbie | Gray |
| `1200–1399` | Pupil | Green |
| `1400–1599` | Specialist | Cyan |
| `1600–1899` | Expert | Blue |
| `1900–2099` | Candidate Master | Violet |
| `2100–2399` | Master | Orange |
| `2400+` | Grandmaster | Red |

- **Legacy Compatibility**: Incoming `1..=5` star payloads and query filters automatically map to `800`, `1200`, `1600`, `2000`, and `2400`.
- **Profile Brackets**: `GET /api/v2/user/:username` returns `rating_brackets` across 8 brackets: `<1000`, `1000-1199`, `1200-1399`, `1400-1599`, `1600-1899`, `1900-2099`, `2100-2399`, and `2400+`.
- **Account Elo Rating (`profiles.rating`)**: Newly registered and created accounts initialize unrated at `0` (`INTEGER DEFAULT 0 NOT NULL`) with neutral unrated styling. During a user's first rated contest, `tyyoj_shared::rating::calculate_ratings` internally seeds unrated entrants (`current_rating <= 0`) at `1500.0` solely inside expected-rank math so newcomers land accurately without skewing opponents or remaining near `0`.

---

## 5. Blog & Editorial Architecture

The blog system spans backend API, frontend views, and database normalization, designed for bilingual (`vi`/`en`) support and seamless integration with the existing TYYOJ topology.

### 5.1 Data Flow

- **Read path**: `/blog` and `/blog/:slug` routes in the frontend -> `GET /api/v2/blog` / `GET /api/v2/blog/:slug` -> single-flight Redis cache (`tyyoj:cache:blog:v1:*`) -> PostgreSQL -> Nginx (`:7729`)
- **Write path**: Blog editor forms -> `POST/PUT /api/v2/blog/:slug` -> SSRF validation on `og_image` -> ammonia script-injection check -> PostgreSQL -> Redis cache invalidation
- **Comments**: `GET/POST /api/v2/blog/:slug/comments` -> Redis rate-limited (sliding window per IP + user) -> normalized `comments` table with `target_type`/`target_id` polymorphism

### 5.2 Database Normalization (included in `001_initial_schema.sql`)

- Extended `blogs` with `slug`, `summary`, `organization_id`, `is_public`, `is_global`, `is_sticky`, `publish_after`, `og_image`, `deleted_at`, `updated_at`
- `blog_post_authors` many-to-many: `blog_id → user_id`
- `blog_tags` registry: `name` (unique), `slug` (unique)
- `blog_post_tags` linking table: `blog_id → tag_id`
- Normalized `comments` with `target_type`/`target_id` for polymorphic associations across blogs, problems, and contests (without legacy `comments.contest_id`)
- RBAC: `create_blog_post`, `edit_own_blog_post`, `edit_all_blog_post`, `change_blogpost`

### 5.3 Frontend Integration

- `/blog` (`BlogView`) – listing with tag/org/search pagination, bilingual toggle
- `/blog/:slug` (`BlogPostDetailView`) – full post with comments, translation switching
- `/posts/new` & `/posts/:slug/edit` (`BlogEditorView`) – CodeMirror-based authoring, tag chips, `og_image` URL validation
- `/admin` Blogs Studio (`AdminBlogPanel`) – owner/staff dashboard: manage all blogs, tags, global announcements
- All UI components enforce `vi`/`en` key parity; missing keys are defects

### 5.4 Port & Ingress

- All blog API calls transit through Nginx ingress on port `7729` (`http://localhost:7729/api/v2/blog`)
- Frontend routes `/blog` and `/blog/:slug` are SPA-internal; no external origin required
- Admin panel enforces per-tab RBAC & admin-tier guards (`owner` / `super_admin` or explicit scoped permissions such as `add_blogpost` / `change_blogpost`)

---

## 6. Redis-First Keyspace Reference

Redis 7.4 is the only broker (no RabbitMQ). Every key is namespaced under `tyyoj:` and separated by database index (production `0`, isolated tests `1`).

| Key pattern | Type | Purpose |
|---|---|---|
| `tyyoj:cache:{probs,prob,ranks,sb}:v1:*` | String (JSON) | Single-flight coalesced cache for the problem directory, problem detail, rankings and contest scoreboards; jittered TTL to avoid stampedes |
| `tyyoj:rl:{api,auth,authset,avatar,csec,ide,reg,submit,upload}:{ip,u}:*` | Sorted set / counter | Sliding-window rate limiting applied per client IP and per authenticated user (`csec` = contest security telemetry) |
| `tyyoj:lock:rating:*` | String (owner token) | Distributed lock serializing Elo/rating recalculation, released only by its owner token |
| `tyyoj:revoked:*` | String | SHA-256 digests of revoked session tokens, retained until natural expiry |
| `tyyoj:stream:jobs:{p0,p1,p2,p3}` | Stream | Priority-ordered judging job queues (`p0` highest → `p3` lowest) with consumer groups and `XACK` |
| `tyyoj:judges:telemetry` | Hash / JSON | Live judge fleet heartbeat: online state, ping, load, grading slots and languages |
| `tyyoj:online_users` | ZSET (score=expiry_ms) | Multi-tab online presence refreshed by `tyyoj-realtime` (TTL 90s) and surfaced across Chat DMs/presence |
| `tyyoj:rl:chat:u:{uid}` | Counter / TTL | Per-user sliding anti-spam limit enforcing `chat_rate_limit_count / chat_rate_limit_window_secs` |
| `@socket.io/redis-adapter` pub/sub | Pub/Sub | Cross-instance Socket.IO fan-out between `tyyoj-realtime` replicas |

---

## 7. Contest Integrity & Anti-Cheat Similarity Engine

```text
[Contestant Browser] ──(GET /contest/{key}/problem/{code})──► [tyyoj-backend]
                                                                ├── Verifies auth + registration + NOW() >= start_time
                                                                └── Attaches contest_banned_until status

[Submission] ──► [Winnowing Engine (src/utils/anticheat.rs)] ──► [tyyoj-realtime] ──► contest_admin:<contest_id>
                 (k=5, w=4, Jaccard vs 250 prior other-user subs) └──► [contest_anticheat_flags / bans]
```

- **Plagiarism Detection (`tyyoj-backend/src/utils/anticheat.rs`)**: Language-aware tokenizer (`C/C++`, `Java`, `Rust`, `Go`, `Python`, `Pascal`) strips comments, `#include`/`#pragma`, and docstrings, normalizes string/char literals (`STR`) and numbers (`NUM`), preserves keywords, and maps identifiers to `ID`. Hashes 5-token k-grams (`k = 5`, 64-bit FNV-1a), selects Winnowing fingerprints (`w = 4`, minimum 8 normalized tokens), and scores Jaccard similarity against up to 250 prior submissions by other users for the same `(contest_id, problem_id)`.
- **Real-Time Room & Enforcement**: Matches `>= anticheat_similarity_threshold` write `contest_anticheat_flags` and emit `anticheat_flag` to `contest_admin:<contest_id>` (ACL-checked in `tyyoj-realtime` via `GET /api/v2/contest-id/{id}/can-admin`). Exceeding `anticheat_flag_threshold` when `anticheat_auto_ban` is enabled creates an active `contest_anticheat_bans` entry (`403` on contest submissions) and emits `anticheat_ban` to `contest_admin:<contest_id>` and `user:<user_id>`.
