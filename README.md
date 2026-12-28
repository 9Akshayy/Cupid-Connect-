# Vela — Premium Dating & Live Video Calling Subscription Platform

Complete runnable full-stack implementation featuring **Male User App**, **Female Host App**, and **Super Admin Dashboard**, backed by **Node.js + Express + WebSocket + PostgreSQL (with zero-config embedded PGlite fallback)**.

## Quick Start (Local Development)

```bash
# 1. Install dependencies (if not already installed)
npm run install:all

# 2. Start Backend API + WebRTC Signaling Server (port 4000)
npm run dev:server

# 3. In a second terminal, start Frontend Web Apps (port 5173)
npm run dev:web
```

Open **http://localhost:5173** in your browser. To test a **live real-time video/audio call**, open two browser windows/tabs (e.g. one normal, one incognito):
- Tab 1: Login as **`arjun`** (`Pass@123`) — Male member with active ₹499 plan.
- Tab 2: Login as **`ananya`** (`Pass@123`) — Online Female host (`F10001`).
- Click **Video Call** or **Audio Call** on Ananya's card in Tab 1 → accept in Tab 2 → watch live timer, remaining subscription seconds, and live ₹30/min host earnings tick every second!

## Pre-Seeded Demo Accounts

| Role | Username / ID | Password | Status |
| --- | --- | --- | --- |
| Male (No active plan) | `rohan` (`M10001`) | `Pass@123` | Triggers automatic ₹499 subscription popup |
| Male (Active ₹499 plan) | `arjun` (`M10002`) | `Pass@123` | Active 144.5 hrs ready to call |
| Female Host (Approved, Online) | `ananya` (`F10001`) | `Pass@123` | ₹30/min, UPI configured |
| Female Host (Approved, Online) | `kavya` (`F10002`) | `Pass@123` | ₹30/min, UPI configured |
| Female Host (Mature, Online) | `meera` (`F10003`) | `Pass@123` | ₹30/min, ₹1,500 pending withdrawal |
| Female Host (Pending Approval) | `riya` (`F10005`) | `Pass@123` | Shows in Admin verification queue |
| Super Admin | `superadmin` (`A1001`) | `Admin@123` | Full platform & ledger control |

*(Security recovery answer for all demo accounts: `mumbai`)*

## Production Configuration (`server/.env`)

Copy `server/.env.example` to `server/.env`:
- Set `DATABASE_URL` to connect to PostgreSQL 15+ (automatically uses embedded PGlite if blank).
- Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` for live Razorpay payments (uses HMAC-SHA256 verified sandbox mode if blank).
- Set `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` for reliable NAT traversal on mobile networks.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the complete architecture, database design, billing engine, and sustainable unit-economics breakdown.
