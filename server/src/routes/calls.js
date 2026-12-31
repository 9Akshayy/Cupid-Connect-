import express from 'express';
import { query } from '../db/index.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { formatSeconds, getSetting } from '../utils/helpers.js';
import { getIceServers, hasTurnRelay } from '../config.js';
import { logAudit } from '../utils/audit.js';

const router = express.Router();

// GET /api/calls/ice-config — STUN/TURN configuration for WebRTC
router.get('/ice-config', authenticate, (_req, res) => {
  res.json({ iceServers: getIceServers(), hasTurnRelay: hasTurnRelay() });
});

// POST /api/calls/preflight — Check boy-to-girl OR girl-to-boy callback eligibility
router.post('/preflight', authenticate, requireRole('male', 'female'), async (req, res) => {
  try {
    const callType = req.body.callType === 'audio' ? 'audio' : 'video';
    const isFemaleCaller = req.user.role === 'female';
    const targetUserId = Number(isFemaleCaller ? req.body.targetUserId || req.body.maleUserId : req.body.femaleUserId || req.body.targetUserId);

    if (!targetUserId || targetUserId === req.user.id) {
      return res.json({ allowed: false, reason: 'INVALID_TARGET', message: 'Invalid call recipient.' });
    }

    const isUserInCall = req.app.get('isUserInCall');
    if (isUserInCall?.(req.user.id)) {
      return res.json({ allowed: false, reason: 'CALLER_BUSY', message: 'You already have an active call session.' });
    }

    // Check mutual blocks first
    const blockRes = await query(
      `SELECT 1 FROM blocks
       WHERE (blocker_id = $1 AND blocked_user_id = $2) OR (blocker_id = $2 AND blocked_user_id = $1)`,
      [req.user.id, targetUserId]
    );
    if (blockRes.rows.length > 0) {
      return res.json({ allowed: false, reason: 'BLOCKED', message: 'Calling is disabled between these accounts.' });
    }

    const defaultRate = Number(await getSetting('call_rate_per_minute', '30', query));

    if (isFemaleCaller) {
      // Girl-to-boy callback: host must be approved+verified, male must have interacted & be active with ≥ 1 min wallet
      const fpRes = await query('SELECT approval_status, id_verified, rate_per_minute FROM female_profiles WHERE user_id = $1', [req.user.id]);
      const fp = fpRes.rows[0];
      if (!fp || fp.approval_status !== 'approved' || !fp.id_verified) {
        return res.json({ allowed: false, reason: 'HOST_UNAPPROVED', message: 'Your host profile must be approved before calling.' });
      }
      const maleRes = await query(`SELECT id, public_id, full_name, photo_url, status, wallet_balance, allow_calls FROM users WHERE id = $1 AND role = 'male'`, [targetUserId]);
      const male = maleRes.rows[0];
      if (!male || male.status !== 'active') {
        return res.json({ allowed: false, reason: 'USER_UNAVAILABLE', message: 'This user is currently unavailable.' });
      }
      if (male.allow_calls === false) {
        return res.json({ allowed: false, reason: 'CALLS_PAUSED', message: `${male.full_name} has paused incoming calls.` });
      }
      const priorRes = await query(
        `SELECT 1 FROM call_sessions WHERE male_user_id = $1 AND female_user_id = $2 LIMIT 1`,
        [male.id, req.user.id]
      );
      if (priorRes.rows.length === 0) {
        return res.json({ allowed: false, reason: 'NO_PRIOR_INTERACTION', message: 'You can call back users from your call history.' });
      }
      if (isUserInCall?.(male.id)) {
        return res.json({ allowed: false, reason: 'USER_BUSY', message: `${male.full_name} is currently on another call.` });
      }
      const isSocketOnline = req.app.get('isUserSocketOnline')?.(male.id);
      if (!isSocketOnline) {
        return res.json({ allowed: false, reason: 'USER_OFFLINE', message: `${male.full_name} is currently offline.` });
      }
      const effectiveRate = Number(fp.rate_per_minute || defaultRate || 30);
      if (Number(male.wallet_balance || 0) < effectiveRate) {
        return res.json({ allowed: false, reason: 'USER_LOW_BALANCE', message: `${male.full_name} does not have enough wallet balance for a call right now.` });
      }
      return res.json({
        allowed: true,
        callType,
        ratePerMinute: effectiveRate,
        peer: { id: male.id, publicId: male.public_id, fullName: male.full_name, photoUrl: male.photo_url },
      });
    }

    // Standard Boy-to-Girl calling
    const hostRes = await query(
      `SELECT u.id, u.public_id, u.full_name, u.photo_url, u.status,
              fp.is_online, fp.approval_status, fp.id_verified, fp.rate_per_minute
       FROM users u
       JOIN female_profiles fp ON fp.user_id = u.id
       WHERE u.id = $1 AND u.role = 'female'`,
      [targetUserId]
    );
    const host = hostRes.rows[0];
    if (!host || host.status !== 'active' || host.approval_status !== 'approved' || !host.id_verified) {
      return res.json({ allowed: false, reason: 'HOST_UNAVAILABLE', message: 'This host is currently unavailable.' });
    }
    if (isUserInCall?.(targetUserId)) {
      return res.json({ allowed: false, reason: 'HOST_BUSY', message: `${host.full_name} is currently on another call. Please try again shortly.` });
    }
    if (!host.is_online) {
      return res.json({
        allowed: false,
        reason: 'HOST_OFFLINE',
        message: `${host.full_name} is currently offline. Please try again when she is online.`,
      });
    }

    const effectiveRate = Number(host.rate_per_minute || defaultRate || 30);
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
      wallet: { balance: Number(walletBalance.toFixed(2)), availableMinutes },
      host: { id: host.id, publicId: host.public_id, fullName: host.full_name, photoUrl: host.photo_url, ratePerMinute: effectiveRate },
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
  logAudit({ actorUserId: req.user.id, actorRole: req.user.role, action: 'call.dispute_created', targetType: 'call', targetId: callId, req });
  res.json({ message: 'Dispute logged for admin review.' });
});

export default router;
