# CupidConnect — Technical Architecture, API & Operations Guide

## 1. System Architecture
- **Frontend (`web/`)**: React 18 + Vite 6 + Tailwind CSS + Lucide icons, packaged into Android via Capacitor 8 (`web/android/`, `com.cupidconnect.app`). Core entry bundle lazy-loads `FemaleApp` and `AdminApp` so mobile Login & Male Home load fast (`~260 kB` JS, `~77 kB` gzip).
- **Backend (`server/`)**: Node.js 20+ ESM, Express 4 REST API, `ws` WebSocket signaling server at `/ws`, PostgreSQL driver (`pg.Pool` max `20` when `DATABASE_URL` is set) with embedded PGlite fallback for local development.
- **Service Separation**:
  - Auth & Identity: `server/src/routes/auth.js`, `server/src/middleware/auth.js`, `server/src/middleware/rateLimit.js`.
  - Profiles & Safety: `server/src/routes/profiles.js`.
  - Billing (Pay-per-minute Wallet + Membership Plans): `server/src/routes/wallet.js`, `server/src/routes/subscriptions.js`.
  - Real-Time Calling: `server/src/routes/calls.js`, `server/src/ws/signaling.js`.
  - Host Operations: `server/src/routes/female.js`.
  - Admin, Ledger & Diagnostics: `server/src/routes/admin.js`.
  - Push Notifications: `server/src/services/notifications.js`.
  - Observability & Audit: `server/src/utils/logger.js` (redacted JSON logs), `server/src/utils/audit.js` (immutable `audit_logs`).
  - Notifications & App Compatibility: `server/src/routes/notifications.js`, `GET /api/app/version`.

## 2. Database Schema (`server/src/db/schema.sql`)
16 relational PostgreSQL tables with foreign keys, CHECK constraints, unique constraints, and performance indexes:
1. `users` (`M10001+`, `F10001+`, `A1001+`, `wallet_balance`, `face_login_enabled`, `allow_calls`, `status`)
2. `female_profiles` (`approval_status`, `id_verified`, `consent_accepted`, `rate_per_minute`, `is_online`, payout fields)
3. `subscription_plans` (default `₹199 / 7d`, `₹499 / 30d / 145h`, `₹1,299 / 90d`)
4. `subscriptions` (active/expired/exhausted/refunded)
5. `payments` (subscription payment orders & HMAC signatures)
6. `wallet_transactions` (pay-per-minute ₹30/min recharge orders)
7. `call_sessions` (metadata only — never stores media; `ringing → connecting → connected → completed|rejected|missed|cancelled|failed`)
8. `ledger_entries` (immutable credit/debit audit trail)
9. `withdrawals` (`pending → approved → paid|rejected`)
10. `reports` (`open → reviewing → resolved|dismissed`)
11. `blocks` (mutual user blocking)
12. `platform_settings` (`call_rate_per_minute`, `min_withdrawal_inr`, `call_ring_timeout_seconds`, `min_supported_app_version`, `latest_app_version`, etc.)
13. `audit_logs` (security & admin action trail — zero passwords/tokens/media)
14. `push_tokens` (FCM/APNs/Web device token registry)
15. `user_sessions` (multi-device active session records with `revoked_at` and device label)
16. `notifications` (centralized inbox with category, `is_read`, and `expires_at`)

## 3. REST API Reference
- **Health & Version**: `GET /api/health` (service health, `dbMode`, `paymentMode`, `hasTurnRelay`, `pushConfigured`, `uptimeSec`, `memoryMb`, `perf` avg/p95 latency, `liveCalls`, `apiErrors`), `GET /api/app/version?clientVersion=` (soft/force compatibility check).
- **Auth & Sessions**: `POST /api/auth/register` (multipart photo), `POST /api/auth/login`, `POST /api/auth/forgot-password/lookup`, `POST /api/auth/forgot-password/reset`, `POST /api/auth/face/enroll`, `POST /api/auth/face/login`, `DELETE /api/auth/face`, `GET /api/auth/me`, `PUT /api/auth/profile`, `PUT /api/auth/privacy` (`allowCalls` callback pause toggle), `GET /api/auth/sessions`, `POST /api/auth/sessions/revoke-others`, `DELETE /api/auth/sessions/:sessionId`, `DELETE /api/auth/account`, `POST /api/auth/push-token`, `DELETE /api/auth/push-token`.
- **Notifications**: `GET /api/notifications`, `PUT /api/notifications/read-all`, `PUT /api/notifications/:id/read`.
- **Profiles & Safety**: `GET /api/profiles/female`, `POST /api/profiles/report`, `POST /api/profiles/block`, `GET /api/profiles/blocked`, `DELETE /api/profiles/block/:userId`.
- **Wallet & Subscriptions**: `GET /api/wallet/me`, `POST /api/wallet/create-order`, `POST /api/wallet/verify-payment` (atomic idempotency + timing-safe HMAC), `POST /api/wallet/mark-failed`, `GET /api/subscriptions/plans`, `GET /api/subscriptions/me`, `POST /api/subscriptions/create-order`, `POST /api/subscriptions/verify-payment` (atomic idempotency + timing-safe HMAC), `POST /api/subscriptions/mark-failed`, `POST /api/subscriptions/:id/cancel`, `POST /api/subscriptions/webhook` (timing-safe HMAC + `payment.failed` sync).
- **Calling**: `GET /api/calls/ice-config`, `POST /api/calls/preflight` (boy-to-girl & girl-to-boy callback), `GET /api/calls/history`, `POST /api/calls/:id/dispute`.
- **Female Host**: `GET /api/female/dashboard`, `PUT /api/female/availability`, `PUT /api/female/payout-details`, `GET /api/female/earnings`, `GET /api/female/withdrawals`, `POST /api/female/withdrawals`.
- **Super Admin**: `GET /api/admin/overview`, `GET /api/admin/users`, `PUT /api/admin/users/:id`, `POST /api/admin/females`, `PUT /api/admin/females/:id`, `GET/POST/PUT /api/admin/plans`, `GET /api/admin/subscriptions`, `POST /api/admin/payments/:id/refund`, `GET /api/admin/calls`, `PUT /api/admin/calls/:id/dispute`, `GET /api/admin/withdrawals`, `PUT /api/admin/withdrawals/:id`, `GET /api/admin/ledger`, `GET /api/admin/reports`, `PUT /api/admin/reports/:id`, `GET /api/admin/reports/export`, `GET /api/admin/audit-logs`, `GET /api/admin/metrics`, `GET/PUT /api/admin/settings`, `POST /api/admin/announcements`.

## 4. WebSocket Signaling (`/ws?token=<JWT>`)
- **Client → Server**: `ping`, `call:initiate`, `call:accept`, `call:reject`, `call:cancel`, `call:end`, `webrtc:offer`, `webrtc:answer`, `webrtc:ice-candidate`, `webrtc:connected`, `webrtc:failed`.
- **Server → Client**: `connected`, `pong`, `presence:update`, `notification:new`, `profile:updated`, `session:revoked`, `call:ringing`, `call:incoming`, `call:accepted`, `call:media_connected`, `call:tick`, `call:ended`, `call:handled_elsewhere`, `call:status_note`, `call:subscription_required`, `call:error`, `webrtc:offer`, `webrtc:answer`, `webrtc:ice-candidate`.
- **Security**: Signed short-lived per-call `callSessionToken` (`JWT`, `2h`) verified on accept & SDP/ICE relay; `initiatorId`/`receiverId` enforced; `initiatingUsers` lock blocks duplicate double-taps; pinned `maleWs`/`femaleWs` prevents multi-tab SDP collision.
- **Billing**: Server-authoritative ticker starts **only after** `webrtc:connected`; 5s DB checkpoint advances `flushedChargedInr` strictly after DB success; rejected, missed, cancelled, and failed calls charge `₹0`.

## 5. Production Deployment Environment Variables (`render.yaml`)
- Required: `NODE_ENV=production`, `SEED_DEMO_DATA=false`, `JWT_SECRET`, `INITIAL_ADMIN_PASSWORD`, `DATABASE_URL` (managed PostgreSQL), `CORS_ORIGIN`.
- Calling reliability: `STUN_URLS`, `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL`.
- Live payments: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`.
- Closed-app push: `FCM_SERVER_KEY` (plus `google-services.json` in `web/android/app/` for Firebase Android builds).

## 6. Release APK & Play Store AAB Build Procedure
```powershell
# 1. Build frontend pointing at your live HTTPS backend
$env:VITE_API_BASE_URL = "https://your-service.onrender.com"
npm --prefix web run build
cd web; npx cap sync android; cd ..

# 2. Build signed release APK & AAB (requires gitignored web/android/keystore.properties + .jks)
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$env:ANDROID_HOME = "C:\Users\Akshay\AppData\Local\Android\Sdk"
cd web\android
.\gradlew.bat clean assembleRelease bundleRelease --no-daemon

# 3. Verify signature
& "$env:ANDROID_HOME\build-tools\36.0.0\apksigner.bat" verify --print-certs app\build\outputs\apk\release\app-release.apk
```

## 7. Testing, Backup & Recovery
- Unit tests: `node --test server/test/unit.test.js`
- CI gate: `.github/workflows/ci.yml`
- Backup / Verify / Isolated Restore Drill:
  ```bash
  node scripts/backup-db.mjs
  node scripts/verify-backup.mjs
  node scripts/restore-db-verify.mjs
  ```
- Incident & rollback runbook: [incident-recovery.md](file:///d:/client%20Mumbai%20Dating%20app/scripts/incident-recovery.md).
- Known limitations: closed-app OS push requires Firebase `google-services.json` + `FCM_SERVER_KEY`; iOS build requires macOS/Xcode; Face Login uses a lightweight 8×8 luminance descriptor (upgrade to `BiometricPrompt` / liveness SDK for high-assurance biometrics); multi-instance WebSocket scaling beyond one Node process requires a Redis adapter.
