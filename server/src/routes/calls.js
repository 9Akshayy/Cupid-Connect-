import express from 'express';
import { query } from '../db/index.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { formatSeconds, getSetting } from '../utils/helpers.js';
import { getIceServers, hasTurnRelay } from '../config.js';

const router = express.Router();

// GET /api/calls/ice-config — STUN/TURN configuration for WebRTC
router.get('/ice-config', authenticate, (_req, res) => {
  res.json({ iceServers: getIceServers(), hasTurnRelay: hasTurnRelay() });
});

// POST /api/calls/preflight — Check if male can call female host right now
router.post('/preflight', authenticate, requireRole('male'), async (req, res) => {
  try {
    const femaleUserId = Number(req.body.femaleUserId);
    const callType = req.body.callType === 'audio' ? 'audio' : 'video';

    const hostRes = await query(
      `SELECT u.id, u.public_id, u.full_name, u.photo_url, u.status,
              fp.is_online, fp.approval_status, fp.id_verified, fp.rate_per_minute
       FROM users u
       JOIN female_profiles fp ON fp.user_id = u.id
       WHERE u.id = $1 AND u.role = 'female'`,
      [femaleUserId]
    );
    const host = hostRes.rows[0];
    if (!host || host.status !== 'active' || host.approval_status !== 'approved' || !host.id_verified) {
      return res.json({ allowed: false, reason: 'HOST_UNAVAILABLE', message: 'This host is currently unavailable.' });
    }

    // Check if blocked either direction
    const blockRes = await query(
      `SELECT 1 FROM blocks
       WHERE (blocker_id = $1 AND blocked_user_id = $2) OR (blocker_id = $2 AND blocked_user_id = $1)`,
      [req.user.id, femaleUserId]
    );
    if (blockRes.rows.length > 0) {
      return res.json({ allowed: false, reason: 'BLOCKED', message: 'Calling is disabled between these accounts.' });
    }

    // Check if either user is already in an active or ringing call (prevent duplicate calls!)
    const isUserInCall = req.app.get('isUserInCall');
    if (isUserInCall?.(req.user.id)) {
      return res.json({ allowed: false, reason: 'CALLER_BUSY', message: 'You already have an active call session.' });
    }
    if (isUserInCall?.(femaleUserId)) {
      return res.json({ allowed: false, reason: 'HOST_BUSY', message: `${host.full_name} is currently on another call. Please try again shortly.` });
    }

    // Check host availability BEFORE asking the caller to recharge
    if (!host.is_online) {
      return res.json({
        allowed: false,
        reason: 'HOST_OFFLINE',
        message: `${host.full_name} is currently offline. Please try again when she is online.`,
      });
    }

    // Check male caller wallet balance for at least 1 minute at ₹30/min (or configured call rate)
    const callRate = Number(await getSetting('call_rate_per_minute', '30', query));
    const effectiveRate = Number(host.rate_per_minute || callRate || 30);
    const balRes = await query('SELECT wallet_balance FROM users WHERE id = $1', [req.user.id]);
    const walletBalance = Number(balRes.rows[0]?.wallet_balance || 0);

    if (walletBalance < effectiveRate) {
      return res.json({
        allowed: false,
        reason: 'INSUFFICIENT_BALANCE',
        walletBalance: Number(walletBalance.toFixed(2)),
        ratePerMinute: effectiveRate,
        requiredAmountInr: effectiveRate,
        message: `Calls cost ₹${effectiveRate}/minute. Add money to your Call Wallet (minimum ₹${effectiveRate}) to talk with ${host.full_name}.`,
      });
    }

    const availableMinutes = Math.floor(walletBalance / effectiveRate);
    return res.json({
      allowed: true,
      callType,
      ratePerMinute: effectiveRate,
      wallet: {
        balance: Number(walletBalance.toFixed(2)),
        availableMinutes,
      },
      host: {
        id: host.id,
        publicId: host.public_id,
        fullName: host.full_name,
        photoUrl: host.photo_url,
        ratePerMinute: effectiveRate,
      },
    });
  } catch (err) {
    console.error('Preflight error:', err);
    res.status(500).json({ error: 'Could not check call eligibility' });
  }
});

// GET /api/calls/history — Call history for logged-in male or female user
router.get('/history', authenticate, requireRole('male', 'female'), async (req, res) => {
  const isMale = req.user.role === 'male';
  const result = await query(
    `SELECT c.*,
            mu.public_id AS male_public_id, mu.full_name AS male_name, mu.photo_url AS male_photo,
            fu.public_id AS female_public_id, fu.full_name AS female_name, fu.photo_url AS female_photo
     FROM call_sessions c
     JOIN users mu ON mu.id = c.male_user_id
     JOIN users fu ON fu.id = c.female_user_id
     WHERE ${isMale ? 'c.male_user_id' : 'c.female_user_id'} = $1
     ORDER BY c.started_at DESC
     LIMIT 100`,
    [req.user.id]
  );

  const calls = result.rows.map((c) => ({
    id: c.id,
    callUuid: c.call_uuid,
    callType: c.call_type,
    status: c.status,
    startedAt: c.started_at,
    connectedAt: c.connected_at,
    endedAt: c.ended_at,
    connectedSeconds: c.connected_seconds,
    durationFormatted: formatSeconds(c.connected_seconds),
    femaleEarnedInr: isMale ? undefined : Number(c.female_earned_inr),
    maleChargedInr: isMale ? Number(c.male_charged_inr || 0) : undefined,
    ratePerMinute: Number(c.rate_per_minute_snapshot || 30),
    endReason: c.end_reason,
    disputed: c.disputed,
    disputeStatus: c.dispute_status,
    peer: isMale
      ? { id: c.female_user_id, publicId: c.female_public_id, name: c.female_name, photoUrl: c.female_photo }
      : { id: c.male_user_id, publicId: c.male_public_id, name: c.male_name, photoUrl: c.male_photo },
  }));

  res.json({ calls });
});

// POST /api/calls/:id/dispute — Raise billing/conduct dispute on a call
router.post('/:id/dispute', authenticate, requireRole('male', 'female'), async (req, res) => {
  const callId = Number(req.params.id);
  const note = String(req.body.note || '').trim();
  if (!note) {
    return res.status(400).json({ error: 'Please describe the dispute issue' });
  }
  const result = await query(
    `UPDATE call_sessions
     SET disputed = TRUE, dispute_note = $1, dispute_status = 'open'
     WHERE id = $2 AND (male_user_id = $3 OR female_user_id = $3)
     RETURNING id`,
    [note.slice(0, 500), callId, req.user.id]
  );
  if (!result.rows[0]) {
    return res.status(404).json({ error: 'Call session not found' });
  }
  res.json({ message: 'Dispute logged for admin review.' });
});

export default router;
