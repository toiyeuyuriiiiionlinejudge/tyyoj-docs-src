# Incident Response Runbook

This runbook documents triage, containment, eradication, and recovery procedures for `TYYOJ` operators during active security incidents.

## 1. Severity Triage & Contacts
- **Security Reporting Channels**:
  - `toiyeuyuriiiii+onlinejudge@gmail.com`
  - `nguyenminhkhoi.nmk.dev@gmail.com`
- **Target Response SLAs**: Acknowledge external vulnerability reports within **24 hours**; initiate critical containment within **1 hour**.

## 2. Active Abuse / Credential Stuffing / DDoS
1. **Inspect Live Edge & Application Logs**:
   ```bash
   sudo tail -n 200 /var/log/nginx/error.log /tmp/tyyoj-backend.log /tmp/tyyoj-realtime.log
   ```
2. **Inspect Redis Rate-Limit & Lockout Keys**:
   ```bash
   redis-cli --scan --pattern 'tyyoj:lock:*'
   redis-cli --scan --pattern 'tyyoj:rl:*' | head -n 50
   ```
3. **Emergency Session Invalidation**:
   If a user or admin token is suspected compromised, revoke tokens in PostgreSQL immediately:
   ```sql
   DELETE FROM user_tokens WHERE user_id = (SELECT id FROM users WHERE username = '<target_user>');
   ```
4. **Account Lockdown / Ban**:
   Use `/admin` (`Users & Roles`) or direct database update (`is_banned = TRUE`, `is_active = FALSE`) to terminate access immediately across backend and realtime layers.

## 3. Suspected Judge Compromise or Escape Attempt
1. **Block the Judge Node Immediately**:
   In `/admin` -> **Judges**, click **Block** on the affected judge daemon (`POST /api/v2/admin/judge/{name}/block`) or stop `tyyoj-judge`.
2. **Rotate Bridge & Camo Secrets**:
   Generate a new bridge authentication secret and `CAMO_KEY`, update environment configuration, and restart `tyyoj-backend`, `tyyoj-media`, and healthy `tyyoj-judge` workers.
3. **Audit Problem Testdata & Media Library**:
   Inspect recent writes in `audit_logs`, `media_files`, and `/var/problems/` timestamps:
   ```sql
   SELECT actor_id, action, target_type, target_id, details, created_at
   FROM audit_logs
   ORDER BY created_at DESC
   LIMIT 50;
   ```

## 4. Storage Exhaustion / Abandoned Chunk Cleanup
If `/tmp/tyyoj_uploads` grows unexpectedly due to abusive interrupted chunk uploads:
```sql
SELECT status, COUNT(*), COALESCE(SUM(total_size), 0) AS declared_bytes
FROM upload_sessions
GROUP BY status;
```
Expired sessions (`expires_at <= NOW()`) are automatically purged every 5 minutes by `purge_expired_upload_sessions`. To reclaim abandoned sessions immediately after fixing an attack source, remove old expired staging folders and mark rows expired in PostgreSQL.

## 5. Post-Incident Verification
Before lifting maintenance controls:
- Rotate affected credentials (`TYYOJ_DATABASE_URL`, bridge keys, admin tokens).
- Run unit tests (`cargo test`, `npm test`) and verify HTTP security headers, SSRF blocks, and Podman rootless container flags (`cap_drop`, `read_only`).
- Document root cause, timeline, and permanent regression tests in an internal postmortem.

## 6. Triaging User-Reported Errors via `error_id` (`/admin?tab=logs`)
1. **Look up the Incident by Reference ID**:
   Open `/admin?tab=logs` (strictly `owner` / `super_admin`) and search by `ERR-YYYYMMDD-XXXXXX` (`GET /api/v2/admin/logs?q=ERR-...`).
2. **Inspect Scrubbed Diagnostics & Affected User**:
   Expand the matching row to view `user_id`, `request_method`, `request_path`, `admin_detail`, and `diagnostics_json` (`step`, `exit_code`, redacted `stderr`/`stdout`, and `hint`).
3. **Verify Rootless Podman Socket for Cloudflared Incidents**:
   If `subsystem == "cloudflared"` reports socket connectivity failures inside `tyyoj-backend-prod`, verify the host user socket is active (`systemctl --user status podman.socket`) and readable inside the container (`podman exec tyyoj-backend-prod curl --unix-socket /run/podman/podman.sock -fsS http://d/_ping`).
4. **Verify Dedicated `tyyoj-ide-runner` & Judge `IE` Incidents (`subsystem == "ide"` or `"judge"`)**:
   Check `/api/health` (`ide_runner: "up"`, `online_judges >= 1`), verify `tyyoj-ide-runner-prod` container health and `tyyoj-ide-net` wiring, ensure no stale orphan `tyyoj-judge-tyyoj-judge-*` containers lack `/tmp` tmpfs or `TYYOJ_PROBLEMS_DIR`, and inspect redacted details in `/admin?tab=logs`.
5. **Mark Resolved & Prune**:
   Click **Mark resolved** once remediated (`POST /api/v2/admin/logs/{id}/resolve`) and periodically prune aged records (`DELETE /api/v2/admin/logs/prune?older_than_days=30`).
