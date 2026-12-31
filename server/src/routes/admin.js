import express from 'express';
import bcrypt from 'bcryptjs';
import { query, withTransaction, generatePublicId } from '../db/index.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { calculateAge, formatSeconds } from '../utils/helpers.js';
import { logAudit } from '../utils/audit.js';
import { isPushConfigured, createNotification, broadcastAnnouncement } from '../services/notifications.js';
import { config, hasTurnRelay } from '../config.js';
import { getDbMode } from '../db/index.js';

const router = express.Router();

router.use(authenticate, requireRole('admin'));

// GET /api/admin/overview — Complete stats + Unit Economics Sustainability Panel
router.get('/overview', async (_req, res) => {
  const counts = await query(`
    SELECT
      (SELECT COUNT(*)::int FROM users WHERE role = 'male' AND status != 'deleted') AS total_males,
      (SELECT COUNT(*)::int FROM users WHERE role = 'female' AND status != 'deleted') AS total_females,
      (SELECT COUNT(*)::int FROM female_profiles fp JOIN users u ON u.id = fp.user_id WHERE u.status != 'deleted' AND fp.is_online = TRUE) AS online_females,
      (SELECT COUNT(*)::int FROM female_profiles fp JOIN users u ON u.id = fp.user_id WHERE u.status != 'deleted' AND fp.is_online = FALSE) AS offline_females,
      (SELECT COUNT(*)::int FROM female_profiles fp JOIN users u ON u.id = fp.user_id WHERE u.status != 'deleted' AND fp.approval_status = 'pending') AS pending_approvals,
      (SELECT COUNT(*)::int FROM subscriptions WHERE status = 'active' AND expires_at > NOW() AND remaining_seconds > 0) AS active_subs,
      (SELECT COUNT(*)::int FROM subscriptions WHERE status IN ('expired', 'exhausted')) AS expired_subs,
      (SELECT COALESCE(SUM(amount_inr), 0) FROM payments WHERE status = 'paid') AS total_sub_revenue,
      (SELECT COALESCE(SUM(total_credit_inr), 0) FROM wallet_transactions WHERE status = 'paid') AS total_wallet_recharges,
      (SELECT COALESCE(SUM(male_charged_inr), 0) FROM call_sessions) AS total_male_call_charges,
      (SELECT COALESCE(SUM(amount_inr), 0) FROM payments WHERE status = 'refunded') AS total_refunds,
      (SELECT COUNT(*)::int FROM call_sessions WHERE status IN ('completed', 'connected')) AS total_connected_calls,
      (SELECT COUNT(*)::int FROM call_sessions WHERE status = 'connected') AS live_calls_now,
      (SELECT COALESCE(SUM(connected_seconds), 0)::int FROM call_sessions) AS total_connected_seconds,
      (SELECT COALESCE(SUM(female_earned_inr), 0) FROM call_sessions) AS total_female_earnings,
      (SELECT COALESCE(SUM(amount_inr), 0) FROM withdrawals WHERE status = 'pending') AS pending_withdrawals,
      (SELECT COALESCE(SUM(amount_inr), 0) FROM withdrawals WHERE status = 'paid') AS paid_withdrawals,
      (SELECT COUNT(*)::int FROM reports WHERE status = 'open') AS open_reports
  `);
  const c = counts.rows[0];

  const featuredPlan = (
    await query('SELECT price_inr, included_hours FROM subscription_plans WHERE is_featured = TRUE ORDER BY id ASC LIMIT 1')
  ).rows[0] || { price_inr: 499, included_hours: 145 };

  const defaultRateRes = await query("SELECT value FROM platform_settings WHERE key = 'default_female_rate_per_minute'");
  const defaultRate = Number(defaultRateRes.rows[0]?.value || 30);

  const subRevenue = Number(c.total_sub_revenue);
  const walletRecharges = Number(c.total_wallet_recharges || 0);
  const maleCallCharges = Number(c.total_male_call_charges || 0);
  const femaleEarnings = Number(c.total_female_earnings);
  const netPlatformRevenue = Number((subRevenue + walletRecharges - femaleEarnings - Number(c.total_refunds)).toFixed(2));

  const featuredPrice = Number(featuredPlan.price_inr);
  const featuredHours = Number(featuredPlan.included_hours);
  const maxTheoreticalLiabilityPerPlan = featuredHours * 60 * defaultRate;
  const breakEvenMinutes = defaultRate > 0 ? Number((featuredPrice / defaultRate).toFixed(1)) : 0;

  // Recent 7-day trend for charts (includes both subscriptions & wallet recharges)
  const trendRes = await query(`
    SELECT
      TO_CHAR(d, 'Mon DD') AS label,
      COALESCE((SELECT SUM(amount_inr) FROM payments WHERE status = 'paid' AND DATE(verified_at) = d), 0)
        + COALESCE((SELECT SUM(total_credit_inr) FROM wallet_transactions WHERE status = 'paid' AND DATE(verified_at) = d), 0) AS revenue,
      COALESCE((SELECT SUM(female_earned_inr) FROM call_sessions WHERE DATE(started_at) = d), 0) AS payouts,
      COALESCE((SELECT SUM(connected_seconds)/60.0 FROM call_sessions WHERE DATE(started_at) = d), 0) AS minutes
    FROM generate_series(CURRENT_DATE - 6, CURRENT_DATE, '1 day'::interval) AS d
    ORDER BY d ASC
  `);

  res.json({
    stats: {
      totalMales: c.total_males,
      totalFemales: c.total_females,
      onlineFemales: c.online_females,
      offlineFemales: c.offline_females,
      pendingApprovals: c.pending_approvals,
      activeSubscriptions: c.active_subs,
      expiredSubscriptions: c.expired_subs,
      totalSubscriptionRevenue: subRevenue,
      totalWalletRecharges: Number(c.total_wallet_recharges || 0),
      totalMaleCallCharges: Number(c.total_male_call_charges || 0),
      totalRefunds: Number(c.total_refunds),
      totalConnectedCalls: c.total_connected_calls,
      liveCallsNow: c.live_calls_now,
      totalConversationHours: Number((c.total_connected_seconds / 3600).toFixed(2)),
      totalFemaleEarnings: femaleEarnings,
      pendingWithdrawals: Number(c.pending_withdrawals),
      paidWithdrawals: Number(c.paid_withdrawals),
      platformRevenue: netPlatformRevenue,
      openReports: c.open_reports,
    },
    unitEconomics: {
      featuredPriceInr: featuredPrice,
      featuredIncludedHours: featuredHours,
      defaultHostRatePerMin: defaultRate,
      revenuePerIncludedMinute: Number((featuredPrice / (featuredHours * 60)).toFixed(4)),
      maxTheoreticalLiabilityPerPlan,
      breakEvenMinutesPerSubscriber: breakEvenMinutes,
      warning:
        `Pay-per-minute billing ACTIVE at ₹${defaultRate}/min: Male callers pay ₹${defaultRate}/min directly from their Call Wallet (0 deficit per connected call). Subscription plans remain separate optional passes.`,
    },
    trend: trendRes.rows.map((r) => ({
      label: r.label,
      revenue: Number(r.revenue),
      payouts: Number(r.payouts),
      minutes: Number(Number(r.minutes).toFixed(1)),
    })),
  });
});

// GET /api/admin/users?role=male|female&search=
router.get('/users', async (req, res) => {
  const { role, search } = req.query;
  const params = [];
  let sql = `
    SELECT u.id, u.public_id, u.username, u.role, u.full_name, u.date_of_birth, u.gender,
           u.city, u.photo_url, u.bio, u.status, u.wallet_balance, u.created_at,
           fp.category, fp.languages, fp.rate_per_minute, fp.approval_status, fp.id_verified,
           fp.consent_accepted, fp.is_online, fp.available_balance, fp.total_earnings, fp.total_connected_seconds,
           fp.upi_id, fp.payout_method,
           (SELECT s.status FROM subscriptions s WHERE s.user_id = u.id ORDER BY s.created_at DESC LIMIT 1) AS sub_status,
           (SELECT s.remaining_seconds FROM subscriptions s WHERE s.user_id = u.id AND s.status = 'active' AND s.expires_at > NOW() ORDER BY s.expires_at DESC LIMIT 1) AS remaining_seconds,
           (SELECT s.expires_at FROM subscriptions s WHERE s.user_id = u.id AND s.status = 'active' AND s.expires_at > NOW() ORDER BY s.expires_at DESC LIMIT 1) AS sub_expires_at
    FROM users u
    LEFT JOIN female_profiles fp ON fp.user_id = u.id
    WHERE u.status != 'deleted'
  `;

  if (role === 'male' || role === 'female') {
    params.push(role);
    sql += ` AND u.role = $${params.length}`;
  } else {
    sql += ` AND u.role IN ('male', 'female')`;
  }

  if (search && String(search).trim()) {
    params.push(`%${String(search).trim().toLowerCase()}%`);
    sql += ` AND (LOWER(u.public_id) LIKE $${params.length} OR LOWER(u.username) LIKE $${params.length} OR LOWER(u.full_name) LIKE $${params.length} OR LOWER(u.city) LIKE $${params.length})`;
  }

  sql += ` ORDER BY u.created_at DESC`;
  const result = await query(sql, params);

  res.json({
    users: result.rows.map((r) => ({
      ...r,
      age: calculateAge(r.date_of_birth),
      rate_per_minute: r.rate_per_minute !== null ? Number(r.rate_per_minute) : null,
      available_balance: r.available_balance !== null ? Number(r.available_balance) : null,
      total_earnings: r.total_earnings !== null ? Number(r.total_earnings) : null,
      wallet_balance: r.wallet_balance !== null ? Number(r.wallet_balance) : 0,
      remaining_formatted: r.remaining_seconds ? formatSeconds(r.remaining_seconds) : null,
    })),
  });
});

// PUT /api/admin/users/:id — Edit, activate, deactivate, suspend user
router.put('/users/:id', async (req, res) => {
  const userId = Number(req.params.id);
  const { fullName, city, bio, status } = req.body || {};
  await query(
    `UPDATE users
     SET full_name = COALESCE($1, full_name),
         city = COALESCE($2, city),
         bio = COALESCE($3, bio),
         status = COALESCE($4, status),
         updated_at = NOW()
     WHERE id = $5 AND role != 'admin'`,
    [fullName, city, bio, status, userId]
  );
  if (status === 'suspended' || status === 'inactive') {
    await query('UPDATE female_profiles SET is_online = FALSE WHERE user_id = $1', [userId]);
    req.app.get('broadcastPresence')?.(userId, false);
  }
  logAudit({ actorUserId: req.user.id, actorRole: 'admin', action: 'admin.user_status_change', targetType: 'user', targetId: userId, metadata: { status, city }, req });
  res.json({ message: 'User updated successfully' });
});

// POST /api/admin/females — Admin creates female host profile WITH documented consent
router.post('/females', async (req, res) => {
  try {
    const {
      fullName,
      username,
      password,
      dateOfBirth,
      city,
      bio,
      category,
      languages,
      ratePerMinute,
      upiId,
      photoUrl,
      consentAccepted,
    } = req.body || {};

    if (!consentAccepted) {
      return res.status(400).json({ error: 'Informed consent confirmation is mandatory to onboard a female host.' });
    }
    if (!fullName || !username || !password || !dateOfBirth || !city) {
      return res.status(400).json({ error: 'All required host fields must be completed' });
    }
    if (calculateAge(dateOfBirth) < 18) {
      return res.status(400).json({ error: 'All hosts must be verified adults aged 18+.' });
    }

    const exists = await query('SELECT id FROM users WHERE LOWER(username) = LOWER($1)', [username]);
    if (exists.rows.length > 0) {
      return res.status(409).json({ error: 'Username already exists' });
    }

    const hash = await bcrypt.hash(password, 10);
    const ansHash = await bcrypt.hash('mumbai', 10);

    const created = await withTransaction(async (client) => {
      const publicId = await generatePublicId('female');
      const uRes = await client.query(
        `INSERT INTO users (public_id, username, password_hash, role, full_name, date_of_birth, gender, city, photo_url, bio, security_question, security_answer_hash, status)
         VALUES ($1, $2, $3, 'female', $4, $5, 'female', $6, $7, $8, 'What is your favorite city?', $9, 'active')
         RETURNING id, public_id, full_name`,
        [publicId, username.toLowerCase(), hash, fullName, dateOfBirth, city, photoUrl || '/avatars/female_2.jpg', bio || '', ansHash]
      );
      await client.query(
        `INSERT INTO female_profiles
         (user_id, category, languages, rate_per_minute, approval_status, id_verified, consent_accepted, consent_accepted_at, is_online, payout_method, upi_id)
         VALUES ($1, $2, $3, $4, 'approved', TRUE, TRUE, NOW(), FALSE, 'upi', $5)`,
        [uRes.rows[0].id, category || 'young_adult', languages || 'English, Hindi', Number(ratePerMinute || 30), upiId || '']
      );
      return uRes.rows[0];
    });

    res.status(201).json({ message: `Host ${created.full_name} (${created.public_id}) created with consent record.`, host: created });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not create host' });
  }
});

// PUT /api/admin/females/:id — Approve, reject, verify ID, change rate, toggle availability
router.put('/females/:id', async (req, res) => {
  const userId = Number(req.params.id);
  const { approvalStatus, idVerified, ratePerMinute, isOnline, verificationNote, category } = req.body || {};

  await query(
    `UPDATE female_profiles
     SET approval_status = COALESCE($1, approval_status),
         id_verified = COALESCE($2, id_verified),
         rate_per_minute = COALESCE($3, rate_per_minute),
         is_online = COALESCE($4, is_online),
         verification_note = COALESCE($5, verification_note),
         category = COALESCE($6, category),
         updated_at = NOW()
     WHERE user_id = $7`,
    [
      approvalStatus ?? null,
      idVerified !== undefined ? Boolean(idVerified) : null,
      ratePerMinute !== undefined ? Number(ratePerMinute) : null,
      isOnline !== undefined ? Boolean(isOnline) : null,
      verificationNote ?? null,
      category ?? null,
      userId,
    ]
  );

  if (isOnline !== undefined) {
    req.app.get('broadcastPresence')?.(userId, Boolean(isOnline));
  }
  if (approvalStatus === 'approved') {
    createNotification({
      userId,
      category: 'profile',
      title: 'Host Profile Approved!',
      body: 'Your identity has been verified. You can now toggle Online and accept paid live calls.',
    });
  } else if (approvalStatus === 'rejected') {
    createNotification({
      userId,
      category: 'profile',
      title: 'Verification Needs Attention',
      body: 'Your host application was not approved. Contact support for details.',
    });
  }
  logAudit({ actorUserId: req.user.id, actorRole: 'admin', action: 'admin.female_updated', targetType: 'female_host', targetId: userId, metadata: { approvalStatus, idVerified, ratePerMinute, isOnline }, req });
  res.json({ message: 'Female host profile updated' });
});

// Subscription Plans Management
router.get('/plans', async (_req, res) => {
  const result = await query('SELECT * FROM subscription_plans ORDER BY display_order ASC, id ASC');
  res.json({
    plans: result.rows.map((p) => ({
      ...p,
      price_inr: Number(p.price_inr),
      included_hours: Number(p.included_hours),
      features: JSON.parse(p.features_json || '[]'),
    })),
  });
});

router.post('/plans', async (req, res) => {
  const { code, name, tagline, priceInr, durationDays, includedHours, isFeatured, features, carryoverUnusedHours } = req.body || {};
  if (!name || !priceInr || !durationDays || !includedHours) {
    return res.status(400).json({ error: 'Name, price, duration days, and included hours are required' });
  }
  const safeCode = (code || name).toLowerCase().replace(/[^a-z0-9]+/g, '_') + '_' + Date.now().toString(36).slice(-3);
  const result = await query(
    `INSERT INTO subscription_plans
     (code, name, tagline, price_inr, duration_days, included_hours, is_featured, is_active, features_json, carryover_unused_hours, display_order)
     VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, $8, $9, 10)
     RETURNING *`,
    [
      safeCode,
      name,
      tagline || '',
      Number(priceInr),
      Number(durationDays),
      Number(includedHours),
      Boolean(isFeatured),
      JSON.stringify(Array.isArray(features) ? features : ['Private Video & Audio Calling']),
      Boolean(carryoverUnusedHours),
    ]
  );
  res.status(201).json({ plan: result.rows[0], message: 'Subscription package created' });
});

router.put('/plans/:id', async (req, res) => {
  const planId = Number(req.params.id);
  const { name, tagline, priceInr, durationDays, includedHours, isFeatured, isActive, features, carryoverUnusedHours } = req.body || {};
  await query(
    `UPDATE subscription_plans
     SET name = COALESCE($1, name),
         tagline = COALESCE($2, tagline),
         price_inr = COALESCE($3, price_inr),
         duration_days = COALESCE($4, duration_days),
         included_hours = COALESCE($5, included_hours),
         is_featured = COALESCE($6, is_featured),
         is_active = COALESCE($7, is_active),
         features_json = COALESCE($8, features_json),
         carryover_unused_hours = COALESCE($9, carryover_unused_hours),
         updated_at = NOW()
     WHERE id = $10`,
    [
      name ?? null,
      tagline ?? null,
      priceInr !== undefined ? Number(priceInr) : null,
      durationDays !== undefined ? Number(durationDays) : null,
      includedHours !== undefined ? Number(includedHours) : null,
      isFeatured !== undefined ? Boolean(isFeatured) : null,
      isActive !== undefined ? Boolean(isActive) : null,
      features ? JSON.stringify(features) : null,
      carryoverUnusedHours !== undefined ? Boolean(carryoverUnusedHours) : null,
      planId,
    ]
  );
  res.json({ message: 'Subscription plan updated immediately' });
});

// Subscriptions & Payments List + Refunds
router.get('/subscriptions', async (_req, res) => {
  const subs = await query(`
    SELECT s.*, u.public_id, u.full_name, u.username,
           p.id AS payment_id, p.order_id, p.gateway_payment_id, p.provider, p.status AS payment_status
    FROM subscriptions s
    JOIN users u ON u.id = s.user_id
    LEFT JOIN payments p ON p.subscription_id = s.id
    ORDER BY s.created_at DESC
    LIMIT 100
  `);
  res.json({
    subscriptions: subs.rows.map((s) => ({
      ...s,
      price_paid_inr: Number(s.price_paid_inr),
      remaining_formatted: formatSeconds(s.remaining_seconds),
      remaining_hours: Number((s.remaining_seconds / 3600).toFixed(2)),
    })),
  });
});

router.post('/payments/:paymentId/refund', async (req, res) => {
  try {
    const paymentId = Number(req.params.paymentId);
    const reason = String(req.body.reason || 'Admin initiated refund').trim();

    await withTransaction(async (client) => {
      const pRes = await client.query('SELECT * FROM payments WHERE id = $1', [paymentId]);
      const p = pRes.rows[0];
      if (!p || p.status !== 'paid') {
        throw new Error('Only paid transactions can be refunded');
      }
      const refundId = `rfnd_${Date.now()}`;
      await client.query(
        `UPDATE payments SET status = 'refunded', refund_id = $1, refund_reason = $2 WHERE id = $3`,
        [refundId, reason, p.id]
      );
      if (p.subscription_id) {
        await client.query(`UPDATE subscriptions SET status = 'refunded', remaining_seconds = 0, updated_at = NOW() WHERE id = $1`, [
          p.subscription_id,
        ]);
      }
      await client.query(
        `INSERT INTO ledger_entries (entry_type, user_id, payment_id, amount_inr, direction, description)
         VALUES ('subscription_refund', $1, $2, $3, 'debit', $4)`,
        [p.user_id, p.id, p.amount_inr, `Refund ${refundId}: ${reason}`]
      );
    });

    res.json({ message: 'Payment refunded and subscription revoked.' });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Calls Monitor (STRICTLY METADATA ONLY — NO COVERT ACCESS TO VIDEO/AUDIO)
router.get('/calls', async (_req, res) => {
  const result = await query(`
    SELECT c.id, c.call_uuid, c.call_type, c.status, c.rate_per_minute_snapshot,
           c.started_at, c.connected_at, c.ended_at, c.connected_seconds, c.billed_seconds,
           c.male_charged_inr, c.female_earned_inr, c.end_reason, c.disputed, c.dispute_note, c.dispute_status,
           mu.public_id AS male_public_id, mu.full_name AS male_name,
           fu.public_id AS female_public_id, fu.full_name AS female_name
    FROM call_sessions c
    JOIN users mu ON mu.id = c.male_user_id
    JOIN users fu ON fu.id = c.female_user_id
    ORDER BY (c.status = 'connected') DESC, c.started_at DESC
    LIMIT 150
  `);
  res.json({
    privacyNotice: 'Admin view exposes call session metadata and billing duration only. Private audio/video streams are end-to-end encrypted and inaccessible.',
    calls: result.rows.map((c) => ({
      ...c,
      duration_formatted: formatSeconds(c.connected_seconds),
      rate_per_minute_snapshot: Number(c.rate_per_minute_snapshot),
      male_charged_inr: Number(c.male_charged_inr || 0),
      female_earned_inr: Number(c.female_earned_inr),
    })),
  });
});

router.put('/calls/:id/dispute', async (req, res) => {
  const callId = Number(req.params.id);
  const allowed = ['open', 'resolved', 'dismissed'];
  const disputeStatus = allowed.includes(req.body?.disputeStatus) ? req.body.disputeStatus : 'resolved';
  const upd = await query('UPDATE call_sessions SET dispute_status = $1 WHERE id = $2 RETURNING id', [disputeStatus, callId]);
  if (!upd.rows[0]) return res.status(404).json({ error: 'Call session not found' });
  logAudit({ actorUserId: req.user.id, actorRole: req.user.role, action: 'admin.dispute_updated', targetType: 'call', targetId: callId, metadata: { disputeStatus }, req });
  res.json({ message: 'Dispute status updated' });
});

// Withdrawals Management
router.get('/withdrawals', async (_req, res) => {
  const result = await query(`
    SELECT w.*, u.public_id, u.full_name, u.city
    FROM withdrawals w
    JOIN users u ON u.id = w.female_user_id
    ORDER BY (w.status = 'pending') DESC, w.requested_at DESC
  `);
  res.json({
    withdrawals: result.rows.map((w) => ({ ...w, amount_inr: Number(w.amount_inr) })),
  });
});

router.put('/withdrawals/:id', async (req, res) => {
  try {
    const wid = Number(req.params.id);
    const { action, transactionRef, adminNote } = req.body || {}; // action: approve | pay | reject

    await withTransaction(async (client) => {
      const wRes = await client.query('SELECT * FROM withdrawals WHERE id = $1', [wid]);
      const w = wRes.rows[0];
      if (!w) throw new Error('Withdrawal not found');
      if (w.status === 'paid' || w.status === 'rejected') {
        throw new Error('This withdrawal has already been finalized');
      }

      if (action === 'reject') {
        await client.query(
          `UPDATE withdrawals SET status = 'rejected', admin_note = $1, processed_at = NOW(), processed_by = $2 WHERE id = $3`,
          [adminNote || 'Rejected by admin', req.user.id, wid]
        );
        // Refund back to female host available balance
        await client.query(
          'UPDATE female_profiles SET available_balance = available_balance + $1, updated_at = NOW() WHERE user_id = $2',
          [w.amount_inr, w.female_user_id]
        );
        await client.query(
          `INSERT INTO ledger_entries (entry_type, user_id, amount_inr, direction, description)
           VALUES ('withdrawal_rejected_refund', $1, $2, 'credit', $3)`,
          [w.female_user_id, w.amount_inr, `Withdrawal #${wid} rejected — balance restored`]
        );
      } else if (action === 'pay') {
        await client.query(
          `UPDATE withdrawals SET status = 'paid', transaction_ref = $1, admin_note = $2, processed_at = NOW(), processed_by = $3 WHERE id = $4`,
          [transactionRef || `UTR${Date.now()}`, adminNote || 'Paid', req.user.id, wid]
        );
        await client.query(
          `INSERT INTO ledger_entries (entry_type, user_id, amount_inr, direction, description)
           VALUES ('withdrawal_paid', $1, $2, 'debit', $3)`,
          [w.female_user_id, w.amount_inr, `Payout #${wid} settled (Ref: ${transactionRef || 'UTR'})`]
        );
      } else {
        await client.query(
          `UPDATE withdrawals SET status = 'approved', admin_note = $1, processed_by = $2 WHERE id = $3`,
          [adminNote || 'Approved for payout', req.user.id, wid]
        );
      }
    });

    logAudit({ actorUserId: req.user.id, actorRole: req.user.role, action: `admin.withdrawal_${action}`, targetType: 'withdrawal', targetId: wid, metadata: { transactionRef: transactionRef || '' }, req });
    res.json({ message: `Withdrawal #${wid} updated (${action})` });
    try {
      const wRow = await query('SELECT female_user_id, amount_inr FROM withdrawals WHERE id = $1', [wid]);
      if (wRow.rows[0]) {
        createNotification({
          userId: wRow.rows[0].female_user_id,
          category: 'payout',
          title: `Withdrawal ${action === 'pay' ? 'Paid' : action === 'reject' ? 'Rejected' : 'Approved'}`,
          body: `Your withdrawal request #${wid} (₹${Number(wRow.rows[0].amount_inr).toFixed(0)}) was ${action === 'pay' ? 'paid out' : action === 'reject' ? 'rejected and refunded to your balance' : 'approved for payout'}.`,
        });
      }
    } catch {}
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Financial Ledger & Reports + CSV Export
router.get('/ledger', async (_req, res) => {
  const result = await query(`
    SELECT l.*, u.public_id, u.full_name
    FROM ledger_entries l
    LEFT JOIN users u ON u.id = l.user_id
    ORDER BY l.created_at DESC
    LIMIT 200
  `);
  res.json({
    entries: result.rows.map((e) => ({ ...e, amount_inr: Number(e.amount_inr) })),
  });
});

router.get('/reports/export', async (_req, res) => {
  const result = await query(`
    SELECT l.id, l.entry_type, l.direction, l.amount_inr, l.description, l.created_at, u.public_id, u.full_name
    FROM ledger_entries l
    LEFT JOIN users u ON u.id = l.user_id
    ORDER BY l.created_at DESC
  `);
  const header = 'ID,Timestamp,Type,Direction,AmountINR,UserID,UserName,Description\n';
  const rows = result.rows
    .map((r) =>
      [
        r.id,
        new Date(r.created_at).toISOString(),
        r.entry_type,
        r.direction,
        Number(r.amount_inr).toFixed(2),
        r.public_id || '',
        `"${(r.full_name || '').replace(/"/g, '""')}"`,
        `"${(r.description || '').replace(/"/g, '""')}"`,
      ].join(',')
    )
    .join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="cupidconnect-financial-ledger.csv"');
  res.send(header + rows);
});

// Safety Reports
router.get('/reports', async (_req, res) => {
  const result = await query(`
    SELECT r.*, u1.public_id AS reporter_public_id, u1.full_name AS reporter_name,
           u2.public_id AS reported_public_id, u2.full_name AS reported_name
    FROM reports r
    JOIN users u1 ON u1.id = r.reporter_id
    JOIN users u2 ON u2.id = r.reported_user_id
    ORDER BY r.created_at DESC
  `);
  res.json({ reports: result.rows });
});

router.put('/reports/:id', async (req, res) => {
  const allowed = ['open', 'reviewing', 'resolved', 'dismissed'];
  const status = allowed.includes(req.body?.status) ? req.body.status : 'resolved';
  const upd = await query('UPDATE reports SET status = $1 WHERE id = $2 RETURNING id', [status, Number(req.params.id)]);
  if (!upd.rows[0]) return res.status(404).json({ error: 'Report not found' });
  logAudit({ actorUserId: req.user.id, actorRole: req.user.role, action: 'admin.report_updated', targetType: 'report', targetId: req.params.id, metadata: { status }, req });
  res.json({ message: `Report marked ${status}` });
});

// Operational Monitoring & Reliability Diagnostics (Admin only — zero private media/PII)
router.get('/metrics', async (req, res) => {
  const mem = process.memoryUsage();
  const callMetrics = req.app.get('getCallMetrics')?.() || {};
  res.json({
    env: config.nodeEnv,
    dbMode: getDbMode(),
    paymentMode: config.isRazorpayLive ? 'razorpay_live' : 'sandbox_hmac_verified',
    hasTurnRelay: hasTurnRelay(),
    pushConfigured: isPushConfigured(),
    uptimeSec: Math.round(process.uptime()),
    memoryMb: {
      rss: Math.round((mem.rss / (1024 * 1024)) * 10) / 10,
      heapUsed: Math.round((mem.heapUsed / (1024 * 1024)) * 10) / 10,
    },
    connectedSockets: req.app.get('getConnectedSocketCount')?.() || 0,
    liveCalls: req.app.get('getLiveCallCount')?.() || 0,
    apiErrors: req.app.get('getApiErrorCount')?.() || 0,
    perf: req.app.get('getPerfMetrics')?.() || {},
    calls: callMetrics,
  });
});

// Audit Logs (Admin only — security & operational accountability)
router.get('/audit-logs', async (_req, res) => {
  const result = await query(`
    SELECT a.id, a.actor_role, a.action, a.target_type, a.target_id, a.metadata_json, a.ip_address, a.created_at,
           u.public_id AS actor_public_id, u.full_name AS actor_name
    FROM audit_logs a
    LEFT JOIN users u ON u.id = a.actor_user_id
    ORDER BY a.created_at DESC
    LIMIT 150
  `);
  res.json({ logs: result.rows });
});

// Platform Settings
router.get('/settings', async (_req, res) => {
  const result = await query('SELECT * FROM platform_settings ORDER BY key ASC');
  res.json({ settings: result.rows });
});

router.put('/settings', async (req, res) => {
  const updates = req.body.settings || {};
  for (const [key, value] of Object.entries(updates)) {
    await query(
      `UPDATE platform_settings SET value = $1, updated_at = NOW() WHERE key = $2`,
      [String(value), key]
    );
  }
  logAudit({ actorUserId: req.user.id, actorRole: req.user.role, action: 'admin.settings_updated', targetType: 'settings', targetId: Object.keys(updates).join(',').slice(0, 60), req });
  res.json({ message: 'Platform settings saved successfully' });
});

// POST /api/admin/announcements — Broadcast system announcement to active users
router.post('/announcements', async (req, res) => {
  const title = String(req.body?.title || '').trim();
  const body = String(req.body?.body || '').trim();
  const targetRole = ['all', 'male', 'female'].includes(req.body?.targetRole) ? req.body.targetRole : 'all';
  if (!title || title.length < 3 || !body || body.length < 5) {
    return res.status(400).json({ error: 'Announcement title and message are required.' });
  }
  const delivered = await broadcastAnnouncement({ title, body, targetRole });
  logAudit({ actorUserId: req.user.id, actorRole: req.user.role, action: 'admin.announcement_sent', targetType: 'announcement', targetId: targetRole, metadata: { delivered, title: title.slice(0, 60) }, req });
  res.status(201).json({ delivered, message: `Announcement sent to ${delivered} active user(s).` });
});

export default router;
