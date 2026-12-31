-- CupidConnect Platform PostgreSQL Schema
-- Compatible with both PostgreSQL 15+ and embedded PGlite

CREATE SEQUENCE IF NOT EXISTS male_id_seq START 10001;
CREATE SEQUENCE IF NOT EXISTS female_id_seq START 10001;
CREATE SEQUENCE IF NOT EXISTS admin_id_seq START 1001;

-- 1. Core Users (Zero OTP, Zero Email Login)
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  public_id VARCHAR(20) UNIQUE NOT NULL,          -- e.g. M10001, F10001, A1001
  username VARCHAR(50) UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(16) NOT NULL CHECK (role IN ('male', 'female', 'admin')),
  full_name VARCHAR(120) NOT NULL,
  date_of_birth DATE NOT NULL,
  gender VARCHAR(12) NOT NULL CHECK (gender IN ('male', 'female')),
  city VARCHAR(80) NOT NULL,
  photo_url TEXT,
  bio TEXT DEFAULT '',
  security_question VARCHAR(200) NOT NULL,
  security_answer_hash TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'suspended', 'deleted')),
  face_login_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  face_template_json TEXT,
  wallet_balance NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  allow_calls BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Safe migrations for existing databases
ALTER TABLE users ADD COLUMN IF NOT EXISTS face_login_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS face_template_json TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS wallet_balance NUMERIC(12, 2) NOT NULL DEFAULT 0.00;
ALTER TABLE users ADD COLUMN IF NOT EXISTS allow_calls BOOLEAN NOT NULL DEFAULT TRUE;

-- 2. Female Host Profile & Verification Extension
CREATE TABLE IF NOT EXISTS female_profiles (
  user_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  category VARCHAR(24) NOT NULL DEFAULT 'young_adult' CHECK (category IN ('young_adult', 'mature')),
  languages VARCHAR(120) DEFAULT 'English, Hindi',
  interests VARCHAR(200) DEFAULT 'Conversations, Travel, Music',
  rate_per_minute NUMERIC(10, 2) NOT NULL DEFAULT 30.00,
  approval_status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  id_verified BOOLEAN NOT NULL DEFAULT FALSE,
  consent_accepted BOOLEAN NOT NULL DEFAULT FALSE,
  consent_accepted_at TIMESTAMPTZ,
  verification_note TEXT DEFAULT '',
  is_online BOOLEAN NOT NULL DEFAULT FALSE,
  payout_method VARCHAR(20) DEFAULT 'upi' CHECK (payout_method IN ('upi', 'bank')),
  upi_id VARCHAR(120) DEFAULT '',
  bank_account_name VARCHAR(120) DEFAULT '',
  bank_account_number VARCHAR(64) DEFAULT '',
  bank_ifsc VARCHAR(24) DEFAULT '',
  available_balance NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  total_earnings NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  total_connected_seconds INT NOT NULL DEFAULT 0,
  last_seen_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Subscription Plans (Admin-configurable; default ₹499 / 30 days / 145 hrs)
CREATE TABLE IF NOT EXISTS subscription_plans (
  id SERIAL PRIMARY KEY,
  code VARCHAR(40) UNIQUE NOT NULL,
  name VARCHAR(100) NOT NULL,
  tagline VARCHAR(180) DEFAULT '',
  price_inr NUMERIC(10, 2) NOT NULL,
  duration_days INT NOT NULL,
  included_hours NUMERIC(8, 2) NOT NULL,
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  features_json TEXT NOT NULL DEFAULT '[]',
  carryover_unused_hours BOOLEAN NOT NULL DEFAULT FALSE,
  display_order INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. User Subscriptions
CREATE TABLE IF NOT EXISTS subscriptions (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id INT NOT NULL REFERENCES subscription_plans(id),
  plan_name_snapshot VARCHAR(100) NOT NULL,
  price_paid_inr NUMERIC(10, 2) NOT NULL,
  total_seconds INT NOT NULL,
  remaining_seconds INT NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  auto_renew_consent BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'exhausted', 'refunded', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Payment Orders & Transactions (Razorpay-compatible + Sandbox)
CREATE TABLE IF NOT EXISTS payments (
  id SERIAL PRIMARY KEY,
  order_id VARCHAR(80) UNIQUE NOT NULL,
  gateway_payment_id VARCHAR(100),
  gateway_signature VARCHAR(160),
  provider VARCHAR(24) NOT NULL DEFAULT 'sandbox' CHECK (provider IN ('razorpay', 'sandbox')),
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id INT NOT NULL REFERENCES subscription_plans(id),
  subscription_id INT REFERENCES subscriptions(id),
  amount_inr NUMERIC(10, 2) NOT NULL,
  currency VARCHAR(8) NOT NULL DEFAULT 'INR',
  status VARCHAR(20) NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'paid', 'failed', 'refunded')),
  refund_id VARCHAR(80),
  refund_reason TEXT,
  metadata_json TEXT DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  verified_at TIMESTAMPTZ
);

-- 6. Call Sessions (Metadata only — never stores media)
CREATE TABLE IF NOT EXISTS call_sessions (
  id SERIAL PRIMARY KEY,
  call_uuid VARCHAR(64) UNIQUE NOT NULL,
  male_user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  female_user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subscription_id INT REFERENCES subscriptions(id),
  call_type VARCHAR(12) NOT NULL CHECK (call_type IN ('video', 'audio')),
  status VARCHAR(24) NOT NULL DEFAULT 'ringing'
    CHECK (status IN ('ringing', 'connecting', 'connected', 'completed', 'rejected', 'missed', 'cancelled', 'failed', 'insufficient_hours', 'insufficient_balance')),
  rate_per_minute_snapshot NUMERIC(10, 2) NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  connected_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  connected_seconds INT NOT NULL DEFAULT 0,
  billed_seconds INT NOT NULL DEFAULT 0,
  male_charged_inr NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  female_earned_inr NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  end_reason VARCHAR(60) DEFAULT '',
  disputed BOOLEAN NOT NULL DEFAULT FALSE,
  dispute_note TEXT DEFAULT '',
  dispute_status VARCHAR(20) DEFAULT 'none' CHECK (dispute_status IN ('none', 'open', 'resolved', 'dismissed'))
);

ALTER TABLE call_sessions ADD COLUMN IF NOT EXISTS male_charged_inr NUMERIC(12, 2) NOT NULL DEFAULT 0.00;

-- 6b. Wallet Top-up Transactions (Pay-per-minute ₹30/min calling balance)
CREATE TABLE IF NOT EXISTS wallet_transactions (
  id SERIAL PRIMARY KEY,
  order_id VARCHAR(80) UNIQUE NOT NULL,
  gateway_payment_id VARCHAR(100),
  gateway_signature VARCHAR(160),
  provider VARCHAR(24) NOT NULL DEFAULT 'sandbox' CHECK (provider IN ('razorpay', 'sandbox')),
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount_inr NUMERIC(12, 2) NOT NULL CHECK (amount_inr > 0),
  bonus_inr NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  total_credit_inr NUMERIC(12, 2) NOT NULL CHECK (total_credit_inr > 0),
  status VARCHAR(20) NOT NULL DEFAULT 'created' CHECK (status IN ('created', 'paid', 'failed', 'refunded')),
  payment_method VARCHAR(32) DEFAULT 'upi',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  verified_at TIMESTAMPTZ
);

-- 7. Transparent Financial Ledger (Immutable double-entry-inspired audit trail)
CREATE TABLE IF NOT EXISTS ledger_entries (
  id SERIAL PRIMARY KEY,
  entry_type VARCHAR(32) NOT NULL,
  user_id INT REFERENCES users(id) ON DELETE SET NULL,
  call_session_id INT REFERENCES call_sessions(id) ON DELETE SET NULL,
  payment_id INT REFERENCES payments(id) ON DELETE SET NULL,
  amount_inr NUMERIC(12, 2) NOT NULL,         -- positive = credit to subject, negative = debit
  direction VARCHAR(12) NOT NULL CHECK (direction IN ('credit', 'debit')),
  description TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Safe constraint migration so existing DBs accept wallet_topup & male_call_debit
DO $$
BEGIN
  ALTER TABLE ledger_entries DROP CONSTRAINT IF EXISTS ledger_entries_entry_type_check;
  ALTER TABLE ledger_entries ADD CONSTRAINT ledger_entries_entry_type_check CHECK (entry_type IN (
    'subscription_revenue',
    'subscription_refund',
    'wallet_topup',
    'male_call_debit',
    'host_call_earning',
    'withdrawal_request',
    'withdrawal_paid',
    'withdrawal_rejected_refund',
    'admin_adjustment'
  ));
  ALTER TABLE call_sessions DROP CONSTRAINT IF EXISTS call_sessions_status_check;
  ALTER TABLE call_sessions ADD CONSTRAINT call_sessions_status_check CHECK (
    status IN ('ringing', 'connecting', 'connected', 'completed', 'rejected', 'missed', 'cancelled', 'failed', 'insufficient_hours', 'insufficient_balance')
  );
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

-- 8. Female Host Withdrawal Requests
CREATE TABLE IF NOT EXISTS withdrawals (
  id SERIAL PRIMARY KEY,
  female_user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount_inr NUMERIC(12, 2) NOT NULL CHECK (amount_inr > 0),
  payout_method VARCHAR(20) NOT NULL CHECK (payout_method IN ('upi', 'bank')),
  payout_destination TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid', 'rejected')),
  admin_note TEXT DEFAULT '',
  transaction_ref VARCHAR(100) DEFAULT '',
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ,
  processed_by INT REFERENCES users(id) ON DELETE SET NULL
);

-- 9. Safety: Reports & Blocks
CREATE TABLE IF NOT EXISTS reports (
  id SERIAL PRIMARY KEY,
  reporter_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reported_user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  call_session_id INT REFERENCES call_sessions(id) ON DELETE SET NULL,
  reason VARCHAR(120) NOT NULL,
  details TEXT DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewing', 'resolved', 'dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS blocks (
  id SERIAL PRIMARY KEY,
  blocker_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(blocker_id, blocked_user_id)
);

-- 10. Platform Settings (Admin-editable global economics & compliance rules)
CREATE TABLE IF NOT EXISTS platform_settings (
  key VARCHAR(80) PRIMARY KEY,
  value TEXT NOT NULL,
  description TEXT DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_subs_user_status ON subscriptions(user_id, status);
CREATE INDEX IF NOT EXISTS idx_calls_male ON call_sessions(male_user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_calls_female ON call_sessions(female_user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_calls_status ON call_sessions(status);
CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wallet_tx_user ON wallet_transactions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_blocks_blocked ON blocks(blocked_user_id);
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status);
CREATE INDEX IF NOT EXISTS idx_ledger_created ON ledger_entries(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_withdrawals_status ON withdrawals(status);

-- 11. Enterprise Audit Logs (Immutable activity trail — never stores passwords/tokens/media)
CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  actor_user_id INT REFERENCES users(id) ON DELETE SET NULL,
  actor_role VARCHAR(20) NOT NULL DEFAULT 'system',
  action VARCHAR(80) NOT NULL,
  target_type VARCHAR(40) DEFAULT '',
  target_id VARCHAR(64) DEFAULT '',
  metadata_json TEXT DEFAULT '{}',
  ip_address VARCHAR(64) DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_logs(action);

-- 12. Device Push Tokens (FCM / APNs registration for minimized/closed app notifications)
CREATE TABLE IF NOT EXISTS push_tokens (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token TEXT UNIQUE NOT NULL,
  platform VARCHAR(20) NOT NULL DEFAULT 'android' CHECK (platform IN ('android', 'ios', 'web')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_push_tokens_user ON push_tokens(user_id);

-- 13. Active Multi-Device Sessions (Supports view, expiry & revoke other devices)
CREATE TABLE IF NOT EXISTS user_sessions (
  id SERIAL PRIMARY KEY,
  session_id VARCHAR(64) UNIQUE NOT NULL,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_label VARCHAR(120) DEFAULT 'Web / Mobile Device',
  ip_address VARCHAR(64) DEFAULT '',
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days');
CREATE INDEX IF NOT EXISTS idx_sessions_user ON user_sessions(user_id, revoked_at);

-- 14. Centralised User Notifications (Missed calls, profile, security, announcements, delivery status)
CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category VARCHAR(24) NOT NULL DEFAULT 'system'
    CHECK (category IN ('missed_call', 'call', 'profile', 'security', 'payout', 'system')),
  title VARCHAR(140) NOT NULL,
  body TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  push_status VARCHAR(24) NOT NULL DEFAULT 'in_app',
  push_attempted_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS push_status VARCHAR(24) NOT NULL DEFAULT 'in_app';
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS push_attempted_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_expires ON notifications(expires_at);
