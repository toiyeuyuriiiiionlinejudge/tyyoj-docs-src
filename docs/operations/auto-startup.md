# Full-System Auto-Startup & Reboot Recovery

This guide explains how to configure **Toi Yêu Yuri Online Judge (`TYYOJ`)** to start automatically and reliably after any host reboot or power recovery using `systemd` and rootless Podman.

---

## 1. Architecture & Boot Order

Both deployment topologies (hardened Podman production via `podman/podman-compose.prod.yml` and host/hybrid development via `deploy_port7729.sh`) are orchestrated in strict dependency order by the parameterized `tyyoj-infra/systemd/tyyoj-stack.service.in` template (rendered to `~/.config/systemd/user/tyyoj-stack.service` or `/etc/systemd/system/tyyoj-stack.service`) and `tyyoj-infra/scripts/stack_autostart.sh`:

```text
1. Host Network & Podman Socket Readiness (`network-online.target` / `podman.socket`)
         │
         ▼
2. Data Layer (`postgresql` + `redis` — verified with `pg_isready` & `redis-cli ping`)
         │
         ▼
3. Core Services (`tyyoj-ide-runner` :8090 -> `tyyoj-backend` :8000 / bridge :9999 -> `tyyoj-realtime` :3000, `tyyoj-media` :8081, `tyyoj-docs`, `tyyoj-judge`)
         │
         ▼
4. Unified Ingress (`tyyoj-nginx` on Port 7729 — verified via `curl -fsS http://127.0.0.1:7729/api/health`)
         │
         ▼
5. Optional Tunnel (`tyyoj-cloudflared` — started ONLY when `cloudflared_config.enabled = true`, attached to `tyyoj-nginx`'s Podman network with `--restart=unless-stopped`)
```

Key reliability parameters built into `tyyoj-stack.service`:
- `Restart=on-failure` and `RestartSec=5s` for transient startup retries.
- `TimeoutStartSec=180` to accommodate slow cold-boot disk/database recovery.
- `stack_autostart.sh` checks `/api/health` on the configured HTTP address before startup completes.
- `TimeoutStopSec=330` allows ordered shutdown. The tunnel and Nginx stop first, then the judge, backend and other applications, followed by Redis and PostgreSQL. Each application has up to 30 seconds to finish. Schedule maintenance after long jobs complete.

---

## 2. Quick Setup (`install_autostart.sh`)

### Rootless `systemd --user` + Linger (Recommended Default)

Allows rootless Podman containers and host services to boot automatically at power-on without waiting for an interactive login session. All scripts auto-detect the workspace root (`$TYYOJ_ROOT`) dynamically from their directory layout, and also accept explicit overrides via `TYYOJ_ROOT=/opt/tyyoj` or `--root-dir <path>`:

For production, use the deployment account and `TYYOJ_ROOT` from the [installation guide](../PRODUCTION_SETUP.md). Confirm the initial deployment is healthy, the firewall policy is in place and no other installation owns this unit or its drop-in. The installer generates a separate PATH. Add the drop-in below to use the same Compose 1.6.0 in the service. Schedule a maintenance window because first startup can recreate containers.

```bash
cd "$TYYOJ_ROOT/tyyoj-infra"
./scripts/install_autostart.sh --user --mode prod --dry-run
./scripts/install_autostart.sh --user --mode prod
dropin="$HOME/.config/systemd/user/tyyoj-stack.service.d"
mkdir -p "$dropin"
printf '[Service]\nEnvironment="PATH=%s/.tools/compose/bin:/usr/local/bin:/usr/bin:/bin"\n' "$TYYOJ_ROOT" > "$dropin/compose.conf"
systemctl --user daemon-reload
systemd-analyze --user verify tyyoj-stack.service
systemctl --user start tyyoj-stack.service
```

### System-Wide Installation (`--system`)

Installs `/etc/systemd/system/tyyoj-stack.service` (`WantedBy=multi-user.target`, waiting explicitly on `network-online.target`, `postgresql.service`, and `redis-server.service`):

```bash
cd "$TYYOJ_ROOT/tyyoj-infra"
sudo ./scripts/install_autostart.sh --system
# Or with an explicit workspace path:
sudo ./scripts/install_autostart.sh --system --root-dir /opt/tyyoj
```

---

## 3. Verification & Operational Commands

Run the unified health and auto-startup inspector anytime:

```bash
"$TYYOJ_ROOT/tyyoj-infra/scripts/check_autostart_status.sh"
```

Direct `systemd` inspection commands (user mode; omit `--user` for `--system`):

```bash
systemctl --user status tyyoj-stack.service
systemctl --user is-enabled tyyoj-stack.service
loginctl show-user "$USER" -p Linger
journalctl --user -u tyyoj-stack.service -n 100 --no-pager
```

Simulate a full service restart without rebooting:

```bash
systemctl --user restart tyyoj-stack.service
curl -fsS http://127.0.0.1:7729/api/health
```

---

## 4. Reboot Safety: Bootstrap Lock & Persistent Volumes

- **One-Time `.env` Bootstrap Lock**: Once `misc_config.initial_owner_bootstrapped = 'true'` is recorded in PostgreSQL (or an owner user exists), reboot startups **never** re-run `--seed-only` or reset credentials from `.env` / `.env.production`.
- **Zero Data Wipe**: `stack_autostart.sh start` reuses existing volumes (`tyyoj_pg_data`, `tyyoj_redis_data`, `tyyoj_problems_data`, `tyyoj_media_data`, `tyyoj_avatars_data`, `tyyoj_cloudflared_data`) via `--no-build` and `ExecStop` never runs `podman volume rm` or `down -v`.

---

## 5. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Stack does not start after reboot until SSH login | User lingering disabled (`Linger=no`) | Run `sudo loginctl enable-linger "$USER"` and re-check with `check_autostart_status.sh` |
| `tyyoj-cloudflared` cannot reach `tyyoj-nginx:7729` | Tunnel container attached to stale Podman network | Re-run `systemctl --user restart tyyoj-stack.service` or re-save Tunnel in **Admin -> Cloudflared** |
| Port `7729` already in use during startup | Unmanaged host Nginx holding `:7729` | Identify the listener (`ss -lnt '( sport = :7729 )'`) before starting systemd unit |
| Startup times out on cold reboot | Database recovery took longer than normal | Inspect `journalctl --user -u tyyoj-stack.service -n 100 --no-pager` and verify DB volume health |

---

## 6. Clean Removal (`uninstall_autostart.sh`)

Remove auto-startup registration without stopping active services or deleting any database/Podman volumes:

```bash
"$TYYOJ_ROOT/tyyoj-infra/scripts/uninstall_autostart.sh" --user
```

Pass `--stop` if you also want to stop `tyyoj-stack.service` cleanly (persistent volumes remain untouched):

```bash
"$TYYOJ_ROOT/tyyoj-infra/scripts/uninstall_autostart.sh" --user --stop
```

If you created the dedicated `compose.conf` in section 2, remove it after uninstalling the service and reload the configuration.

```bash
rm "$HOME/.config/systemd/user/tyyoj-stack.service.d/compose.conf"
systemctl --user daemon-reload
```
