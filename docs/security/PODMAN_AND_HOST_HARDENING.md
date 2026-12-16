# Podman & Host Hardening Guide

`TYYOJ` strictly mandates rootless **Podman** container orchestration (`podman-compose` / systemd Quadlets) across ingress, platform services, ephemeral Live IDE sandboxes, and `tyyoj-cloudflared`.

## 1. Ephemeral Sandbox & Cloudflared Hardening

The backend forwards `POST /api/v2/ide/run` over HTTP to the dedicated `tyyoj-ide-runner:8090` service using `IDE_RUNNER_SECRET`. Production Compose specifies the internal `tyyoj-ide-net` network, the `ide` user (UID 10001), a read-only root, tmpfs for `/work` and `/tmp`, `cap_drop: [ALL]`, `no-new-privileges`, 128 PIDs, 2 CPUs and 1024 MiB. Check the effective container limits on the deployment host.

Similarly, `tyyoj-backend` provisions `tyyoj-cloudflared` with `--cap-drop=ALL`, `--security-opt=no-new-privileges`, `--read-only`, `--restart=unless-stopped`, and read-only `:ro` config volume mapping pointing only at `http://tyyoj-nginx:7729`.

## 2. Host & Socket Permissions
- **Rootless Podman**. Use the `tyyoj-stack` user service for Compose. Restrict socket access to the trusted backend for judge and tunnel management.
- **Production volumes**. In the backend, `tyyoj_problems_data` mounts at `/var/problems`, `tyyoj_media_data` at `/var/lib/tyyoj/media`, `tyyoj_avatars_data` at `/var/lib/tyyoj/media/avatars` and `tyyoj_cloudflared_data` at `/var/lib/tyyoj/cloudflared`. The judge reads `/var/problems` through a read-only mount. Let Podman manage these volumes.
- **Temp Staging Cleanup**: `/tmp/tyyoj_uploads` stores staged chunks prior to SHA-256 verification and is swept every 300 seconds.

## 3. Production Secrets & Environment Separation
Always override development defaults and keep `TYYOJ_ENV=production` cleanly isolated from `test` environments:
- `TYYOJ_DATABASE_URL`: Strong credentials over loopback or internal `tyyoj-net` / `tyyoj-net-prod`. Automated test suites must target `tyyoj_test`, never `tyyoj`.
- `TYYOJ_REDIS_URL`: Dedicated loopback/internal Redis (`7.4`), keeping production on DB `0` and isolated tests on DB `1`.
- `TYYOJ_SESSION_SECRET`, `IDE_RUNNER_SECRET`, `TYYOJ_BRIDGE_AUTH_KEY`, `CAMO_KEY`, `TYYOJ_INTERNAL_BROADCAST_SECRET`, `TYYOJ_CLOUDFLARED_ENCRYPTION_KEY`: Generate high-entropy 64+ character hex secrets per deployment (`openssl rand -hex 32`).
