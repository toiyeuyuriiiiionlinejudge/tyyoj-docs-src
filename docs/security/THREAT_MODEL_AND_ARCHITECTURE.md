# Threat Model & Security Architecture

Toi Yêu Yuri Online Judge (`TYYOJ`) runs untrusted user-supplied source code, handles administrative testdata archives, stores arbitrary media uploads, manages external Cloudflare Tunnels, and coordinates real-time contest telemetry. This document defines trust boundaries and defense-in-depth controls.

## Trust Boundaries & Component Isolation

| Boundary | Components | Primary Controls |
| --- | --- | --- |
| **Edge Proxy** | Client <-> Nginx (`:7729`) | Strict CSP (`script-src 'self'`), isolated sandbox `/custom-script-sandbox.html`, `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Permissions-Policy`, connection & request rate limits |
| **REST & Upload API** | Nginx -> `tyyoj-backend` (`:8000`) | Argon2id auth (raw passwords exempt from HTML/script transforms), `HttpOnly; SameSite=Lax` cookies (`tyyoj_session`) + Bearer tokens, strict RBAC without generic `is_staff`/`curator` bypass + 4 Admin Tiers (`owner`, `super_admin`, `content_admin`, `curator`), explicit `can_*` capability flags, Redis sliding-window limiter, SSRF validation, active XSS rejection, contest cache bypass + Winnowing anti-cheat, error sanitization |
| **Real-Time Broker** | Nginx -> `tyyoj-realtime` (`:3000`) | Handshake token verification, per-IP WebSocket connect rate & concurrency caps, room join/leave throttling, ACL enforcement on `admin`/`judge_status_admin`/`user:<id>` and `contest_admin:<contest_id>` (via `GET /api/v2/contest-id/{id}/can-admin`), privacy/freeze submission filtering & judge telemetry redaction |
| **Media & Avatars** | `tyyoj-backend` `/media/:id` & `/avatars/:id.webp` + `tyyoj-media` (`:8081`) | 64-char `OsRng` hex IDs, `nosniff`, safe inline MIME allowlist, server-side 1:1 WebP avatar re-encoding, strict constant-time HMAC Camo proxy (`10 MiB` cap, unsigned `?url=` rejected with `403`), internal DNS/IP SSRF blocking |
| **Code Execution & Tunnel** | `tyyoj-judge` (`:9999`), Live IDE & `tyyoj-cloudflared` | Constant-time TCP bridge auth; Live IDE `tyyoj-ide-net` (`internal: true`), `--read-only`, `--cap-drop=ALL`, `pids_limit: 128`; Cloudflared `--read-only`, `--cap-drop=ALL`, `--security-opt=no-new-privileges`; Linux `ptrace`/`wait4` MLE/TLE enforcement |

## Key Attack Vectors & Mitigations

### 1. Authentication, Session Management & 2FA
- Passwords use Argon2id (`tyyoj-backend/src/auth/password.rs`) and secrets use constant-time equality (`crate::security::constant_time_eq`). Raw passwords bypass HTML/script-injection transforms so arbitrary printable symbols work cleanly alongside strength/HIBP validation.
- `POST /api/v2/login` (`/api/v2/auth/login`, `/api/auth/login`), `POST /api/v2/register` (`/api/v2/auth/register`, `/api/auth/register`; SPA route `/register`), and `/api/v2/admin/impersonate` persist tokens in `user_tokens` and issue `Set-Cookie: tyyoj_session=...; HttpOnly; SameSite=Lax; Path=/` (`; Secure` on HTTPS); `GET/PATCH /api/v2/me` (`/api/v2/auth/me`) resolves the authenticated principal; `/api/auth/logout` deletes active DB sessions and revokes tokens in Redis.
- Public registration availability is persisted in PostgreSQL `misc_config('allow_registration')` (default `true` when unset) rather than volatile process memory alone.
- TOTP (`last_totp_step` atomic update) blocks 30s replay; WebAuthn enforces monotonic `sign_count`.

### 2. Active Script-Injection Blocking & CSP
- `reject_script_injection()` in `tyyoj-backend/src/utils/sanitize.rs` decodes HTML entities and inspects whitespace-obfuscated inputs across non-password auth fields (`username`, `email`, `first_name`, `last_name`), blogs, comments, tickets, bios, contest clarifications, anti-cheat ban reasons, and contest security telemetry `details`, immediately returning `400 Bad Request` for `<script>`, `<iframe/object/embed>`, `on*=` attributes, and `javascript:`/`vbscript:`/`data:text/html` payloads.
- User custom scripts execute strictly inside sandboxed `<iframe src="/custom-script-sandbox.html">` under isolated CSP rather than the main SPA origin.

### 3. Avatar & File Upload Safety
- Avatars (`POST /api/v2/user/settings/avatar`) reject SVGs/polyglots by decoding pixels via image decoders, server-cropping 1:1 square (`min(dim, 512)`), and re-encoding as stripped WebP.
- Chunked uploads (`/api/v2/uploads/*`) verify per-chunk SHA-256 and total size caps (256 MB); ZIP ingestion strips Zip Slip paths, symlinks, and ZIP bombs.

### 4. SSRF Defense & Encrypted Tunnel Secrets
- External URLs (URL shortener, problem PDFs, org logo overrides, `media_base_url`) pass through `tyyoj_shared::safety::validate_http_base_url` / `validate_safe_http_url`, blocking private/loopback/link-local/metadata/CGNAT/integer-obfuscated IPs.
- Owner-only `cloudflared` secrets are encrypted with domain-separated HMAC-SHA256 CTR + MAC, stored at `0600` when materialized on disk, never returned in API JSON, and redacted from container logs.

### 5. Production Data Isolation in CI
- Strict `TYYOJ_ENV=production` vs non-production guards prevent accidental execution of non-production fixtures against live `tyyoj` databases.

### 6. Contest Integrity & Similarity Anti-Cheat Controls
- **Statement Access Gating**: `GET /api/v2/contest/{key}/problem/{code}` (and `GET /api/v2/problem/{code}?contest={key}`) requires authentication (`401`), enforces contest visibility + active non-disqualified registration + `NOW() >= eff_start` (`403`) for non-privileged users, and returns unwatermarked problem descriptions and samples.
- **Tokenized Winnowing Plagiarism Engine & Bans**: Contest submissions (`POST /api/v2/contest/{key}/problem/{code}/submit`) check active temporary bans in `contest_anticheat_bans` (`403` with `banned_until`), then run language-aware k-gram (`k = 5`) Winnowing (`w = 4`) Jaccard similarity against up to 250 prior other-user submissions for the same `(contest_id, problem_id)`. Matches create `contest_anticheat_flags`, optionally trigger auto-bans, and notify `contest_admin:<contest_id>` (ACL-verified via `GET /api/v2/contest-id/{id}/can-admin`) and `user:<user_id>` over Socket.IO.
