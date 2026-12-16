# Cloudflared Tunnel Management (`tyyoj-cloudflared`)

TYYOJ provides an **Owner-only** Web UI tab at `/admin?tab=cloudflared` backed by persistent PostgreSQL configuration (`cloudflared_config` table in `001_initial_schema.sql`) and automated hardened Podman container provisioning.

> See also: [Podman Orchestration (:7729)](deployment.md) and [Production Setup Guide](../PRODUCTION_SETUP.md).

---

## 1. Security Model & Secret Handling

- **Strict RBAC**: Every endpoint (`GET`/`PUT /api/v2/admin/cloudflared`, `POST /api/v2/admin/cloudflared/restart`, `GET /api/v2/admin/cloudflared/logs`) requires `RequireOwner` (`admin_tier == 'owner'`), returning `403 Forbidden` to `super_admin`, `content_admin`, `curator`, and standard users.
- **Encryption at Rest**: Tunnel tokens and credentials JSON are encrypted before database storage using independent domain-separated HMAC-SHA256 CTR + Encrypt-then-MAC keys derived from `TYYOJ_CLOUDFLARED_ENCRYPTION_KEY` / `TYYOJ_SESSION_SECRET` (failing closed in `production`). Secrets are **never** echoed back in `GET`/`PUT` API payloads (`has_token` / `has_credentials` booleans only), **never** written into `config.yml`, and automatically scrubbed (`[REDACTED]`) from `/logs`.
- **Host Permissions**: Generated files under `TYYOJ_CLOUDFLARED_DIR` (default `/var/cloudflared/`, mapped to `/var/lib/tyyoj/cloudflared` in production Compose/Quadlet deployments) use `0700` directory and `0600` file permissions.

---

## 2. Hardened Podman Container Flags

When `enabled = true`, `tyyoj-backend` automatically provisions `docker.io/cloudflare/cloudflared:latest` named `tyyoj-cloudflared` (overridable in isolated tests via `TYYOJ_CLOUDFLARED_CONTAINER`) with:

- `--restart=unless-stopped`
- `--cap-drop=ALL`
- `--security-opt=no-new-privileges`
- `--read-only`
- `--network <resolved_nginx_network>` (dynamically resolved from the running Nginx container or fallback Podman network; overridable via `TYYOJ_CLOUDFLARED_NETWORK`)
- `--add-host=tyyoj-nginx:host-gateway` (automatically appended when running on default `podman` / `bridge` networks or alongside host-deployed Nginx)
- `-v <dir>:/etc/cloudflared:ro`
- `-e TUNNEL_TOKEN=...` (when `auth_mode == "token"`) or `--config /etc/cloudflared/config.yml` (when `auth_mode == "credentials"`)

When `enabled = false`, the backend immediately stops and removes `tyyoj-cloudflared`.

---

## 3. Podman Network Attachment & Origin DNS Resolution

To prevent `502 Bad Gateway` when `tyyoj-cloudflared` proxies traffic to `http://tyyoj-nginx:7729`, `tyyoj-backend` dynamically aligns the tunnel container's Podman network with the active Nginx ingress:

1. **Dynamic Nginx Container Inspection**:
   - `tyyoj-backend` enumerates running containers via `podman ps --format '{{.Names}}'` and matches the active Nginx container (`tyyoj-nginx`, `tyyoj-nginx-prod`, `tyyoj-nginx-test` when `TYYOJ_ENV=test`, compose-prefixed `*_tyyoj-nginx*` / `*-tyyoj-nginx*`, or an explicit `TYYOJ_NGINX_CONTAINER` override).
   - It inspects the matched container's attached networks with:

     ```bash
     podman inspect <nginx_container> --format '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}'
     ```

   - When Nginx is attached to a custom Podman DNS network (such as `tyyoj-net`, `tyyoj-net-prod`, `tyyoj_net`, or `podman_tyyoj_net`), `tyyoj-backend` passes `--network <resolved_nginx_network>` (`resolution_mode: "nginx_container_dns"`) so `http://tyyoj-nginx:7729` resolves directly via Podman's internal DNS (`aardvark-dns`) instead of returning `502 Bad Gateway`.

2. **Bridge & Host-Deployed Nginx Fallback (`--add-host`)**:
   - When Nginx runs on Podman's default bridge network (`podman` / `bridge`, where container-name DNS is disabled — `resolution_mode: "nginx_container_bridge"`) or alongside host-deployed Nginx (`scripts/deploy_port7729.sh` — `resolution_mode: "host_gateway_fallback"`), `tyyoj-backend` automatically appends `--add-host=tyyoj-nginx:host-gateway` so `http://tyyoj-nginx:7729` routes cleanly to the host gateway.
   - Explicit `TYYOJ_CLOUDFLARED_NETWORK` overrides (`resolution_mode: "env_override"`) also automatically append `--add-host=tyyoj-nginx:host-gateway` unless the override matches a custom DNS network shared with the active Nginx container.

3. **Runtime Telemetry & Origin Health (`GET /api/v2/admin/cloudflared`)**:
   - `GET /api/v2/admin/cloudflared` (as well as `PUT` and `POST /restart`) populates `data.runtime` (`CloudflaredRuntimeStatus`) with live Podman network attachment and origin reachability telemetry:

| Field | Type | Description |
|---|---|---|
| `runtime.network` | `string \| null` | Primary attached Podman network (or resolved target network when stopped) |
| `runtime.networks` | `string[]` | All Podman networks attached to the running `tyyoj-cloudflared` container |
| `runtime.nginx_container` | `string \| null` | Matched active Nginx container name (omitted when Nginx runs on the host) |
| `runtime.resolution_mode` | `string \| null` | Active network strategy: `nginx_container_dns`, `nginx_container_bridge`, `host_gateway_fallback`, or `env_override` |
| `runtime.origin_url` | `string` | Probed origin health URL for the primary HTTP ingress rule (default `http://tyyoj-nginx:7729/api/health`) |
| `runtime.origin_reachable` | `boolean` | `true` when the upstream health check succeeds and container network/`--add-host` wiring matches |
| `runtime.origin_status` | `string \| null` | Diagnostic status message (HTTP 200 confirmation, network mismatch warning, missing `--add-host` hint, or probe error) |

   - If `runtime.origin_reachable` is `false` because of a network mismatch or missing `--add-host=tyyoj-nginx:host-gateway`, saving (`PUT /api/v2/admin/cloudflared`) or restarting (`POST /api/v2/admin/cloudflared/restart`) reprovisions `tyyoj-cloudflared` with the corrected network flags.

---

## 4. Web UI Customizable Fields & Default Ingress

- **Authentication Mode**: `token` (Zero Trust Dashboard Token, zero plaintext file needed) or `credentials` (Locally-managed tunnel credentials JSON + `Tunnel ID`).
- **Transport & Edge**: `protocol` (`auto | quic | http2`), `edge-ip-version` (`auto | 4 | 6`), `ha-connections` (`1..8`), `loglevel`, `transport-loglevel`, `metrics` (`0.0.0.0:<port>`), `no-autoupdate`, `grace-period`, `retries`, `warp-routing`, `proxy_address`.
- **Origin Request (`originRequest`)**: `connectTimeout`, `tlsTimeout`, `tcpKeepAlive`, `keepAliveConnections`, `keepAliveTimeout`, `noTLSVerify`, `disableChunkedEncoding`, `originServerName`, `httpHostHeader`.
- **Default Ingress Target**:
  - Catch/Service Rule: `http://tyyoj-nginx:7729`
  - Mandatory Trailing Catch-All: `http_status:404` (automatically validated/appended).

---

## 5. Production Rootless Podman Socket Control & Failure Diagnostics

Inside rootless Compose deployments (`podman/podman-compose.prod.yml`), `tyyoj-backend-prod` does **not** rely exclusively on host `podman` CLI binaries or Podman-in-Podman. Instead:

1. **Rootless Unix Socket Mount**:
   - Both `scripts/deploy_prod_port7729.sh` and `scripts/stack_autostart.sh` automatically enable the user Podman API socket (`systemctl --user enable --now podman.socket`), resolve `PODMAN_SOCK` (`XDG_RUNTIME_DIR/podman/podman.sock`), and mount `${PODMAN_SOCK}:/run/podman/podman.sock:rw` into `tyyoj-backend-prod` with `PODMAN_SOCKET_PATH=/run/podman/podman.sock` and auto-detected `CLOUDFLARED_NETWORK`.
2. **Direct HTTP-over-Unix-Socket Controller (`podman_socket.rs`)**:
   - Container inspection, image pulls (`cloudflare/cloudflared:latest`), container creation/removal/restarts, and Docker-compat log streaming execute directly over the Unix socket API (with automatic host `podman` CLI fallback when running natively outside a container).
   - After starting `tyyoj-cloudflared`, the backend waits `350ms` and immediately inspects container health; if `cloudflared` crashes on startup (e.g., invalid tunnel token, bad credentials, or origin DNS mismatch), it captures exit code + scrubbed container logs (`[REDACTED]`) and persists an incident in `system_error_logs` while returning `{ error, error_id, subsystem: "cloudflared", detail, diagnostics }` to `owner` callers.
