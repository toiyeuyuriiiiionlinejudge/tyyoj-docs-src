# Production Setup — Toi Yêu Yuri Online Judge (TYYOJ)

> **[!NOTE]** This guide documents **Building Everything From Source** (`tyyoj-src` + Rust/Cargo + Node.js). If you prefer fast installs using **GitHub Actions prebuilt Rust OCI images + local npm**, use [**`tyyoj-docs`**](https://github.com/toiyeuyuriiiiionlinejudge/tyyoj-docs) and [**`tyyoj`**](https://github.com/toiyeuyuriiiiionlinejudge/tyyoj).

### Quickest Method — 1-Line Source Installer (`curl`)

```bash
curl -fsSL https://raw.githubusercontent.com/toiyeuyuriiiiionlinejudge/tyyoj-installer/main/install.sh | bash -s -- --mode source
```

See [`.env.production`, Branding & SEO Guide](site/env-branding-seo.md) for all environment variables, custom logo/favicon/OpenGraph uploads, `TYYOJ_ENV_LOCK_BRANDING`, SSR meta injection, `/robots.txt`, and `/sitemap.xml`.

> This guide covers deploying TYYOJ on a production Linux server using **rootless Podman** on Port `7729`.
> For local development and isolated CI testing, see [Podman Orchestration & Test Isolation](site/deployment.md).

---

## Table of Contents

1. [Server Sizing & Kernel Preparation](#1-server-sizing--kernel-preparation)
2. [Podman Installation, Rootless Socket & Firewall](#2-podman-installation-rootless-socket--firewall)
3. [Repository Checkout, Secrets & Bootstrap](#3-repository-checkout-secrets--bootstrap)
4. [Public Ingress: Cloudflare Tunnel (A) or Direct Reverse Proxy (B)](#4-public-ingress)
5. [Scaling Remote Judge Workers](#5-scaling-remote-judge-workers)
6. [Systemd Quadlets, Backups, Upgrades & Troubleshooting](#6-systemd-quadlets-backups-upgrades--troubleshooting)

---

<a id="1-server-sizing--kernel-preparation"></a>

## 1. Server Sizing & Kernel Preparation

### Hardware Tiers

| Tier | vCPU | RAM | NVMe | Recommended for |
|------|------|-----|------|-----------------|
| Minimal | 2 | 4 GB | 40 GB | Personal / small contest |
| Standard | 4 | 8 GB | 80 GB | Up to ~500 concurrent users |
| Large | 8 | 16 GB | 200 GB | Multi-contest, high traffic |
| Judge-only | 4 | 8 GB | 40 GB | Dedicated remote judge node |

> **[!NOTE]** The `tyyoj-judge` container requires `SYS_PTRACE` + `SYS_ADMIN` for the `cptbox` sandbox.
> Run `tyyoj-judge` on a **dedicated node or isolated VM** when maximal host isolation is required.

### Kernel & cgroup v2 Requirements

```bash
# Minimum kernel: 5.15 LTS (cgroup v2 required)
uname -r

# Confirm cgroup v2 is active
mount | grep cgroup2
# Expected: cgroup2 on /sys/fs/cgroup type cgroup2 ...

# If not active, add to /etc/default/grub:
# GRUB_CMDLINE_LINUX="systemd.unified_cgroup_hierarchy=1"
# Then: sudo update-grub && sudo reboot
```

### Recommended sysctl Tuning

```bash
# /etc/sysctl.d/99-tyyoj.conf
sudo tee /etc/sysctl.d/99-tyyoj.conf >/dev/null <<'EOF'
# Network performance
net.core.somaxconn = 65535
net.ipv4.tcp_max_syn_backlog = 65535
net.ipv4.ip_local_port_range = 1024 65535
net.ipv4.tcp_fin_timeout = 15

# File descriptors
fs.file-max = 1048576
fs.inotify.max_user_watches = 524288

# Virtual memory
vm.overcommit_memory = 1
vm.swappiness = 10
EOF

sudo sysctl --system
```

---

<a id="2-podman-installation-rootless-socket--firewall"></a>

## 2. Podman Installation, Rootless Socket & Firewall

### Install Podman, podman-compose & Utilities

```bash
# Fedora / RHEL 9+
sudo dnf install -y podman podman-compose postgresql zstd curl git jq python3 python3-pip xz openssl nftables iproute

# Ubuntu 22.04+ / Debian 12+
sudo apt-get update && sudo apt-get install -y podman podman-compose postgresql-client zstd curl git jq openssl python3 xz-utils ca-certificates nftables iproute2 python3-venv
```

### Configure Rootless Podman & User Socket

```bash
# Enable lingering for the deploy user (keeps rootless containers running after logout)
sudo loginctl enable-linger "$USER"

# Verify subuid/subgid mapping
grep "^$USER:" /etc/subuid
grep "^$USER:" /etc/subgid

# If missing, allocate subuid/subgid ranges and migrate:
# Example only when both mappings are missing and the ranges are unallocated
# sudo usermod --add-subuids 100000-165535 --add-subgids 100000-165535 "$USER"
# podman system migrate

# Enable and verify the rootless Podman API socket (default for non-root deploys)
systemctl --user enable --now podman.socket
systemctl --user status podman.socket --no-pager
ls -la "/run/user/$(id -u)/podman/podman.sock"

# Optional rootful Podman API socket (only if running Compose as root)
# sudo systemctl enable --now podman.socket
# ls -la /run/podman/podman.sock
```

> **[!NOTE]** **Rootless vs. Rootful `podman.socket` for Web UI Auto-Provisioning:**
> Both **Admin → Judges** (`tyyoj-judge-<name>`) and **Admin → Cloudflared** (`tyyoj-cloudflared`) talk to Podman via the mounted socket inside `tyyoj-backend` (`CONTAINER_HOST=unix:///run/podman/podman.sock`).
> - **Rootless (default):** Enable `systemctl --user enable --now podman.socket` and keep `TYYOJ_PODMAN_SOCK=/run/user/1000/podman/podman.sock` (or `/run/user/$(id -u)/podman/podman.sock`).
> - **Rootful:** Enable `sudo systemctl enable --now podman.socket` and set `TYYOJ_PODMAN_SOCK=/run/podman/podman.sock` in `.env` / `.env.production`.
> `podman-compose.yml` and `podman-compose.prod.yml` mount `${PODMAN_SOCK}` at `/run/podman/podman.sock` with `security_opt: [label=disable]` and use the bundled `podman-remote` client inside `Containerfile.backend`.

### Registry Configuration

```bash
# Configure default search registry (all base images pull from docker.io; app assets have zero external CDNs)
mkdir -p ~/.config/containers
test ! -e ~/.config/containers/registries.conf && cat > ~/.config/containers/registries.conf <<'EOF'
unqualified-search-registries = ["docker.io"]

[[registry]]
location = "docker.io"
EOF
```

### Firewall Rules (`nftables`)

Compose binds both host ports to IPv4 loopback by default. Keep `TYYOJ_HTTP_BIND=127.0.0.1` for a local TLS proxy or tunnel and `TYYOJ_BRIDGE_BIND=127.0.0.1` for local judges. On upgrade, configure any required private IPv4 addresses in `.env.production` **before redeploying**. A different HTTP address also changes the URLs used for local checks and proxy upstreams. Restrict access in the persistent firewall before binding a non-loopback address. The optional temporary table below blocks all non-local access, including remote workers and test ports. Apply it once on a dedicated local validation host.

```bash
sudo nft -f - <<'EOF'
table inet tyyoj_local {
    chain input {
        type filter hook input priority -5; policy accept;
        iifname != "lo" tcp dport { 7729, 9999, 13000, 17729, 18000, 18081, 18090, 19999 } drop
    }
}
EOF
sudo nft list table inet tyyoj_local
```

> **[!IMPORTANT]** Never expose PostgreSQL (`5432`) or Redis (`6379`) on the host firewall in production; `podman-compose.prod.yml` keeps both strictly on the internal `tyyoj-net-prod` bridge network.

---

<a id="3-repository-checkout-secrets--bootstrap"></a>

## 3. Repository Checkout, Secrets & Bootstrap

### Clean workspace and source revisions

Use Bash and a dedicated Linux deployment account. These commands target Debian 13 x86-64 with cgroup v2, Podman 5.4.2 and podman-compose 1.6.0. Keep the same shell session. Check the ports and Podman store before allocating resources. If the ports are in use or TYYOJ containers, networks or volumes already exist, use a clean VM. The deploy script recreates application containers by fixed name.

Start in a writable parent directory. Clone the repositories over HTTPS (no SSH keys required). If you already cloned the docs alone, set `TYYOJ_ROOT` to their parent directory.

```bash
set -euo pipefail
ss -lnt '( sport = :7729 or sport = :9999 or sport = :17729 )'
podman ps -a
podman network ls
podman volume ls
export TYYOJ_ROOT="${TYYOJ_ROOT:-$PWD/tyyoj-workspace}"
mkdir -p "$TYYOJ_ROOT"
cd "$TYYOJ_ROOT"
for repo in tyyoj-docs-src tyyoj-src tyyoj-shared tyyoj-backend tyyoj-judge \
            tyyoj-realtime tyyoj-frontend tyyoj-media tyyoj-infra; do
  if [[ "$repo" == tyyoj-docs-src && -d tyyoj-docs-src/.git ]]; then
    git -C tyyoj-docs-src remote get-url origin
  else
    git clone "https://github.com/toiyeuyuriiiiionlinejudge/${repo}.git"
  fi
done
for repo in tyyoj-docs-src tyyoj-src tyyoj-shared tyyoj-backend tyyoj-judge \
            tyyoj-realtime tyyoj-frontend tyyoj-media tyyoj-infra; do
  printf '%s %s\n' "$repo" "$(git -C "$repo" rev-parse HEAD)"
done > ../tyyoj-revisions.txt
```

Keep `tyyoj-revisions.txt` outside the workspace to check SHAs. Use a fresh parent directory per installation.

For an exact rebuild, replace the clone block above with the block below. Start in a new directory containing only a trusted copy of `tyyoj-revisions.txt`. Use a clean Podman account with no existing volumes or images. This checks out detached revisions. Skip the upgrade section’s `git pull` loop.

```bash
set -euo pipefail
manifest="$PWD/tyyoj-revisions.txt"
export TYYOJ_ROOT="$PWD/tyyoj-workspace"
mkdir "$TYYOJ_ROOT"
cd "$TYYOJ_ROOT"
while read -r repo revision; do
  git clone "https://github.com/toiyeuyuriiiiionlinejudge/${repo}.git"
  git -C "$repo" checkout --detach "$revision"
  test "$(git -C "$repo" rev-parse HEAD)" = "$revision"
  printf '%s %s\n' "$repo" "$revision"
done < "$manifest"
```

### Frontend build tools on the host

The script invokes npm on the host. Use the Linux x64 archive below and check its SHA-256. Restore `TYYOJ_ROOT` and `PATH` in each new shell.

```bash
set -euo pipefail
mkdir -p "$TYYOJ_ROOT/.tools"
cd "$TYYOJ_ROOT/.tools"
archive=node-v24.24.0-linux-x64.tar.xz
curl -fSLO "https://nodejs.org/dist/v24.24.0/$archive"
echo "e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17  $archive" | sha256sum -c -
tar -xJf "$archive"
export PATH="$TYYOJ_ROOT/.tools/node-v24.24.0-linux-x64/bin:$PATH"
node -v
npm -v
python3 -m venv "$TYYOJ_ROOT/.tools/compose"
"$TYYOJ_ROOT/.tools/compose/bin/pip" install podman-compose==1.6.0
export PATH="$TYYOJ_ROOT/.tools/compose/bin:$PATH"
podman-compose --version
```

Use the virtual environment's `podman-compose` 1.6.0 for all production commands. Debian 13's 1.3.0 attempted to recreate PostgreSQL and Redis despite `--no-deps` and left the IDE PID limit at 2048 instead of 128. Restore the path in new shells before deploying.

```bash
export PATH="$TYYOJ_ROOT/.tools/compose/bin:$TYYOJ_ROOT/.tools/node-v24.24.0-linux-x64/bin:$PATH"
```

### Create `.env.production` once

The example targets a fresh, loopback-only installation. Before public use, substitute the real HTTPS origin (no trailing slash) and set the owner's username and email before seeding. Use shell-safe values because the deploy script reads this file with `source`. Store the initial password in a password manager. Creation uses mode `0600` and fails if the file already exists.

```bash
cd "$TYYOJ_ROOT/tyyoj-infra"
python3 - <<'PY'
import os
import re
import secrets
from pathlib import Path

os.umask(0o077)
template = Path(".env.production.example").read_text()
fields = dict(line.split("=", 1) for line in template.splitlines()
              if line and not line.startswith("#"))
for key in ("TYYOJ_SESSION_SECRET", "TYYOJ_BRIDGE_AUTH_KEY",
            "TYYOJ_INTERNAL_BROADCAST_SECRET", "IDE_RUNNER_SECRET",
            "TYYOJ_CLOUDFLARED_ENCRYPTION_KEY", "CAMO_KEY",
            "TYYOJ_PG_PASSWORD", "REDIS_PASSWORD", "INITIAL_OWNER_PASSWORD"):
    fields[key] = secrets.token_hex(32)
fields["TYYOJ_DATABASE_URL"] = f"postgres://tyyoj:{fields['TYYOJ_PG_PASSWORD']}@postgres:5432/tyyoj"
fields["TYYOJ_REDIS_URL"] = f"redis://:{fields['REDIS_PASSWORD']}@redis:6379/0"
fields["TYYOJ_PODMAN_SOCK"] = f"/run/user/{os.getuid()}/podman/podman.sock"
fields["TYYOJ_PUBLIC_URL"] = fields["MEDIA_BASE_URL"] = "http://localhost:7729"
fields["INITIAL_OWNER_USERNAME"] = "owner"
fields["INITIAL_OWNER_EMAIL"] = "owner@example.invalid"
if not Path(fields["TYYOJ_PODMAN_SOCK"]).is_socket():
    raise SystemExit("Check podman.socket")
output = re.sub(r"^([A-Z0-9_]+)=.*$", lambda m: f"{m[1]}={fields[m[1]]}",
                template, flags=re.MULTILINE)
if re.search("CHANGE_ME|REPLACE_WITH|your-domain", output):
    raise SystemExit("Check template placeholders")
with open(".env.production", "x") as env:
    env.write(output)
PY
```

Keep `TYYOJ_ENV`, `APP_ENV` and `NODE_ENV` set to `production`. Compose uses internal DNS at `postgres:5432/tyyoj` and `redis:6379/0`. Passwords in both URLs must match `TYYOJ_PG_PASSWORD` and `REDIS_PASSWORD`. Generate distinct keys for sessions, the bridge, realtime, IDE, Cloudflared and Camo. Skip this initialization on upgrades.

Keep the template defaults for a single-host Compose stack. Several internal paths and ports are fixed in `podman-compose.prod.yml`. Unset a stale shell variable `PODMAN_SOCK` if present, as it takes precedence over `TYYOJ_PODMAN_SOCK`.

| Variable | Compose value |
|---|---|
| `TYYOJ_PORT`, `TYYOJ_API_PORT` | Nginx `7729`, backend `8000` |
| `TYYOJ_HTTP_BIND`, `TYYOJ_BRIDGE_BIND` | `127.0.0.1`, `127.0.0.1` |
| `TYYOJ_BRIDGE_HOST`, `TYYOJ_BRIDGE_PORT`, `TYYOJ_JUDGE_NAME` | `tyyoj-backend`, `9999`, `tyyoj-judge-prod-1` |
| `TYYOJ_REALTIME_INTERNAL_URL` | `http://tyyoj-realtime:3000/internal/broadcast` |
| `IDE_RUNNER_URL` | `http://tyyoj-ide-runner:8090` |
| `TYYOJ_PROBLEMS_DIR`, `TYYOJ_UPLOAD_TMP_DIR` | `/var/problems`, `/tmp/tyyoj_uploads` |
| `TYYOJ_MEDIA_DIR`, `TYYOJ_AVATARS_DIR` | `/var/lib/tyyoj/media`, `/var/lib/tyyoj/media/avatars` |
| `TYYOJ_CLOUDFLARED_DIR`, `TYYOJ_CLOUDFLARED_NETWORK` | `/var/lib/tyyoj/cloudflared`, `tyyoj-net-prod` |

> **[!IMPORTANT]** Strict One-Time `.env` Bootstrap Lock:
> `INITIAL_OWNER_USERNAME`, `INITIAL_OWNER_EMAIL`, and `INITIAL_OWNER_PASSWORD` (and legacy `ADMIN_*` aliases) are consumed **strictly once** inside an atomic database transaction guarded by `misc_config('initial_owner_bootstrapped') = 'true'` OR `EXISTS(SELECT 1 FROM users WHERE admin_tier = 'owner')`. Once bootstrapped, subsequent restarts or `--seed-only` runs never recreate deleted or renamed owner accounts and never reset changed passwords. You may safely clear `INITIAL_OWNER_*` from `.env.production` after the initial deploy.

> **[!CAUTION]** Never commit `.env.production` to Git. It is gitignored across all TYYOJ repositories.

### Build Images & Run First Deploy

The deployment script runs `npm ci --include=dev` in the frontend checkout on every build so TypeScript and Vite are available even with `NODE_ENV=production`. Keep the committed lockfile and the pinned esbuild install permission. Run `npm audit` and `npm audit --omit=dev` separately in the frontend, realtime and media repositories.

```bash
cd "$TYYOJ_ROOT/tyyoj-infra/scripts"
chmod +x deploy_prod_port7729.sh backup_prod.sh restore_prod.sh

./deploy_prod_port7729.sh
```

`./deploy_prod_port7729.sh` executes the full production bootstrap:
1. Verifies `TYYOJ_ENV=production` and validates required secrets (aborts on any `REPLACE_WITH` or `CHANGE_ME` placeholder; `INITIAL_OWNER_*` are required only while the database is unbootstrapped).
2. Builds frontend `dist/` and all production Podman images, creates `tyyoj-net-prod` / `tyyoj-ide-net` and persistent volumes (`tyyoj_pg_data`, `tyyoj_redis_data`, `tyyoj_problems_data`, `tyyoj_media_data`, `tyyoj_avatars_data`, `tyyoj_cloudflared_data`).
3. Starts PostgreSQL (`17-alpine`) and Redis (`7.4-alpine`) and polls PostgreSQL with `pg_isready`.
4. Applies embedded SQLx schema migrations (`001_initial_schema.sql`, embedded via `sqlx::migrate!("./migrations")`) with `--migrate-only`.
5. Runs `--seed-only`: seeds the initial `owner` account strictly once (`INITIAL_OWNER_*` + `misc_config('initial_owner_bootstrapped') = 'true'`), supported programming languages, and idempotent baseline navbar items — **zero demo users, demo problems, or demo contests**.
6. Boots the full `podman-compose.prod.yml` stack (including the least-privilege `tyyoj-backup-prod` container) on Port `7729`.

### Verify the Stack

Wait for ten running containers (including `tyyoj-backup-prod`). Both health checks should print `true` through jq. Expect `1|1|t` from `_sqlx_migrations`, `PONG` from Redis, `true` from the three internal services and the IDE network, then a PID limit of `128`. Each `cmp` succeeds silently on byte-identical content. Review deployment logs as Compose can report errors even when the script exits 0.
On a fresh install, also check for one owner, bootstrap lock `true`, socket response `OK`, UID `10001`, CPU quota `200000 100000`, RAM `1073741824` bytes and judge mount `/var/problems false` (read-only).

```bash
set -euo pipefail
cd "$TYYOJ_ROOT/tyyoj-infra"
podman ps --filter "name=tyyoj-" --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
for route in /api/health /api/v2/health; do
  curl -fsS "http://127.0.0.1:7729$route" | jq -e '
    .environment == "production" and .status == "ok" and
    .database == "up" and .redis == "up" and .ide_runner == "up" and
    (.online_judges | type == "number" and . >= 1)'
done
podman exec tyyoj-postgres-prod psql -U tyyoj -d tyyoj -Atc \
  'SELECT count(*), max(version), bool_and(success) FROM _sqlx_migrations'
podman exec tyyoj-redis-prod redis-cli ping
for service in tyyoj-realtime:3000 tyyoj-media:8081 tyyoj-ide-runner:8090; do
  podman exec tyyoj-backend-prod curl -fsS "http://$service/health" | jq -e '.status == "ok"'
done
podman network inspect tyyoj-ide-net --format '{{.Internal}}'
podman exec tyyoj-ide-runner-prod cat /sys/fs/cgroup/pids.max
curl -fsS http://127.0.0.1:7729/docs/ | cmp - ../tyyoj-docs/docs/index.html
curl -fsS http://127.0.0.1:7729/ | cmp - ../tyyoj-frontend/dist/index.html
for asset in ../tyyoj-frontend/dist/assets/index-*.js; do
  curl -fsS "http://127.0.0.1:7729/assets/${asset##*/}" | cmp - "$asset"
done
podman exec tyyoj-postgres-prod psql -U tyyoj -d tyyoj -Atc \
  "select count(*) from users where admin_tier='owner'; select value from misc_config where key='initial_owner_bootstrapped';"
podman exec tyyoj-backend-prod curl -fsS --unix-socket /run/podman/podman.sock http://localhost/_ping
echo
podman exec tyyoj-backend-prod curl -fsS http://tyyoj-docs/docs/ | cmp - ../tyyoj-docs/docs/index.html
podman exec tyyoj-ide-runner-prod sh -c 'id -u; cat /sys/fs/cgroup/cpu.max /sys/fs/cgroup/memory.max'
podman inspect tyyoj-judge-prod --format '{{range .Mounts}}{{.Destination}} {{.RW}}{{end}}'
```

### Functional verification on a dedicated fresh installation

Create the sample data below only on an empty isolated installation. Keep automated suites on port 17729. Use `http://127.0.0.1:7729` as the origin and a private HTTP session. Keep cookies and tokens out of logs.

1. Request `GET /api/v2/admin/settings` anonymously and expect HTTP 401. Send the owner's `username` and `password` as JSON to `POST /api/v2/login`. Use the session cookie for subsequent requests. Check `user.admin_tier=owner` and expect HTTP 200 when repeating the settings request.
2. Post the raw bytes of `tyyoj-docs/docs/logo.webp` to `POST /api/v2/admin/media/upload` with `Content-Type: image/webp` and `x-filename: docs-logo.webp`. Fetch `GET /media/{id}` using the returned ID and compare the SHA-256 with the original.
3. Use the two JSON bodies below in order. Create the problem via `POST /api/v2/admin/problems`. Before submitting, send multipart data to `POST /api/v2/admin/problems/auditplus/data/build-zip` with `format=auto`, `auto_populate=true` and four text parts named `files`. Put one line in each of `1.in`, `1.out`, `2.in`, `2.out`, respectively `10 20`, `30`, `50 60`, `110`. Check that `data.testcases` has two entries.
4. Connect a Socket.IO client to the same origin over WebSocket and emit `join_room` for `submissions_feed` and `judge_status_public`. Send the second JSON body to `POST /api/v2/submission/submit`. Expect `AC`, 100 points, `submission_update` events from `QU` through `AC`, and `judge_status_update`.
5. For the IDE, send the second payload's `language` and `source_code` plus `stdin` set to `10 20` to `POST /api/v2/ide/run`. Expect `status=OK` and 30 on `stdout`.

```json
{"code":"auditplus","name":"Audit addition","description":"Read two integers and print their sum.","time_limit":2.0,"memory_limit":65536,"points":100,"is_public":true,"partial_points":true,"short_circuit":false}
```

```json
{"problem_code":"auditplus","language":"CPP14","source_code":"#include <iostream>\nint main(){long long a,b;std::cin>>a>>b;std::cout<<a+b<<std::endl;}"}
```

---

<a id="4-public-ingress"></a>

## 4. Public Ingress

Access TYYOJ locally at `127.0.0.1:7729` (and `7729` inside the Podman network). Expose it over HTTPS using either **Path A (Cloudflare Tunnel)** or **Path B (Direct Reverse Proxy TLS)**.

### Path A — Cloudflare Tunnel (`cloudflared` Web UI)

Cloudflare Tunnel provides free TLS termination, DDoS protection, and hides your origin server IP without opening inbound ports `80`/`443`.

1. **Create a Tunnel** in the Cloudflare Zero Trust dashboard and copy your Tunnel Token (or credentials JSON + Tunnel ID).
2. **Log in to TYYOJ** as the initial `owner` user at `http://localhost:7729`.
3. **Open Admin → Cloudflared** (`/admin?tab=cloudflared`).
4. Paste your **Tunnel Token** (or JSON credentials), confirm the default origin rule points to `http://tyyoj-nginx:7729` (resolved over the Podman network `tyyoj-net-prod`), and click **Save & Start Tunnel**.

> **[!TIP]** **Encryption at Rest:** Tunnel tokens and credentials are encrypted in PostgreSQL using **HMAC-SHA256 CTR + Encrypt-then-MAC** keyed with `TYYOJ_CLOUDFLARED_ENCRYPTION_KEY` / `TYYOJ_SESSION_SECRET`. Secrets are never returned in plaintext by the API and are scrubbed (`[REDACTED]`) in `/logs`.

> **[!IMPORTANT]** **Containerized Backend & `podman.socket` Requirement:**
> Web UI auto-provisioning invokes `podman` (`podman-remote` inside `Containerfile.backend`) over `/run/podman/podman.sock` (`CONTAINER_HOST=unix:///run/podman/podman.sock`) to manage `tyyoj-cloudflared` and `tyyoj-judge-*` containers.
> - If `tyyoj-backend` runs natively on the **host**, `podman` is available directly.
> - If `tyyoj-backend` runs **inside Compose** (`podman-compose.yml` / `podman-compose.prod.yml`), verify `podman.socket` is active on the host (rootless `/run/user/$(id -u)/podman/podman.sock` or rootful `/run/podman/podman.sock` via `TYYOJ_PODMAN_SOCK`) and mounted into `tyyoj-backend` with `security_opt: [label=disable]`.
> - Otherwise, click **Export `config.yml`** in the Web UI (or read `/var/lib/tyyoj/cloudflared/config.yml`) and run `cloudflared` directly via a rootless Podman container or systemd Quadlet attached to `tyyoj-net-prod` targeting `http://tyyoj-nginx:7729`:
> ```bash
> podman run -d --name tyyoj-cloudflared \
>   --restart=unless-stopped --cap-drop=ALL --security-opt=no-new-privileges --read-only \
>   --network tyyoj-net-prod \
>   -v tyyoj_cloudflared_data:/etc/cloudflared:ro,Z \
>   -e TUNNEL_TOKEN="YOUR_CLOUDFLARE_TUNNEL_TOKEN" \
>   docker.io/cloudflare/cloudflared:latest tunnel --no-autoupdate run
> ```

### Path B — Direct Reverse Proxy TLS (Host Nginx & Caddy 2)

If you manage TLS certificates directly on the host (e.g., Let's Encrypt):

#### Option B1: Host Nginx + Certbot

This example targets host Nginx 1.26. Replace `your-domain.example.com` with a domain pointing to the server. Obtain the certificate before enabling the TLS configuration. Verify that Certbot’s certificate and key files exist at the paths below.

```nginx
# /etc/nginx/conf.d/tyyoj.conf
server {
    listen 80;
    server_name your-domain.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    http2 on;
    server_name your-domain.example.com;

    ssl_certificate     /etc/letsencrypt/live/your-domain.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/your-domain.example.com/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers on;

    # Match TYYOJ's 256 MB chunked/media upload ceiling + overhead
    client_max_body_size 260M;

    # Socket.IO WebSocket upgrade
    location /socket.io/ {
        proxy_pass         http://127.0.0.1:7729;
        proxy_http_version 1.1;
        proxy_set_header   Upgrade $http_upgrade;
        proxy_set_header   Connection "upgrade";
        proxy_set_header   Host $host;
        proxy_set_header   X-Real-IP $remote_addr;
        proxy_set_header   X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header   X-Forwarded-Proto $scheme;
        proxy_read_timeout 86400s;
    }

    location / {
        proxy_pass         http://127.0.0.1:7729;
        proxy_http_version 1.1;
        proxy_set_header   Upgrade $http_upgrade;
        proxy_set_header   Connection "upgrade";
        proxy_set_header   Host $host;
        proxy_set_header   X-Real-IP $remote_addr;
        proxy_set_header   X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header   X-Forwarded-Proto $scheme;
        proxy_read_timeout 86400s;
    }
}
```

```bash
sudo nginx -t && sudo systemctl reload nginx
```

#### Option B2: Caddy 2 (Automatic HTTPS)

```caddyfile
# /etc/caddy/Caddyfile
your-domain.example.com {
    request_body {
        max_size 260MB
    }

    reverse_proxy 127.0.0.1:7729 {
        header_up Host {host}
        header_up X-Real-IP {remote_host}
        header_up X-Forwarded-Proto {scheme}
    }
}
```

```bash
sudo caddy validate --config /etc/caddy/Caddyfile && sudo systemctl reload caddy
```

---

<a id="5-scaling-remote-judge-workers"></a>

## 5. Scaling Remote Judge Workers

Each remote `tyyoj-judge` worker connects back to `tyyoj-backend` over TCP bridge port `9999`. Because `tyyoj-infra/podman/Containerfile.judge` compiles both `tyyoj-shared` and `tyyoj-judge`, you must clone **all 3 required repositories** into a shared workspace directory.

### Local Auto-Start & Remote Judge Nodes

1. **Create a Judge Server in Web UI**: Open **Admin → Judges** (`/admin?tab=judges`) and click **Create Judge Server**. Leave **Auto-start local Podman container** checked to launch `tyyoj-judge-<name>` automatically over the mounted `podman.socket` using qualified image `localhost/tyyoj-judge:latest` (plus dynamic network and `problems_data` volume detection).
2. **Manual Start / Diagnostics**: If the socket or image is unavailable locally, DB creation still succeeds and the modal displays **Manual Start Required**, the exact diagnostic error, a **Retry Auto-Start** button (`POST /api/v2/admin/judges/:id/provision-container`), and a copy-paste-safe `--network=host` `podman run` command.
3. **Remote bridge**. Set `TYYOJ_BRIDGE_BIND` on the main host to its private IPv4 address, allow TCP `9999` only from the worker IPs and redeploy. The local-only rules in section 2 would block these workers. Check `podman port tyyoj-backend-prod 9999/tcp` after deployment.
4. **Clone, Sync Testdata, Build & Run** on the local or remote judge machine:

```bash
# 1. Clone all 3 required repositories into a shared workspace directory
mkdir -p ~/tyyoj-judge-node && cd ~/tyyoj-judge-node
git clone https://github.com/toiyeuyuriiiiionlinejudge/tyyoj-shared.git
git clone https://github.com/toiyeuyuriiiiionlinejudge/tyyoj-judge.git
git clone https://github.com/toiyeuyuriiiiionlinejudge/tyyoj-infra.git

# 2. Build from the parent workspace directory with qualified tag `localhost/tyyoj-judge:latest`
podman build -f tyyoj-infra/podman/Containerfile.judge -t localhost/tyyoj-judge:latest .

# 3. Sync /var/problems (e.g. via rsync/NFS/read-only volume), then run:
# For same-host manual launch use `--network=host` + `TYYOJ_BRIDGE_HOST=127.0.0.1`;
# for remote nodes pass `--restart=unless-stopped` + `-e TYYOJ_BRIDGE_HOST=MAIN_SERVER_IP`.
podman run -d \
  --name tyyoj-judge-worker-2 \
  --restart=unless-stopped \
  --pull=never \
  --network=host \
  --cap-drop=ALL \
  --cap-add=SYS_PTRACE \
  --cap-add=SYS_ADMIN \
  --security-opt seccomp=unconfined \
  -e TYYOJ_ENV=production \
  -e TYYOJ_BRIDGE_HOST=127.0.0.1 \
  -e TYYOJ_BRIDGE_PORT=9999 \
  -e TYYOJ_JUDGE_NAME=worker-2 \
  -e TYYOJ_BRIDGE_AUTH_KEY=YOUR_BRIDGE_AUTH_KEY \
  -e TYYOJ_PROBLEMS_DIR=/var/problems \
  -v tyyoj_problems_data:/var/problems:ro \
  localhost/tyyoj-judge:latest
```

> **[!IMPORTANT]** Always pass `TYYOJ_ENV=production`, mount problem testdata read-only (`:ro,Z`), and restrict TCP bridge port `9999` strictly to trusted judge node IPs.

---

<a id="6-systemd-quadlets-backups-upgrades--troubleshooting"></a>

## 6. Systemd Quadlets, Backups, Upgrades & Troubleshooting

### Compose autostart

For the stack in section 3, follow the [systemd workflow for Compose](operations/auto-startup.md). After successful deployment, preview the unit before installing it.

```bash
cd "$TYYOJ_ROOT/tyyoj-infra"
./scripts/install_autostart.sh --user --mode prod --dry-run
```

### Automated Backups (`tyyoj-backup-prod` Container & `backup_prod.sh`)

Production Compose runs a dedicated, least-privilege backup daemon container (`tyyoj-backup-prod`, built from `tyyoj-infra/podman/Containerfile.backup`):
- **Security:** Runs `read_only: true` with `cap_drop: ALL` (+ `DAC_READ_SEARCH` only), mounts all six stateful volumes strictly read-only (`:ro,Z`), and mounts **zero `podman.sock`**.
- **Schedule & Retention:** Executes daily at **`03:00` (`TZ=Asia/Ho_Chi_Minh`, UTC+7)** and prunes backups older than `${TYYOJ_BACKUP_RETENTION_DAYS:-7}` days.
- **Destination:** Writes atomically to `${TYYOJ_BACKUP_HOST_DIR:-$HOME/backups/tyyoj}/<YYYYMMDD_HHMMSS>/` (mounted at `/backups`), 100% compatible with `restore_prod.sh --verify-only`.

```bash
# Trigger an immediate one-shot backup inside the running backup container
podman exec tyyoj-backup-prod /usr/local/bin/tyyoj-backup-now

# Or run the host-side backup script directly
umask 077
"$TYYOJ_ROOT/tyyoj-infra/scripts/backup_prod.sh"
```

Backups are stored in `~/backups/tyyoj/<YYYYMMDD_HHMMSS>/` (override via `TYYOJ_BACKUP_DIR`) and include:
- `tyyoj_db_*.dump` — PostgreSQL custom-format dump (`pg_dump -Fc`, compatible with `pg_restore`)
- `tyyoj_*.tar.zst` — `zstd`-compressed archives of all persistent Podman volumes (`pg_data`, `redis_data`, `problems_data`, `media_data`, `avatars_data`, `cloudflared_data`)
- `SHA256SUMS` — Integrity checksums for every archive
- Automatic 7-day retention pruning (configurable via `TYYOJ_BACKUP_RETENTION_DAYS`)

The script requires a running `tyyoj-postgres-prod` and all six volumes. It publishes a private directory only after all seven checksums pass. Check the timestamped directory printed by the script. Replace the example path and use PostgreSQL 17’s `pg_restore`. Expect seven matching files. Listing the dump checks its table of contents only. For rollback, preserve the volumes, rebuild the previous revisions in isolation and verify schema compatibility before switching traffic.

```bash
cd ~/backups/tyyoj/20260101_030000
sha256sum -c SHA256SUMS
pg_restore -l tyyoj_db_*.dump
zstd -tq ./*.tar.zst
```

From the same verified backup directory, rehearse the dump restore on a fresh PostgreSQL instance with networking disabled. Compare successful migrations, user count and verdicts with the source. The temporary container is removed on exit.

```bash
(
set -euo pipefail
name=tyyoj-check-dump-$$
export POSTGRES_PASSWORD="$(openssl rand -hex 32)"
podman run --name "$name" --network none -d --rm -e POSTGRES_USER=tyyoj -e POSTGRES_DB=tyyoj_restore -e POSTGRES_PASSWORD docker.io/library/postgres:17-alpine >/dev/null
trap 'podman stop "$name" >/dev/null' EXIT
for n in {1..40}; do
 if podman exec "$name" pg_isready -q -U tyyoj -h 127.0.0.1 -d tyyoj_restore; then break; fi
 sleep 1
done
podman exec -i "$name" pg_restore --exit-on-error -U tyyoj -d tyyoj_restore < tyyoj_db_*.dump
podman exec "$name" psql -U tyyoj -d tyyoj_restore -Atc 'select count(*) from _sqlx_migrations where success; select count(*) from users; select verdict,points from submissions order by id desc limit 5;'
)
```

### Restore from Backup (`restore_prod.sh`)
On a separate recovery host, deploy the stack with clean application volumes and a fresh Redis instance. Keep traffic and the tunnel offline. Use only a trusted backup. The rehearsal below checks seven files, restores the dump into an isolated PostgreSQL 17 container with networking disabled, imports all six archives into temporary volumes and tests the database switch. Allow enough disk for the database and the largest archive. The raw database and cache archives are live exports and may be inconsistent.

```bash
"$TYYOJ_ROOT/tyyoj-infra/scripts/restore_prod.sh" --verify-only ~/backups/tyyoj/20260101_030000
```

The following recovery command waits ten seconds, restores into a staging database with `pg_restore --exit-on-error` and checks the schema before stopping applications. It overlays problems, media, avatars and Cloudflared files. It does not remove extra files or import raw `pg_data` or `redis_data`. An import error can leave partial files. Keep traffic offline and retry on a clean target. The database switch retains the previous database as `tyyoj_before_*`. Compare the recovered data, review tunnel settings and repeat the checks in section 3 before routing traffic.

```bash
# WARNING: replaces the active database and overlays four application volumes
"$TYYOJ_ROOT/tyyoj-infra/scripts/restore_prod.sh" ~/backups/tyyoj/20260101_030000
```

### Schema & Consolidated Migration Policy

Fresh deployments initialize cleanly from a single consolidated migration (`001_initial_schema.sql`), seeding initial languages, chat channels, and owner credentials automatically. See [`.env.production`, Branding & SEO](site/env-branding-seo.md) for custom domain canonicalization and dynamic branding controls.

### Fast Rebuild Flags & Clean Reset

- `./deploy_prod_port7729.sh --fast --skip-migrate`: Reuses `node_modules` when `package-lock.json` is unchanged and skips SQLx `--migrate-only` / `--seed-only` for fast code/UI redeploys.
- `./scripts/reset_prod_clean.sh --yes-wipe-prod`: Stops and removes all `-prod` containers, the 6 named volumes, prod networks, and `$HOME/.cache/tyyoj/`.

### Upgrade during a maintenance window (Unified Source `update.sh`)

Run `./update.sh` from `tyyoj-src/` (or `./scripts/update_prod.sh` from `tyyoj-infra/scripts/`) after pulling your repositories manually — or pass `--pull-all` to fast-forward every repository automatically:

```bash
cd "$TYYOJ_ROOT"

# Option A: manual pull followed by unified update
for repo in tyyoj-src tyyoj-docs-src tyyoj-shared tyyoj-backend tyyoj-judge \
            tyyoj-realtime tyyoj-frontend tyyoj-media tyyoj-infra; do
  git -C "$repo" pull --ff-only
done
./tyyoj-src/update.sh

# Option B: pull all clean repos + merge new .env.production keys + backup + rebuild + deploy + prune
./tyyoj-src/update.sh --pull-all
```

What `update.sh` / `update_prod.sh` runs automatically:
1. Acquires the `O_CLOEXEC` maintenance lock cleanly.
2. Creates a timestamped `chmod 600` `.env.production.bak.*` snapshot when needed and **non-destructively appends** any new variables from `tyyoj-infra/.env.production.example` (never overwriting existing secrets or values).
3. Runs an on-demand pre-migration backup via `tyyoj-backup-prod` before applying migrations (skip with `--skip-backup`).
4. Runs `tyyoj-infra/scripts/deploy_prod_port7729.sh` and waits for `/api/v2/health`.
5. Prunes dangling Podman images via `podman image prune -f` once healthy (skip with `--no-prune`).

Supported flags: `--pull-all`, `--skip-backup`, `--skip-migrate`, `--fast`, `--no-prune`, `--compact`.

### Common Troubleshooting

| Symptom | Command | Likely Cause |
|---------|---------|--------------|
| Backend container exits | `podman logs tyyoj-backend-prod --tail 100` | Missing `.env.production` secret, wrong DB URL (`@postgres` vs `@localhost`), or migration error |
| Nginx `502 Bad Gateway` | `podman ps --filter name=tyyoj-` | `tyyoj-backend-prod`, `tyyoj-realtime-prod`, or `tyyoj-media-prod` not healthy |
| Postgres fails to start | `podman logs tyyoj-postgres-prod --tail 100` | Volume SELinux `:Z` label/permission mismatch or corrupt data dir |
| Redis OOM | `podman stats tyyoj-redis-prod` | Increase memory limit in `podman-compose.prod.yml` |
| Judge cannot connect | `podman logs tyyoj-judge-prod --tail 100` | Mismatched `TYYOJ_BRIDGE_AUTH_KEY`, missing `--network=host` for `127.0.0.1` bridge, or firewall blocking TCP `9999` |
| Judge Auto-Start fails | `podman image exists localhost/tyyoj-judge:latest` | `podman.socket` not mounted/enabled (`TYYOJ_PODMAN_SOCK`) or `localhost/tyyoj-judge:latest` image not built yet (click **Retry Auto-Start** after building/enabling socket) |
| Cloudflared UI cannot start | `podman logs tyyoj-backend-prod \| grep -i cloudflared` | `podman-remote` / `podman.sock` unavailable inside backend container (see Section 2 & Section 4 Path A) |

```bash
# Stream logs for all TYYOJ production containers
mkdir -p ~/logs
podman logs --follow $(podman ps --filter "name=tyyoj-" -q) 2>&1 | tee ~/logs/tyyoj-combined.log
```

---

*This document is part of the [Toi Yêu Yuri Online Judge](https://github.com/toiyeuyuriiiiionlinejudge) project documentation.*
*Vietnamese version: [Hướng dẫn Triển khai Production](vi/PRODUCTION_SETUP.md)*
