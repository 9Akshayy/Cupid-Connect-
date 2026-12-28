import express from 'express';
import { query, withTransaction } from '../db/index.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { getSetting } from '../utils/helpers.js';

const router = express.Router();

router.use(authenticate, requireRole('female'));

// GET /api/female/dashboard — Earnings, calls, balance, availability
router.get('/dashboard', async (req, res) => {
  const uid = req.user.id;
  const fpRes = await query('SELECT * FROM female_profiles WHERE user_id = $1', [uid]);
  const fp = fpRes.rows[0];

  const statsRes = await query(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'completed')::int AS completed_calls,
       COUNT(*) FILTER (WHERE status = 'missed' OR status = 'rejected')::int AS missed_or_rejected,
       COALESCE(SUM(connected_seconds), 0)::int AS total_connected_seconds,
       COALESCE(SUM(female_earned_inr) FILTER (WHERE started_at >= DATE_TRUNC('day', NOW())), 0) AS daily_earnings,
       COALESCE(SUM(female_earned_inr) FILTER (WHERE started_at >= DATE_TRUNC('month', NOW())), 0) AS monthly_earnings
     FROM call_sessions
     WHERE female_user_id = $1`,
    [uid]
  );

  const pendingWd = await query(
    `SELECT COALESCE(SUM(amount_inr), 0) AS pending_total
     FROM withdrawals
     WHERE female_user_id = $1 AND status IN ('pending', 'approved')`,
    [uid]
  );

  const minWithdrawal = Number(await getSetting('min_withdrawal_inr', '500', query));
  const stats = statsRes.rows[0];

  res.json({
    profile: {
      category: fp.category,
      languages: fp.languages,
      interests: fp.interests,
      ratePerMinute: Number(fp.rate_per_minute),
      approvalStatus: fp.approval_status,
      idVerified: fp.id_verified,
      consentAccepted: fp.consent_accepted,
      isOnline: fp.is_online,
      payoutMethod: fp.payout_method,
      upiId: fp.upi_id,
      bankAccountName: fp.bank_account_name,
      bankAccountNumber: fp.bank_account_number,
      bankIfsc: fp.bank_ifsc,
      availableBalance: Number(fp.available_balance),
      totalEarnings: Number(fp.total_earnings),
      totalConnectedSeconds: Number(fp.total_connected_seconds),
    },
    stats: {
      completedCalls: stats.completed_calls,
      missedOrRejected: stats.missed_or_rejected,
      totalConnectedMinutes: Number((stats.total_connected_seconds / 60).toFixed(2)),
      dailyEarnings: Number(stats.daily_earnings),
      monthlyEarnings: Number(stats.monthly_earnings),
      totalEarnings: Number(fp.total_earnings),
      availableBalance: Number(fp.available_balance),
      pendingWithdrawals: Number(pendingWd.rows[0].pending_total),
      minWithdrawalInr: minWithdrawal,
    },
  });
});

// PUT /api/female/availability — Host controls online/offline toggle freely
router.put('/availability', async (req, res) => {
  const isOnline = Boolean(req.body.isOnline);
  const fpRes = await query('SELECT approval_status, id_verified FROM female_profiles WHERE user_id = $1', [req.user.id]);
  const fp = fpRes.rows[0];

  if (isOnline && (fp.approval_status !== 'approved' || !fp.id_verified)) {
    return res.status(403).json({
      error: 'Your profile must be identity-verified and approved by the Admin before going online.',
    });
  }

  await query(
    `UPDATE female_profiles SET is_online = $1, last_seen_at = NOW(), updated_at = NOW() WHERE user_id = $2`,
    [isOnline, req.user.id]
  );

  // Notify WebSocket presence listeners if attached
  req.app.get('broadcastPresence')?.(req.user.id, isOnline);

  res.json({ isOnline, message: isOnline ? 'You are now Online and ready to accept calls' : 'You are now Offline' });
});

// PUT /api/female/payout-details
router.put('/payout-details', async (req, res) => {
  const { payoutMethod, upiId, bankAccountName, bankAccountNumber, bankIfsc, languages, interests, category } = req.body || {};
  await query(
    `UPDATE female_profiles
     SET payout_method = COALESCE($1, payout_method),
         upi_id = COALESCE($2, upi_id),
         bank_account_name = COALESCE($3, bank_account_name),
         bank_account_number = COALESCE($4, bank_account_number),
         bank_ifsc = COALESCE($5, bank_ifsc),
         languages = COALESCE($6, languages),
         interests = COALESCE($7, interests),
         category = COALESCE($8, category),
         updated_at = NOW()
     WHERE user_id = $9`,
    [payoutMethod, upiId, bankAccountName, bankAccountNumber, bankIfsc, languages, interests, category, req.user.id]
  );
  res.json({ message: 'Host settings & payout details saved' });
});

// GET /api/female/earnings — Call-wise earnings & ledger entries
router.get('/earnings', async (req, res) => {
  const callEarnings = await query(
    `SELECT c.id, c.call_uuid, c.call_type, c.connected_seconds, c.rate_per_minute_snapshot,
            c.female_earned_inr, c.started_at, c.status,
            u.public_id AS male_public_id, u.full_name AS male_name, u.photo_url AS male_photo
     FROM call_sessions c
     JOIN users u ON u.id = c.male_user_id
     WHERE c.female_user_id = $1 AND c.connected_seconds > 0
     ORDER BY c.started_at DESC
     LIMIT 100`,
    [req.user.id]
  );
  const ledger = await query(
    `SELECT * FROM ledger_entries WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`,
    [req.user.id]
  );

  res.json({
    callEarnings: callEarnings.rows.map((r) => ({
      id: r.id,
      callUuid: r.call_uuid,
      callType: r.call_type,
      connectedMinutes: Number((r.connected_seconds / 60).toFixed(2)),
      connectedSeconds: r.connected_seconds,
      ratePerMinute: Number(r.rate_per_minute_snapshot),
      earnedInr: Number(r.female_earned_inr),
      startedAt: r.started_at,
      callerId: r.male_public_id,
      callerName: r.male_name,
      callerPhoto: r.male_photo,
    })),
    ledger: ledger.rows.map((l) => ({
      id: l.id,
      entryType: l.entry_type,
      amountInr: Number(l.amount_inr),
      direction: l.direction,
      description: l.description,
      createdAt: l.created_at,
    })),
  });
});

// GET /api/female/withdrawals
router.get('/withdrawals', async (req, res) => {
  const result = await query(
    `SELECT * FROM withdrawals WHERE female_user_id = $1 ORDER BY requested_at DESC`,
    [req.user.id]
  );
  res.json({
    withdrawals: result.rows.map((w) => ({
      id: w.id,
      amountInr: Number(w.amount_inr),
      payoutMethod: w.payout_method,
      payoutDestination: w.payout_destination,
      status: w.status,
      transactionRef: w.transaction_ref,
      adminNote: w.admin_note,
      requestedAt: w.requested_at,
      processedAt: w.processed_at,
    })),
  });
});

// POST /api/female/withdrawals — Request payout
router.post('/withdrawals', async (req, res) => {
  try {
    const amount = Number(req.body.amountInr);
    const minWithdrawal = Number(await getSetting('min_withdrawal_inr', '500', query));
    if (!Number.isFinite(amount) || amount < minWithdrawal) {
      return res.status(400).json({ error: `Minimum withdrawal amount is ₹${minWithdrawal}` });
    }

    const wd = await withTransaction(async (client) => {
      const fpRes = await client.query(
        'SELECT available_balance, payout_method, upi_id, bank_account_name, bank_account_number, bank_ifsc FROM female_profiles WHERE user_id = $1',
        [req.user.id]
      );
      const fp = fpRes.rows[0];
      if (!fp || Number(fp.available_balance) < amount) {
        throw new Error('Insufficient available balance for this withdrawal');
      }

      const method = req.body.payoutMethod === 'bank' ? 'bank' : 'upi';
      const destination =
        method === 'upi'
          ? String(req.body.payoutDestination || fp.upi_id || '').trim()
          : String(
              req.body.payoutDestination ||
                `${fp.bank_account_name} | A/C ${fp.bank_account_number} | IFSC ${fp.bank_ifsc}`
            ).trim();

      if (!destination) {
        throw new Error('Please add your UPI ID or bank payout details first');
      }

      await client.query(
        'UPDATE female_profiles SET available_balance = available_balance - $1, updated_at = NOW() WHERE user_id = $2',
        [amount, req.user.id]
      );

      const ins = await client.query(
        `INSERT INTO withdrawals (female_user_id, amount_inr, payout_method, payout_destination, status)
         VALUES ($1, $2, $3, $4, 'pending')
         RETURNING *`,
        [req.user.id, amount, method, destination]
      );

      await client.query(
        `INSERT INTO ledger_entries (entry_type, user_id, amount_inr, direction, description)
         VALUES ('withdrawal_request', $1, $2, 'debit', $3)`,
        [req.user.id, amount, `Withdrawal request #${ins.rows[0].id} via ${method.toUpperCase()}`]
      );

      return ins.rows[0];
    });

    res.status(201).json({
      message: `Withdrawal request for ₹${amount.toLocaleString('en-IN')} submitted!`,
      withdrawal: wd,
    });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Withdrawal request failed' });
  }
});

export default router;
