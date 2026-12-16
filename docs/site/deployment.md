# Podman Orchestration (:7729), Development & Test Isolation

> For a 019 upgrade, first follow [Problem identity, URLs and contest access](/site/problem-identity.md).

TYYOJ mandates rootless **Podman** orchestration across production deployments, ephemeral Live IDE sandboxes, managed `cloudflared` tunnels, and test environments — with **zero Docker dependencies**.

> For step-by-step production server setup (sizing, secrets, reverse proxy TLS, remote judges, and backups), see the [Production Setup Guide](../PRODUCTION_SETUP.md).

---

## 1. Exposed Port `7729` Ingress

All platform web traffic is served behind a single unified HTTP entrypoint on **Port `7729`**:

| Environment | Ingress URL | Compose / Script | Database | Redis DB |
|---|---|---|---|---|
| Production (Podman) | `http://localhost:7729/` | `podman/podman-compose.prod.yml` / `scripts/deploy_prod_port7729.sh` | `tyyoj` | `0` |
| Local Live Dev | `http://localhost:7729/` | `scripts/deploy_port7729.sh` | `tyyoj` | `0` |
| Unit Tests | `http://127.0.0.1:17729/` | `cargo test` & `npm test` | `tyyoj_test` | `1` |

> **Source vs. Product:** This source-build deployment guide targets `tyyoj-infra` + `tyyoj-src`. For prebuilt Rust GHCR Product installs, follow `tyyoj-docs` and `tyyoj`.

---

## 2. Production Deployment via Podman Compose

Follow the [production guide](../PRODUCTION_SETUP.md) as the deployment user. Create `.env.production` once. The script checks configuration, builds the frontend, prepares networks and volumes, then migrates and seeds before starting ingress. Running `podman-compose up` directly omits the script's bootstrap steps.

### Container Highlights
- **`nginx` (`tyyoj-nginx-prod`)**: Exposes `127.0.0.1:7729:7729`, preserves `$http_host`, enforces strict CSP (`script-src 'self'`), serves static `/static/`, `/docs/`, `/logo.webp`, and caches math SVG + Camo assets.
- **`tyyoj-backend-prod`**: Connects to internal PostgreSQL (`tyyoj_pg_data`) and Redis (`tyyoj_redis_data`), mounts persistent `tyyoj_problems_data:/var/problems`, `tyyoj_media_data:/var/lib/tyyoj/media`, `tyyoj_avatars_data:/var/lib/tyyoj/media/avatars`, and `tyyoj_cloudflared_data:/var/lib/tyyoj/cloudflared`. Runs with `TYYOJ_ENV=production`.
- **`tyyoj-ide-runner-prod`**: Dedicated unprivileged HTTP Live IDE sandbox (`port 8090`) on internal-only `tyyoj-ide-net` (`internal: true`, `cap_drop: [ALL]`, `no-new-privileges: true`, `/work` `tmpfs`), authenticated via `IDE_RUNNER_SECRET` with zero outbound network access.
- **`tyyoj-judge-prod`**: Runs isolated compilation/execution with POSIX `rlimit`/`prlimit`, process-group isolation, `/proc/<pid>/status` memory polling, `wait4` telemetry, and `problems_data:/var/problems:ro,Z` shared testcase storage.
- `tyyoj-realtime-prod` and `tyyoj-media-prod` run Node.js. `tyyoj-docs-prod` serves static files with Nginx. Ingress serves `/docs/` from the read-only `tyyoj-docs/docs` mount.

---

## 3. Systemd and Compose

Use the [tyyoj-stack service](../operations/auto-startup.md) in `prod` mode after the first deployment. Standalone Quadlets lack the IDE runner and share ports with Compose. Run one orchestrator per host.

---

## 4. Strict Production Data Isolation for Tests

Automated verification suites **never** run against production data or `/var/*` production directories:

1. **Multi-layer Safety Guards :**
   - Immediately aborts with exit code `1` if `TYYOJ_ENV=production` or `NODE_ENV=production`.
   - Immediately aborts if `TYYOJ_DATABASE_URL` / `DATABASE_URL` names any database other than `tyyoj_test`.
   - Probes `GET $TYYOJ_BASE_URL/api/health` and aborts if `environment == "production"`.
   - `tyyoj-backend` itself refuses startup if `TYYOJ_ENV=test` while `TYYOJ_DATABASE_URL` targets `/tyyoj`.
2. **Ephemeral Test Harness (`scripts/run_isolated_tests.sh`):**
   - Drops and recreates clean database `tyyoj_test`, flushes Redis DB `1` (`redis-cli -n 1 FLUSHDB`), allocates temporary directories under `/tmp/tyyoj_test_*`, binds isolated unprivileged Nginx on `:17729` (backend `:18000`, bridge `:19999`, realtime `:13000`, media `:18081`, test tunnel container `tyyoj-cloudflared-test`), executes all verification suites, and removes all ephemeral processes/databases/files on exit.
   - Podman full-container test stack is provided in isolated compose resources (`pg_test_data`, `redis_test_data`, `problems_test_data`, `media_test_data`, `cloudflared_test_data`).

---

## 5. Prepare a dedicated test host on Debian 13 x86-64

Use clean checkouts of all nine repositories, Node.js 24.24.0 and rootless Podman per sections 2–3 of the [production guide](../PRODUCTION_SETUP.md). Point `TYYOJ_ROOT` at the test checkout in a fresh Bash session. Keep `.env.production` out of the test shell. Use dedicated local PostgreSQL and Redis services. The default harness drops and recreates `tyyoj_test` and flushes Redis DB 1. Check ports and data before running it. The migration suite creates additional temporary `tyyoj_mig_*` databases on the test cluster. The Cloudflared check reads public URLs on 7729 including the homepage, docs, logo, health and problem list.

Install the following packages on the fresh test host. The harness invokes `/usr/local/bin/nginx` directly. Create the symlink only if that path is free. PostgreSQL needs a role that can create databases. At both prompts, enter the test-only `PGPASSWORD` value in your isolated dev environment. Restrict this account to the isolated host.

```bash
sudo apt-get install -y rustup build-essential pkg-config libssl-dev \
  postgresql-17 redis-server nginx webp fp-compiler default-jdk-headless firefox-esr
if [[ ! -e /usr/local/bin/nginx ]]; then sudo ln -s /usr/sbin/nginx /usr/local/bin/nginx; fi
sudo systemctl start postgresql redis-server
sudo -u postgres createuser --createdb --pwprompt tyyoj
redis-cli -n 1 DBSIZE

export RUSTUP_HOME="$TYYOJ_ROOT/.tools/rustup"
export CARGO_HOME="$TYYOJ_ROOT/.tools/cargo"
export RUSTUP_TOOLCHAIN=1.100.0
rustup toolchain install 1.100.0 --profile minimal --component clippy --no-self-update
cd "$TYYOJ_ROOT"
for repo in tyyoj-frontend tyyoj-realtime tyyoj-media; do
  (cd "$repo" && npm ci --include=dev)
done
```

Suite 0b verifies pure-git repository hygiene across all 9 repositories (confirming no tracked `.env*`, database artifacts, personal host paths, or untracked internal scratch files).

Suites 26, 29 and 42 use the judge image built from the same source revisions. On a dedicated machine, first deploy the fresh stack on port 7729 with sample data only. Keep real user data off this host. Pull the Cloudflared image as the same Podman user before testing to avoid an API timeout during a cold pull. Check the test shell environment. Leave `NODE_ENV=production` unset.

```bash
podman image exists localhost/tyyoj-judge:latest
podman pull docker.io/cloudflare/cloudflared:latest
```

Run `deploy_prod_port7729.sh` and unit tests in sequence. Both use `flock` (from `util-linux`) on `~/.cache/tyyoj/podman-maintenance.lock` for the same account, even across checkouts. Exit code `75` means the other command must finish before you retry. Leave the lock file in place. Avoid manual image builds or pulls into the same Podman store during testing.

If suite 26 times out during key rotation or judge removal, compare container replacement timestamps in `podman events` with the client’s 20-second timeout. After the harness exits, check `podman ps -a` for a leftover test judge. Stop and remove only the specific test container identified in the log. Keep the original timeout for the rerun.

The harness checks PostgreSQL and Redis before resetting test data. If either is unavailable it requests startup through systemd and stops on failure. Verify the dedicated cluster on 5432 and Redis on 6379 first. Stop if any check fails or `tyyoj_test` already exists. Preserve existing data.

```bash
set -euo pipefail
systemctl is-active postgresql redis-server
pg_lsclusters
pg_isready -h 127.0.0.1 -p 5432
test "$(redis-cli ping)" = PONG
test "$(redis-cli -n 1 DBSIZE)" -eq 0
test -z "$(ss -H -lnt '( sport = :17729 )')"
existing_db=$(sudo -u postgres psql -p 5432 -Atc "SELECT datname FROM pg_database WHERE datname = 'tyyoj_test'")
test -z "$existing_db"
```

Run from the test workspace when Redis DB 1 is empty, port `17729` is free and there is no `tyyoj_test` database to preserve.

```bash
cd "$TYYOJ_ROOT"
export TYYOJ_ENV=test TYYOJ_BASE_URL=http://127.0.0.1:17729 TYYOJ_REDIS_DB=1
export TYYOJ_REDIS_URL=redis://127.0.0.1:6379/1 REDIS_URL=redis://127.0.0.1:6379/1
```

Use `./scripts/deploy_port7729.sh` in `tyyoj-infra` on a separate development host. Read [production backup and restore](../PRODUCTION_SETUP.md) before maintenance. Restore replaces data.

> **Upgrading Existing Databases (`001..018`):** Run `./scripts/rebaseline_sqlx_migrations.sh --yes` after backing up and before deploying the consolidated backend. See [Production Setup Guide — Rebaseline Legacy Databases](../PRODUCTION_SETUP.md#rebaseline-legacy-databases).
