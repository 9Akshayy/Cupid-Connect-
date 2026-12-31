# CupidConnect — Incident & Disaster Recovery Runbook

## 1. Health & Alert Monitoring
- Poll `GET /api/health` every 60s via uptime monitor (e.g., UptimeRobot / Better Stack / Render Health Check).
- Key alert thresholds:
  - HTTP non-200 or latency > 2000 ms for 2 consecutive checks.
  - `hasTurnRelay: false` in production (calls across Jio/Airtel/Vi 4G/5G NAT may fail).
  - `apiErrors` or `callsFailed` spiking > 10% of `callsAttempted`.
  - `memoryMb > 450` on a 512 MB Render instance.
- Admin diagnostics dashboard: **Super Admin → Settings → System & Call Diagnostics** (`GET /api/admin/metrics`).

## 2. Database Backup & Verification
Run nightly via cron/Render Cron Job (when using external `DATABASE_URL` or stopping local PGlite):
```bash
node scripts/backup-db.mjs
node scripts/verify-backup.mjs
```
For production managed PostgreSQL, also enable automated daily snapshots and point-in-time recovery (PITR) in your DB provider (Render Postgres / Supabase / Neon).

## 3. Server Crash / Interrupted Call Recovery
On startup, `server/src/index.js` automatically executes `recoverOrphanedCalls()`:
- Any `call_sessions` stuck in `ringing` or `connecting` are marked `failed` (`end_reason = 'server_restart'`, `₹0` charged).
- Any `call_sessions` stuck in `connected` are finalized safely as `completed` (`end_reason = 'server_restart'`), preserving checkpointed wallet deductions without double-charging.

## 4. Credential Compromise / Secret Rotation
1. Rotate `JWT_SECRET` in Render Env Vars (invalidates all existing user tokens immediately).
2. Rotate `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` and `TURN_CREDENTIAL`.
3. Change `superadmin` password immediately and review `GET /api/admin/audit-logs`.

## 5. Rollback Procedure
1. In Render → **Deploys**, click **Rollback** on the last healthy deploy SHA.
2. Verify `GET /api/health` returns `ok: true`.
3. Smoke-test login, discovery, wallet balance, and a 2-peer WebRTC call.
