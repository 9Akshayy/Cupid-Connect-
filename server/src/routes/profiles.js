import express from 'express';
import { query } from '../db/index.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { calculateAge } from '../utils/helpers.js';
import { logAudit } from '../utils/audit.js';

const router = express.Router();

// GET /api/profiles/female — Browse verified & approved female hosts (allowed even before subscription!)
router.get('/female', authenticate, async (req, res) => {
  try {
    const { category, onlineOnly, search } = req.query;
    const params = [req.user.id];
    let sql = `
      SELECT u.id, u.public_id, u.username, u.full_name, u.date_of_birth, u.city, u.photo_url, u.bio,
             fp.category, fp.languages, fp.interests, fp.is_online, fp.approval_status, fp.id_verified,
             fp.rate_per_minute, fp.last_seen_at
      FROM users u
      JOIN female_profiles fp ON fp.user_id = u.id
      WHERE u.role = 'female'
        AND u.status = 'active'
        AND fp.approval_status = 'approved'
        AND fp.id_verified = TRUE
        AND u.id NOT IN (
          SELECT blocked_user_id FROM blocks WHERE blocker_id = $1
          UNION
          SELECT blocker_id FROM blocks WHERE blocked_user_id = $1
        )
    `;

    if (category === 'young_adult' || category === 'mature') {
      params.push(category);
      sql += ` AND fp.category = $${params.length}`;
    }
    if (onlineOnly === 'true') {
      sql += ` AND fp.is_online = TRUE`;
    }
    if (search && String(search).trim()) {
      params.push(`%${String(search).trim().toLowerCase()}%`);
      sql += ` AND (LOWER(u.full_name) LIKE $${params.length} OR LOWER(u.public_id) LIKE $${params.length} OR LOWER(u.city) LIKE $${params.length})`;
    }

    sql += ` ORDER BY fp.is_online DESC, fp.last_seen_at DESC NULLS LAST, u.id ASC`;

    const result = await query(sql, params);
    const profiles = result.rows.map((r) => ({
      id: r.id,
      publicId: r.public_id,
      username: r.username,
      fullName: r.full_name,
      age: calculateAge(r.date_of_birth),
      city: r.city,
      photoUrl: r.photo_url,
      bio: r.bio,
      category: r.category,
      languages: r.languages,
      interests: r.interests,
      isOnline: r.is_online,
      idVerified: r.id_verified,
      ratePerMinute: Number(r.rate_per_minute || 30),
    }));

    res.json({ profiles });
  } catch (err) {
    console.error('Fetch profiles error:', err);
    res.status(500).json({ error: 'Could not load female profiles' });
  }
});

// POST /api/profiles/report — Report inappropriate behavior
router.post('/report', authenticate, async (req, res) => {
  const { reportedUserId, callSessionId, reason, details } = req.body || {};
  if (!reportedUserId || !reason) {
    return res.status(400).json({ error: 'Reported user and reason are required' });
  }
  await query(
    `INSERT INTO reports (reporter_id, reported_user_id, call_session_id, reason, details)
     VALUES ($1, $2, $3, $4, $5)`,
    [req.user.id, Number(reportedUserId), callSessionId ? Number(callSessionId) : null, String(reason).slice(0, 120), String(details || '').slice(0, 500)]
  );
  logAudit({ actorUserId: req.user.id, actorRole: req.user.role, action: 'safety.report_created', targetType: 'user', targetId: reportedUserId, metadata: { callSessionId }, req });
  res.status(201).json({ message: 'Report submitted safely. Our moderation team will review it.' });
});

// POST /api/profiles/block — Block a user
router.post('/block', authenticate, async (req, res) => {
  const { blockedUserId } = req.body || {};
  if (!blockedUserId || Number(blockedUserId) === req.user.id) {
    return res.status(400).json({ error: 'Invalid user to block' });
  }
  await query(
    `INSERT INTO blocks (blocker_id, blocked_user_id)
     VALUES ($1, $2)
     ON CONFLICT (blocker_id, blocked_user_id) DO NOTHING`,
    [req.user.id, Number(blockedUserId)]
  );
  logAudit({ actorUserId: req.user.id, actorRole: req.user.role, action: 'safety.user_blocked', targetType: 'user', targetId: blockedUserId, req });
  res.status(201).json({ message: 'User blocked. They can no longer contact or see you.' });
});

// GET /api/profiles/blocked
router.get('/blocked', authenticate, requireRole('male', 'female'), async (req, res) => {
  const result = await query(
    `SELECT u.id, u.public_id, u.full_name, u.photo_url, b.created_at
     FROM blocks b
     JOIN users u ON u.id = b.blocked_user_id
     WHERE b.blocker_id = $1
     ORDER BY b.created_at DESC`,
    [req.user.id]
  );
  res.json({ blocked: result.rows });
});

// DELETE /api/profiles/block/:userId
router.delete('/block/:userId', authenticate, async (req, res) => {
  await query('DELETE FROM blocks WHERE blocker_id = $1 AND blocked_user_id = $2', [req.user.id, Number(req.params.userId)]);
  res.json({ message: 'User unblocked' });
});

export default router;
