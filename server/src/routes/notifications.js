import express from 'express';
import { query } from '../db/index.js';
import { authenticate } from '../middleware/auth.js';

const router = express.Router();
router.use(authenticate);

// GET /api/notifications — User's live non-expired inbox + unread count
router.get('/', async (req, res) => {
  const list = await query(
    `SELECT id, category, title, body, is_read, expires_at, created_at
     FROM notifications
     WHERE user_id = $1 AND (expires_at IS NULL OR expires_at > NOW())
     ORDER BY created_at DESC
     LIMIT 60`,
    [req.user.id]
  );
  const unreadCount = list.rows.filter((n) => !n.is_read).length;
  res.json({ notifications: list.rows, unreadCount });
});

router.put('/read-all', async (req, res) => {
  await query(`UPDATE notifications SET is_read = TRUE WHERE user_id = $1 AND is_read = FALSE`, [req.user.id]);
  res.json({ ok: true });
});

router.put('/:id/read', async (req, res) => {
  const id = Number(req.params.id);
  const upd = await query(
    `UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2 RETURNING id`,
    [id, req.user.id]
  );
  if (!upd.rows[0]) return res.status(404).json({ error: 'Notification not found' });
  res.json({ ok: true });
});

export default router;
