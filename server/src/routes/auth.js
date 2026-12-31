import express from 'express';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { z } from 'zod';
import { query, generatePublicId, withTransaction } from '../db/index.js';
import { authenticate, signToken, createUserSession } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { calculateAge, isAdult, getActiveSubscription, getSetting } from '../utils/helpers.js';
import { logAudit } from '../utils/audit.js';
import { createNotification } from '../services/notifications.js';
import { config } from '../config.js';

const router = express.Router();
const authLimiter = createRateLimiter({ windowMs: 60_000, max: 60, message: 'Too many authentication attempts. Please wait a minute and retry.' });
const registerLimiter = createRateLimiter({ windowMs: 15 * 60_000, max: 40, message: 'Too many registrations from this network. Please wait before creating another account.' });
const recoveryLimiter = createRateLimiter({ windowMs: 60_000, max: 20, message: 'Too many password recovery attempts. Please wait a minute.' });

fs.mkdirSync(config.uploadsDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, config.uploadsDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '.jpg').toLowerCase() || '.jpg';
    const safeExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.jpg';
    cb(null, `avatar_${Date.now()}_${Math.random().toString(36).slice(2, 8)}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.mimetype)) {
      return cb(new Error('Only JPG, PNG, or WebP images are allowed'));
    }
    cb(null, true);
  },
});

const registerSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  username: z.string().trim().min(3).max(40).regex(/^[a-zA-Z0-9_.-]+$/, 'Username can only use letters, numbers, _, ., -'),
  password: z.string().min(6).max(100),
  confirmPassword: z.string().min(6).max(100),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format'),
  gender: z.enum(['male', 'female']),
  city: z.string().trim().min(2).max(80),
  bio: z.string().trim().max(400).optional().default(''),
  securityQuestion: z.string().trim().min(5).max(200).optional().default('What is your favorite city?'),
  securityAnswer: z.string().trim().min(2).max(120).optional().default('mumbai'),
  // Optional female host fields
  category: z.enum(['young_adult', 'mature']).optional(),
  languages: z.string().trim().max(120).optional(),
  payoutMethod: z.enum(['upi', 'bank']).optional(),
  upiId: z.string().trim().max(120).optional(),
  bankAccountName: z.string().trim().max(120).optional(),
  bankAccountNumber: z.string().trim().max(64).optional(),
  bankIfsc: z.string().trim().max(24).optional(),
  consentAccepted: z.union([z.boolean(), z.string()]).optional(),
});

// POST /api/auth/register — Zero OTP, Zero Email
router.post('/register', registerLimiter, upload.single('photo'), async (req, res) => {
  try {
    // Silent spam-bot honeypot guard (zero impact on real users)
    if (req.body?.website && String(req.body.website).trim() !== '') {
      return res.status(400).json({ error: 'Invalid registration submission' });
    }
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.errors[0]?.message || 'Invalid registration data' });
    }
    const data = parsed.data;

    if (data.password !== data.confirmPassword) {
      return res.status(400).json({ error: 'Passwords do not match' });
    }
    if (!isAdult(data.dateOfBirth)) {
      return res.status(400).json({ error: 'You must be an adult aged 18 or older to join' });
    }

    const normalizedUsername = data.username.toLowerCase();
    const existing = await query('SELECT id FROM users WHERE LOWER(username) = $1', [normalizedUsername]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'This username is already taken. Please choose another.' });
    }

    const passwordHash = await bcrypt.hash(data.password, 10);
    const securityAnswerHash = await bcrypt.hash(data.securityAnswer.toLowerCase().trim(), 10);
    const photoUrl = req.file
      ? `/uploads/${req.file.filename}`
      : data.gender === 'female'
      ? '/avatars/female_1.jpg'
      : '/avatars/male_1.jpg';

    const user = await withTransaction(async (client) => {
      const publicId = await generatePublicId(data.gender);
      const uRes = await client.query(
        `INSERT INTO users
         (public_id, username, password_hash, role, full_name, date_of_birth, gender, city, photo_url, bio, security_question, security_answer_hash, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'active')
         RETURNING id, public_id, username, role, full_name, date_of_birth, gender, city, photo_url, bio, status, created_at`,
        [
          publicId,
          normalizedUsername,
          passwordHash,
          data.gender,
          data.fullName,
          data.dateOfBirth,
          data.gender,
          data.city,
          photoUrl,
          data.bio,
          data.securityQuestion,
          securityAnswerHash,
        ]
      );
      const created = uRes.rows[0];

      if (data.gender === 'female') {
        const age = calculateAge(data.dateOfBirth);
        const defaultRate = Number(await getSetting('default_female_rate_per_minute', '30', client.query));
        const category = data.category || (age >= 32 ? 'mature' : 'young_adult');
        const consent = data.consentAccepted === true || data.consentAccepted === 'true';
        await client.query(
          `INSERT INTO female_profiles
           (user_id, category, languages, rate_per_minute, approval_status, id_verified, consent_accepted, consent_accepted_at, is_online, payout_method, upi_id, bank_account_name, bank_account_number, bank_ifsc)
           VALUES ($1, $2, $3, $4, 'pending', FALSE, $5, $6, FALSE, $7, $8, $9, $10, $11)`,
          [
            created.id,
            category,
            data.languages || 'English, Hindi',
            defaultRate,
            consent,
            consent ? new Date().toISOString() : null,
            data.payoutMethod || 'upi',
            data.upiId || '',
            data.bankAccountName || '',
            data.bankAccountNumber || '',
            data.bankIfsc || '',
          ]
        );
      }

      return created;
    });

    const { sessionId } = await createUserSession(user.id, req);
    const token = signToken(user, sessionId);
    logAudit({ actorUserId: user.id, actorRole: user.role, action: 'auth.register', targetType: 'user', targetId: user.public_id, metadata: { gender: data.gender, city: data.city }, req });
    return res.status(201).json({
      token,
      user: {
        ...user,
        age: calculateAge(user.date_of_birth),
        face_login_enabled: false,
        wallet_balance: 0,
      },
      message: `Account created! Your unique User ID is ${user.public_id}`,
    });
  } catch (err) {
    console.error('Register error:', err);
    return res.status(500).json({ error: err.message || 'Registration failed' });
  }
});

// POST /api/auth/login — User ID or Username + Password ONLY
router.post('/login', authLimiter, async (req, res) => {
  try {
    const identifier = String(req.body.identifier || '').trim();
    const password = String(req.body.password || '');
    if (!identifier || !password) {
      return res.status(400).json({ error: 'Please enter your User ID or Username and password' });
    }

    const result = await query(
      `SELECT * FROM users
       WHERE LOWER(username) = LOWER($1) OR UPPER(public_id) = UPPER($1)
       LIMIT 1`,
      [identifier]
    );
    const user = result.rows[0];
    if (!user || user.status === 'deleted') {
      logAudit({ actorUserId: null, actorRole: 'anonymous', action: 'auth.login_failed', targetType: 'user', targetId: identifier.slice(0, 40), metadata: { reason: 'not_found' }, req });
      return res.status(401).json({ error: 'Invalid User ID / Username or password' });
    }
    if (user.status === 'suspended') {
      return res.status(403).json({ error: 'This account has been suspended by the administrator.' });
    }
    if (user.status === 'inactive') {
      return res.status(403).json({ error: 'This account is currently deactivated.' });
    }

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) {
      logAudit({ actorUserId: user.id, actorRole: user.role, action: 'auth.login_failed', targetType: 'user', targetId: user.public_id, req });
      // Non-locking fraud/suspicious-login alert after 5 failed attempts in 15 min
      try {
        const failCnt = await query(
          `SELECT COUNT(*)::int AS cnt FROM audit_logs
           WHERE action = 'auth.login_failed' AND target_id = $1 AND created_at > NOW() - INTERVAL '15 minutes'`,
          [user.public_id]
        );
        if ((failCnt.rows[0]?.cnt || 0) >= 4) {
          createNotification({
            userId: user.id,
            category: 'security',
            title: 'Suspicious Sign-In Attempts',
            body: 'Multiple incorrect password attempts were detected on your account. Change your password if this was not you.',
          });
        }
      } catch {}
      return res.status(401).json({ error: 'Invalid User ID / Username or password' });
    }
    logAudit({ actorUserId: user.id, actorRole: user.role, action: 'auth.login', targetType: 'user', targetId: user.public_id, req });

    const { sessionId, deviceLabel, suspiciousSimultaneous } = await createUserSession(user.id, req);
    if (suspiciousSimultaneous) {
      createNotification({
        userId: user.id,
        category: 'security',
        title: 'New Sign-In Detected',
        body: `Your account was signed in from ${deviceLabel} while another device was active. Review Active Devices in Profile if this was not you.`,
      });
      logAudit({ actorUserId: user.id, actorRole: user.role, action: 'auth.suspicious_simultaneous_login', targetType: 'user', targetId: user.public_id, metadata: { deviceLabel }, req });
    }
    const token = signToken(user, sessionId);
    const safeUser = {
      id: user.id,
      public_id: user.public_id,
      username: user.username,
      role: user.role,
      full_name: user.full_name,
      date_of_birth: user.date_of_birth,
      age: calculateAge(user.date_of_birth),
      gender: user.gender,
      city: user.city,
      photo_url: user.photo_url,
      bio: user.bio,
      status: user.status,
      face_login_enabled: Boolean(user.face_login_enabled),
      wallet_balance: Number(user.wallet_balance || 0),
      allow_calls: user.allow_calls !== false,
      created_at: user.created_at,
    };

    let femaleProfile = null;
    if (user.role === 'female') {
      const fp = await query('SELECT * FROM female_profiles WHERE user_id = $1', [user.id]);
      femaleProfile = fp.rows[0] || null;
    }

    const subscription = user.role === 'male' ? await getActiveSubscription(user.id, query) : null;

    return res.json({ token, user: safeUser, femaleProfile, subscription });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Login failed' });
  }
});

// POST /api/auth/forgot-password/lookup — Fetch security question (no OTP / no email)
router.post('/forgot-password/lookup', recoveryLimiter, async (req, res) => {
  const identifier = String(req.body.identifier || '').trim();
  if (!identifier) {
    return res.status(400).json({ error: 'Enter your User ID or Username' });
  }
  const result = await query(
    `SELECT public_id, security_question FROM users
     WHERE (LOWER(username) = LOWER($1) OR UPPER(public_id) = UPPER($1)) AND status != 'deleted'
     LIMIT 1`,
    [identifier]
  );
  if (!result.rows[0]) {
    return res.status(404).json({ error: 'No account found with that User ID or Username' });
  }
  return res.json({
    publicId: result.rows[0].public_id,
    securityQuestion: result.rows[0].security_question,
  });
});

// POST /api/auth/forgot-password/reset — Reset using DOB + Security Answer (no OTP / no email)
router.post('/forgot-password/reset', recoveryLimiter, async (req, res) => {
  try {
    const { identifier, dateOfBirth, securityAnswer, newPassword } = req.body || {};
    if (!identifier || !dateOfBirth || !securityAnswer || !newPassword || String(newPassword).length < 6) {
      return res.status(400).json({ error: 'All recovery fields are required (password min 6 chars)' });
    }
    const result = await query(
      `SELECT id, date_of_birth, security_answer_hash FROM users
       WHERE (LOWER(username) = LOWER($1) OR UPPER(public_id) = UPPER($1)) AND status != 'deleted'
       LIMIT 1`,
      [String(identifier).trim()]
    );
    const user = result.rows[0];
    if (!user) {
      return res.status(404).json({ error: 'Account not found' });
    }
    const dobRaw = user.date_of_birth;
    const storedDob =
      typeof dobRaw === 'string'
        ? dobRaw.slice(0, 10)
        : `${dobRaw.getFullYear()}-${String(dobRaw.getMonth() + 1).padStart(2, '0')}-${String(dobRaw.getDate()).padStart(2, '0')}`;
    if (storedDob !== String(dateOfBirth).slice(0, 10)) {
      return res.status(401).json({ error: 'Date of Birth does not match our records' });
    }
    const ansOk = await bcrypt.compare(String(securityAnswer).toLowerCase().trim(), user.security_answer_hash);
    if (!ansOk) {
      return res.status(401).json({ error: 'Security answer is incorrect' });
    }
    const newHash = await bcrypt.hash(String(newPassword), 10);
    await query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [newHash, user.id]);
    // Revoke all old active sessions on password reset
    await query('UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL', [user.id]);
    req.app.get('revokeUserSessionsWs')?.(user.id, null);
    createNotification({
      userId: user.id,
      category: 'security',
      title: 'Password Changed',
      body: 'Your password was reset successfully and other active sessions were signed out.',
    });
    logAudit({ actorUserId: user.id, actorRole: 'user', action: 'auth.password_reset', targetType: 'user', targetId: user.id, req });
    return res.json({ message: 'Password updated successfully. You can now log in.' });
  } catch (err) {
    console.error('Reset password error:', err);
    return res.status(500).json({ error: 'Password reset failed' });
  }
});

function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.length < 16) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = Number(a[i] || 0);
    const vb = Number(b[i] || 0);
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

// POST /api/auth/face/enroll — Enroll compact on-device face signature for quick Face Login
router.post('/face/enroll', authenticate, async (req, res) => {
  try {
    const descriptor = req.body?.descriptor;
    if (!Array.isArray(descriptor) || descriptor.length < 16 || descriptor.length > 256) {
      return res.status(400).json({ error: 'Invalid face scan data. Please try again in good light.' });
    }
    const clean = descriptor.map((n) => Number(Number(n).toFixed(4)));
    await query(
      `UPDATE users SET face_login_enabled = TRUE, face_template_json = $1, updated_at = NOW() WHERE id = $2`,
      [JSON.stringify(clean), req.user.id]
    );
    return res.json({ faceLoginEnabled: true, message: 'Face Login enabled for your account!' });
  } catch (err) {
    console.error('Face enroll error:', err);
    return res.status(500).json({ error: 'Could not enable Face Login' });
  }
});

// DELETE /api/auth/face — Disable & remove Face Login template
router.delete('/face', authenticate, async (req, res) => {
  await query(
    `UPDATE users SET face_login_enabled = FALSE, face_template_json = NULL, updated_at = NOW() WHERE id = $1`,
    [req.user.id]
  );
  return res.json({ faceLoginEnabled: false, message: 'Face Login disabled and scan data removed.' });
});

// POST /api/auth/face/login — Sign in using enrolled Face Login descriptor
router.post('/face/login', authLimiter, async (req, res) => {
  try {
    const descriptor = req.body?.descriptor;
    const identifier = String(req.body?.identifier || '').trim();
    if (!Array.isArray(descriptor) || descriptor.length < 16 || descriptor.length > 256) {
      return res.status(400).json({ error: 'Invalid face scan data. Please retry.' });
    }

    let sql = `SELECT * FROM users WHERE face_login_enabled = TRUE AND face_template_json IS NOT NULL AND status = 'active'`;
    const params = [];
    if (identifier) {
      params.push(identifier);
      sql += ` AND (LOWER(username) = LOWER($1) OR UPPER(public_id) = UPPER($1))`;
    }
    const result = await query(sql, params);
    if (result.rows.length === 0) {
      return res.status(404).json({
        error: identifier
          ? 'Face Login is not enabled for that account yet. Log in with password once to enable it.'
          : 'No Face Login account found yet. Create an account or log in with password first to enable Face Login.',
      });
    }

    let bestUser = null;
    let bestScore = -1;
    for (const row of result.rows) {
      let stored;
      try {
        stored = JSON.parse(row.face_template_json);
      } catch {
        continue;
      }
      const score = cosineSimilarity(descriptor, stored);
      if (score > bestScore) {
        bestScore = score;
        bestUser = row;
      }
    }

    if (!bestUser || bestScore < 0.88) {
      return res.status(401).json({
        error: 'Face did not match. Please try again in good lighting or use your password.',
      });
    }

    const { sessionId: faceSessionId, deviceLabel: faceDeviceLabel, suspiciousSimultaneous: faceSuspicious } = await createUserSession(bestUser.id, req);
    if (faceSuspicious) {
      createNotification({
        userId: bestUser.id,
        category: 'security',
        title: 'New Face Sign-In Detected',
        body: `Your account was signed in via Face Login from ${faceDeviceLabel} while another device was active.`,
      });
    }
    const token = signToken(bestUser, faceSessionId);
    const safeUser = {
      id: bestUser.id,
      public_id: bestUser.public_id,
      username: bestUser.username,
      role: bestUser.role,
      full_name: bestUser.full_name,
      date_of_birth: bestUser.date_of_birth,
      age: calculateAge(bestUser.date_of_birth),
      gender: bestUser.gender,
      city: bestUser.city,
      photo_url: bestUser.photo_url,
      bio: bestUser.bio,
      status: bestUser.status,
      face_login_enabled: true,
      wallet_balance: Number(bestUser.wallet_balance || 0),
      allow_calls: bestUser.allow_calls !== false,
      created_at: bestUser.created_at,
    };

    let femaleProfile = null;
    if (bestUser.role === 'female') {
      const fp = await query('SELECT * FROM female_profiles WHERE user_id = $1', [bestUser.id]);
      femaleProfile = fp.rows[0] || null;
    }
    const subscription = bestUser.role === 'male' ? await getActiveSubscription(bestUser.id, query) : null;

    return res.json({
      token,
      user: safeUser,
      femaleProfile,
      subscription,
      matchConfidence: Number((bestScore * 100).toFixed(1)),
    });
  } catch (err) {
    console.error('Face login error:', err);
    return res.status(500).json({ error: 'Face login failed' });
  }
});

// GET /api/auth/me
router.get('/me', authenticate, async (req, res) => {
  const faceRow = await query('SELECT face_login_enabled FROM users WHERE id = $1', [req.user.id]);
  let femaleProfile = null;
  if (req.user.role === 'female') {
    const fp = await query('SELECT * FROM female_profiles WHERE user_id = $1', [req.user.id]);
    femaleProfile = fp.rows[0] || null;
  }
  const subscription = req.user.role === 'male' ? await getActiveSubscription(req.user.id, query) : null;
  res.json({
    user: {
      ...req.user,
      age: calculateAge(req.user.date_of_birth),
      face_login_enabled: Boolean(faceRow.rows[0]?.face_login_enabled),
      wallet_balance: Number(req.user.wallet_balance || 0),
      allow_calls: req.user.allow_calls !== false,
    },
    femaleProfile,
    subscription,
  });
});

// PUT /api/auth/profile
router.put('/profile', authenticate, upload.single('photo'), async (req, res) => {
  try {
    const fullName = req.body.fullName ? String(req.body.fullName).trim() : req.user.full_name;
    const city = req.body.city ? String(req.body.city).trim() : req.user.city;
    const bio = req.body.bio !== undefined ? String(req.body.bio).trim() : req.user.bio;
    const photoUrl = req.file ? `/uploads/${req.file.filename}` : req.user.photo_url;

    const updated = await query(
      `UPDATE users
       SET full_name = $1, city = $2, bio = $3, photo_url = $4, updated_at = NOW()
       WHERE id = $5
       RETURNING id, public_id, username, role, full_name, date_of_birth, gender, city, photo_url, bio, status, face_login_enabled, wallet_balance, created_at`,
      [fullName, city, bio, photoUrl, req.user.id]
    );
    const row = updated.rows[0];
    req.app.get('sendToUser')?.(req.user.id, { type: 'profile:updated', fields: ['full_name', 'city', 'bio', 'photo_url'] });
    res.json({
      user: {
        ...row,
        age: calculateAge(row.date_of_birth),
        face_login_enabled: Boolean(row.face_login_enabled),
        wallet_balance: Number(row.wallet_balance || 0),
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not update profile' });
  }
});

// DELETE /api/auth/account — Self-service Account Deletion
router.delete('/account', authenticate, async (req, res) => {
  if (req.user.role === 'admin') {
    return res.status(400).json({ error: 'Super admin account cannot be self-deleted' });
  }
  await query(
    `UPDATE users SET status = 'deleted', updated_at = NOW() WHERE id = $1`,
    [req.user.id]
  );
  if (req.user.role === 'female') {
    await query('UPDATE female_profiles SET is_online = FALSE WHERE user_id = $1', [req.user.id]);
    req.app.get('broadcastPresence')?.(req.user.id, false);
  }
  logAudit({ actorUserId: req.user.id, actorRole: req.user.role, action: 'auth.account_delete', targetType: 'user', targetId: req.user.public_id, req });
  res.json({ message: 'Your account has been permanently deactivated and removed from discovery.' });
});

// POST /api/auth/push-token — Register FCM/APNs/Web device token for background call push
router.post('/push-token', authenticate, async (req, res) => {
  const token = String(req.body?.token || '').trim();
  const platform = ['android', 'ios', 'web'].includes(req.body?.platform) ? req.body.platform : 'android';
  if (!token || token.length < 16 || token.length > 512) {
    return res.status(400).json({ error: 'Valid push token required' });
  }
  await query(
    `INSERT INTO push_tokens (user_id, token, platform, updated_at)
     VALUES ($1, $2, $3, NOW())
     ON CONFLICT (token) DO UPDATE SET user_id = $1, platform = $3, updated_at = NOW()`,
    [req.user.id, token, platform]
  );
  res.json({ registered: true });
});

router.delete('/push-token', authenticate, async (req, res) => {
  const token = String(req.body?.token || '').trim();
  if (token) {
    await query('DELETE FROM push_tokens WHERE user_id = $1 AND token = $2', [req.user.id, token]);
  }
  res.json({ removed: true });
});

// Multi-Device Active Sessions
router.get('/sessions', authenticate, async (req, res) => {
  const list = await query(
    `SELECT session_id, device_label, ip_address, last_seen_at, created_at
     FROM user_sessions
     WHERE user_id = $1 AND revoked_at IS NULL
     ORDER BY last_seen_at DESC
     LIMIT 20`,
    [req.user.id]
  );
  res.json({
    sessions: list.rows.map((s) => ({
      sessionId: s.session_id,
      deviceLabel: s.device_label,
      ipAddress: s.ip_address,
      lastSeenAt: s.last_seen_at,
      createdAt: s.created_at,
      isCurrent: Boolean(req.sessionId && s.session_id === req.sessionId),
    })),
  });
});

router.post('/sessions/revoke-others', authenticate, async (req, res) => {
  if (req.sessionId) {
    await query(
      `UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND session_id != $2 AND revoked_at IS NULL`,
      [req.user.id, req.sessionId]
    );
  } else {
    await query(
      `UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
      [req.user.id]
    );
  }
  req.app.get('revokeUserSessionsWs')?.(req.user.id, req.sessionId || null);
  logAudit({ actorUserId: req.user.id, actorRole: req.user.role, action: 'auth.sessions_revoked_others', targetType: 'user', targetId: req.user.public_id, req });
  res.json({ message: 'All other devices have been signed out.' });
});

router.delete('/sessions/:sessionId', authenticate, async (req, res) => {
  const sid = String(req.params.sessionId || '').trim();
  const upd = await query(
    `UPDATE user_sessions SET revoked_at = NOW() WHERE user_id = $1 AND session_id = $2 AND revoked_at IS NULL RETURNING session_id`,
    [req.user.id, sid]
  );
  if (!upd.rows[0]) return res.status(404).json({ error: 'Active session not found' });
  req.app.get('revokeSingleSessionWs')?.(req.user.id, sid);
  logAudit({ actorUserId: req.user.id, actorRole: req.user.role, action: 'auth.session_revoked', targetType: 'session', targetId: sid.slice(0, 36), req });
  res.json({ message: 'Device signed out.' });
});

// Call Privacy Toggle (allows male users to pause incoming callbacks)
router.put('/privacy', authenticate, async (req, res) => {
  const allowCalls = Boolean(req.body?.allowCalls);
  await query(`UPDATE users SET allow_calls = $1, updated_at = NOW() WHERE id = $2`, [allowCalls, req.user.id]);
  req.app.get('sendToUser')?.(req.user.id, { type: 'profile:updated', fields: ['allow_calls'] });
  res.json({ allowCalls, message: allowCalls ? 'Incoming calls enabled.' : 'Incoming calls paused.' });
});

export default router;
