# Rate Limiting & Abuse Prevention

`TYYOJ` enforces multi-layer rate limiting across Nginx (edge concurrency and burst smoothing), Redis-backed sliding windows inside `tyyoj-backend`, authentication failure lockouts, and Socket.IO event throttling inside `tyyoj-realtime`.

## 1. Edge Layer (`tyyoj-infra/podman/nginx.conf`)
- **Zones**:
  - `api_general_burst` (`120r/s`, `nodelay`) uses `burst=120` for `/api/`, `/api/media/`, `/avatars/` and `/backgrounds/`. Exceptions are `/api/media/upload` (40), `/api/v2/uploads/` (150) and `/camo/` (60).
  - `api_auth_burst` (`120r/m`, `burst=30 nodelay`) applies to `/api/auth/`, `/api/v2/auth/`, `/api/login`, `/api/v2/login`, `/api/register` and `/api/v2/register`.
  - `limit_conn addr_conn 100` limits concurrent connections to 100 per IP address.
- **Responses**: Excess requests or concurrent connection floods are immediately rejected with `429 Too Many Requests` (`limit_req_status 429; limit_conn_status 429;`) before touching upstream application workers.

## 2. Application Layer (`tyyoj-backend/src/middleware/rate_limit.rs`)
The Axum middleware uses an atomic **Redis Lua sorted-set sliding window** (`ZREMRANGEBYSCORE` + `ZCARD` + `ZADD`) with an automatic in-memory fallback if Redis is temporarily unreachable:

| Policy Bucket | Applied Endpoints | Limit | Window | Tracking Key |
| --- | --- | --- | --- | --- |
| **Login & Recovery Guard** | `POST /api/v2/login`, `/api/login`, `/api/v2/auth/login`, `/api/auth/login`, `/api/v2/auth/2fa`, `/api/v2/auth/password` | **10 requests** | `60s` | Client IP (`X-Real-IP` / `X-Forwarded-For`) |
| **Registration Anti-Spam** | `POST /api/v2/register`, `/api/register`, `/api/v2/auth/register`, `/api/auth/register` | **10 requests** | `60s` | Client IP (`X-Real-IP` / `X-Forwarded-For`) |
| **Account Security Actions** | `POST /api/v2/user/settings/password`, `/api/v2/user/settings/2fa/*` | **15 requests** | `60s` | Authenticated User ID (`uid:...`) |
| **Submission Flood Guard** | `POST /api/v2/submissions`, `/api/v2/submission/submit` | **12 requests** | `60s` | Authenticated User ID (`uid:...` / fallback IP) |
| **Live IDE Sandbox Guard** | `POST /api/v2/ide/run` | **10 requests** | `60s` | Authenticated User ID (`uid:...` / fallback IP) |
| **Chunked & Media Upload** | `/api/v2/uploads/*`, `/api/media/upload`, `/api/v2/admin/media/upload` | **120 requests** | `60s` | Authenticated User ID (`uid:...` / fallback IP) |
| **General REST API** | All other `/api/*` endpoints | **360 requests** (auth) / **120 requests** (anon) | `60s` | User ID / Client IP |

Every allowed or rejected response includes standard telemetry headers:
- `X-RateLimit-Limit`
- `X-RateLimit-Remaining`
- `X-RateLimit-Reset`
- `Retry-After` (emitted on `429 Too Many Requests`)

## 3. Account Lockout & Anti-Stuffing
- Failed logins via `/api/v2/login` (and `/api/auth/login` aliases) increment `tyyoj:lock:fail:<username_lowercase>` and set `tyyoj:lock:blocked:<username_lowercase>` in Redis.
- Reaching **5 consecutive failures** triggers a **300-second account cooldown** (`429 Too Many Requests` with `Retry-After`) regardless of distributed caller IPs.
- A successful login immediately clears `tyyoj:lock:fail:<username_lowercase>` and `tyyoj:lock:blocked:<username_lowercase>`.

## 4. Real-Time & Upload Abuse Caps
- **`tyyoj-realtime` (`Socket.IO`)**:
  - Maximum **30 WebSocket/polling handshake attempts per minute** per IP.
  - Maximum **20 simultaneous connected sockets** per IP.
  - Room subscription flood cap of **40 `join_room` / `leave_room` events per 10 seconds** per socket.
- **Chunked Upload Stale Session Cleanup**:
  - Maximum **5 concurrent active `uploading` sessions** per user (`upload_sessions`).
  - Stale/incomplete staging directories under `/tmp/tyyoj_uploads/<uuid>` expire after **2 hours** and are purged every **5 minutes** by the backend scheduler.
