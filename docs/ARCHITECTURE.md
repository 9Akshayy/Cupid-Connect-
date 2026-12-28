# Vela — Premium Adult Dating & Live Video Calling Subscription Platform

> Complete full-stack architecture, database design, billing engine, WebRTC signaling, security model, and sustainable unit-economics documentation.

---

## 1. Platform Overview

Vela is a role-based adult (18+) dating and private audio/video calling subscription platform comprising **three dedicated interfaces**:

1. **Male User Application** — Bottom nav: `Home`, `Discover`, `Subscription`, `Call History`, `My Profile`.
2. **Female Host Application** — Bottom nav: `Home`, `Incoming Calls`, `Earnings`, `Withdrawals`, `My Profile`.
3. **Super Admin Dashboard** — Sidebar nav: `Dashboard`, `Male Users`, `Female Users`, `Subscriptions`, `Live Calls`, `Earnings`, `Withdrawals`, `Reports`, `Settings`.

---

## 2. Core Technical Stack

| Layer | Implementation |
| --- | --- |
| **Backend API** | Node.js (ES Modules) + Express 4 + Zod validation + Helmet + CORS |
| **Database** | PostgreSQL 15+ (`pg` via `DATABASE_URL`), with automatic zero-config embedded PostgreSQL (`@electric-sql/pglite`) for instant local execution |
| **Real-time Signaling** | Authenticated WebSocket server (`ws`) at `/ws` for presence, incoming call rings, accept/reject/cancel, WebRTC SDP/ICE relay, and live 1-second billing heartbeats |
| **Video & Audio Calling** | WebRTC peer-to-peer media (full-screen remote video, local PiP, mic mute, camera toggle, front/rear camera switching, configurable STUN/TURN infrastructure) |
| **Payments** | Razorpay Orders REST API + HMAC-SHA256 server-side signature verification + webhook handler + refund endpoint (auto-uses HMAC-verified Sandbox mode when live keys are omitted) |
| **Frontend Web Apps** | React 18 + Vite + Tailwind CSS + Recharts (designed responsive mobile-first so Male/Female apps match React Native navigation exactly) |
| **Mobile Path (Android/iOS)** | All REST APIs, JWT auth, multipart uploads, and `/ws` WebRTC signaling protocol are client-agnostic and plug directly into React Native / Expo (`react-native-webrtc`, `react-native-razorpay`) |

---

## 3. Architecture Diagram

```mermaid
flowchart LR
  Male["Male App (M10001)"] -->|REST + JWT| API["Node.js Express API"]
  Female["Female Host App (F10001)"] -->|REST + JWT| API
  Admin["Super Admin Dashboard"] -->|REST + RBAC| API

  Male <-->|WS /ws Signaling & Ticks| WS["WebSocket Billing Engine"]
  Female <-->|WS /ws Signaling & Ticks| WS

  Male <-.->|WebRTC Encrypted P2P Media| Female
  API --> DB["PostgreSQL / PGlite"]
  WS --> DB
  API --> RZP["Razorpay Gateway (Live / Sandbox HMAC)"]
```

---

## 4. Zero-OTP / Zero-Email Auth & Recovery

- **Login**: Accepts strictly `User ID` (e.g. `M10001`, `F10001`) or `Username` + `Password`.
- **Registration**: Full Name, Username, Password, Confirm Password, Date of Birth (strict **18+** check on both client & server), Gender, City, Profile Photo upload, optional Female Host payout/consent details, and Recovery Q&A.
- **Auto Unique IDs**: Generated atomically via PostgreSQL sequences:
  - `male_id_seq` → `M10001`, `M10002`, ...
  - `female_id_seq` → `F10001`, `F10002`, ...
  - `admin_id_seq` → `A1001`, ...
- **Password Recovery**: Verified via `Username / ID` + `Date of Birth` + bcrypt-hashed `Security Answer` (zero OTP, zero email).

---

## 5. Automatic Subscription & Billing Engine

1. Male user clicks **Video Call** or **Audio Call** on any female profile.
2. Frontend calls `POST /api/calls/preflight` (and server re-validates on `call:initiate`).
3. If no active subscription exists (or it is `expired` / `exhausted`), the **Subscription Purchase Modal** pops up automatically, highlighting **₹499 / 30 days / 145 connected hours**.
4. Order created via `POST /api/subscriptions/create-order` → verified via `POST /api/subscriptions/verify-payment` with HMAC-SHA256 → atomically creates active subscription & immutable `subscription_revenue` ledger entry.
5. **Strict Connected-Only Billing**:
   - Unanswered, missed, cancelled, or rejected calls deduct **0 seconds** and accrue **₹0**.
   - Once the female host accepts, the server runs a 1-second authoritative ticker that checkpoints DB every 5 seconds, decrements `remaining_seconds`, calculates host earnings (`(seconds / 60) × rate_per_minute`), and pushes live `call:tick` events to both clients.
   - Reaching `00:00:00` automatically terminates the call and triggers the renewal prompt.
   - **No automatic renewal** unless explicitly opted in.

---

## 6. Critical Business Model & Unit Economics Warning

> **Important Financial Reality (surfaced live in the Super Admin Dashboard):**
>
> - Main Plan price: **₹499** for **145 connected hours** (8,700 minutes) = **₹0.0574 / minute** collected revenue.
> - Default female host earning rate: **₹30 / connected minute**.
> - Break-even usage per ₹499 subscriber = **16.63 minutes** (0.28 hours).
> - If one subscriber used all 145 hours at ₹30/min host payout, theoretical host liability would be **₹2,61,000** against **₹499** revenue.

### Recommended Production Controls (Configurable in Admin Settings)
1. **Per-minute Calling Wallet / Coin Top-ups** on top of the ₹499 discovery/membership pass (e.g., ₹499 membership unlocks platform access, bonus minutes, & discounted call bundles).
2. **Tiered Host Payout Pool** tied to verified net subscription revenue or revenue-share percentages.
3. **Fair-Usage Minute Caps** per plan with transparent real-time display.
4. **Live Admin Overrides**: Super Admin can edit plan prices, durations, included hours, and individual host `rate_per_minute` instantly from the dashboard.

---

## 7. Security, Privacy & Consent Guarantees

- `bcryptjs` password and recovery-answer hashing.
- Role-based access control (`male`, `female`, `admin`) enforced on every API route & WebSocket message.
- All female hosts require **informed consent**, **18+ verification**, and **admin approval** before appearing in discovery or going online.
- **No covert media access**: Admin `Live Calls` view strictly displays session metadata (participant IDs, type, status, duration, disputes). WebRTC streams remain encrypted peer-to-peer.
- Full **Report**, **Block**, **Dispute**, and **Self-Service Account Deletion** flows.
