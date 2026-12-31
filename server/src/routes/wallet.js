import express from 'express';
import crypto from 'crypto';
import { query, withTransaction } from '../db/index.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { getSetting } from '../utils/helpers.js';
import { config } from '../config.js';

const router = express.Router();

function safeEqualHex(a, b) {
  if (!a || !b || typeof a !== 'string' || typeof b !== 'string') return false;
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

const WALLET_PACKS = [
  { id: 'pack_90', amountInr: 90, bonusInr: 0, label: '3 Minutes Talk', tag: 'Quick Trial' },
  { id: 'pack_300', amountInr: 300, bonusInr: 0, label: '10 Minutes Talk', tag: 'Popular' },
  { id: 'pack_600', amountInr: 600, bonusInr: 0, label: '20 Minutes Talk', tag: 'Best Value' },
  { id: 'pack_1500', amountInr: 1500, bonusInr: 0, label: '50 Minutes Talk', tag: 'VIP Pack' },
];

// GET /api/wallet/me — Wallet balance, call rate (₹30/min), packs & history
router.get('/me', authenticate, requireRole('male'), async (req, res) => {
  const ratePerMin = Number(await getSetting('call_rate_per_minute', '30', query));
  const uRes = await query('SELECT wallet_balance FROM users WHERE id = $1', [req.user.id]);
  const balance = Number(uRes.rows[0]?.wallet_balance || 0);

  const txRes = await query(
    `SELECT * FROM wallet_transactions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30`,
    [req.user.id]
  );

  const ledgerRes = await query(
    `SELECT id, entry_type, amount_inr, direction, description, created_at
     FROM ledger_entries
     WHERE user_id = $1 AND entry_type IN ('wallet_topup', 'male_call_debit', 'admin_adjustment')
     ORDER BY created_at DESC
     LIMIT 40`,
    [req.user.id]
  );

  res.json({
    walletBalance: Number(balance.toFixed(2)),
    callRatePerMinute: ratePerMin,
    availableMinutes: ratePerMin > 0 ? Math.floor(balance / ratePerMin) : 0,
    packs: WALLET_PACKS.map((p) => ({
      ...p,
      minutes: ratePerMin > 0 ? Number(((p.amountInr + p.bonusInr) / ratePerMin).toFixed(1)) : 0,
    })),
    gatewayMode: config.isRazorpayLive ? 'razorpay_live' : 'sandbox_verified',
    transactions: txRes.rows.map((t) => ({
      id: t.id,
      orderId: t.order_id,
      paymentId: t.gateway_payment_id,
      amountInr: Number(t.amount_inr),
      totalCreditInr: Number(t.total_credit_inr),
      status: t.status,
      paymentMethod: t.payment_method,
      createdAt: t.created_at,
    })),
    ledger: ledgerRes.rows.map((l) => ({
      id: l.id,
      entryType: l.entry_type,
      amountInr: Number(l.amount_inr),
      direction: l.direction,
      description: l.description,
      createdAt: l.created_at,
    })),
  });
});

// POST /api/wallet/create-order — Initiate wallet recharge (min ₹30 = 1 minute)
router.post('/create-order', authenticate, requireRole('male'), async (req, res) => {
  try {
    const ratePerMin = Number(await getSetting('call_rate_per_minute', '30', query));
    const amountInr = Number(req.body?.amountInr);
    if (!Number.isFinite(amountInr) || amountInr < ratePerMin || amountInr > 50000) {
      return res.status(400).json({
        error: `Minimum wallet recharge is ₹${ratePerMin} (1 minute of calling). Maximum is ₹50,000.`,
      });
    }

    const amountPaise = Math.round(amountInr * 100);
    let orderId;
    let provider = 'sandbox';

    if (config.isRazorpayLive) {
      const auth = Buffer.from(`${config.razorpayKeyId}:${config.razorpayKeySecret}`).toString('base64');
      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt: `cupid_wlt_${req.user.public_id}_${Date.now()}`,
          notes: { userId: String(req.user.id), type: 'wallet_topup' },
        }),
      });
      if (!rzpRes.ok) {
        const errBody = await rzpRes.text();
        throw new Error(`Razorpay wallet order failed: ${errBody}`);
      }
      const rzpOrder = await rzpRes.json();
      orderId = rzpOrder.id;
      provider = 'razorpay';
    } else {
      orderId = `wlt_sbx_${crypto.randomBytes(6).toString('hex')}`;
    }

    await query(
      `INSERT INTO wallet_transactions (order_id, provider, user_id, amount_inr, bonus_inr, total_credit_inr, status)
       VALUES ($1, $2, $3, $4, 0, $4, 'created')`,
      [orderId, provider, req.user.id, amountInr]
    );

    res.status(201).json({
      orderId,
      provider,
      amountInr,
      amountPaise,
      currency: 'INR',
      keyId: config.isRazorpayLive ? config.razorpayKeyId : 'rzp_sandbox_cupid_demo',
    });
  } catch (err) {
    console.error('Wallet create-order error:', err);
    res.status(500).json({ error: err.message || 'Could not initiate wallet recharge' });
  }
});

// POST /api/wallet/verify-payment — Backend HMAC verification + Atomic wallet credit
router.post('/verify-payment', authenticate, requireRole('male'), async (req, res) => {
  try {
    const { orderId, paymentId, signature, paymentMethod, simulatePaymentMethod } = req.body || {};
    const method = String(paymentMethod || simulatePaymentMethod || 'upi').slice(0, 32);
    if (!orderId) {
      return res.status(400).json({ error: 'orderId is required' });
    }

    const txRes = await query(
      `SELECT * FROM wallet_transactions WHERE order_id = $1 AND user_id = $2`,
      [orderId, req.user.id]
    );
    const tx = txRes.rows[0];
    if (!tx) {
      return res.status(404).json({ error: 'Wallet order not found' });
    }
    if (tx.status === 'paid') {
      const uRes = await query('SELECT wallet_balance FROM users WHERE id = $1', [req.user.id]);
      return res.json({
        message: 'Wallet already recharged',
        walletBalance: Number(uRes.rows[0]?.wallet_balance || 0),
      });
    }
    if (tx.status === 'refunded') {
      return res.status(409).json({ error: 'This payment order was refunded and cannot be re-verified.' });
    }

    let verifiedPaymentId = paymentId;
    let verifiedSignature = signature;

    if (tx.provider === 'razorpay') {
      if (!paymentId || !signature) {
        return res.status(400).json({ error: 'Missing payment verification signature' });
      }
      const expected = crypto
        .createHmac('sha256', config.razorpayKeySecret)
        .update(`${orderId}|${paymentId}`)
        .digest('hex');
      if (!safeEqualHex(expected, signature)) {
        await query(`UPDATE wallet_transactions SET status = 'failed' WHERE id = $1 AND status = 'created'`, [tx.id]);
        return res.status(400).json({ error: 'Payment signature mismatch' });
      }
    } else {
      verifiedPaymentId = paymentId || `pay_wlt_${crypto.randomBytes(6).toString('hex')}`;
      const expected = crypto
        .createHmac('sha256', config.jwtSecret)
        .update(`${orderId}|${verifiedPaymentId}`)
        .digest('hex');
      if (signature && !safeEqualHex(expected, signature)) {
        return res.status(400).json({ error: 'Sandbox signature mismatch' });
      }
      verifiedSignature = expected;
    }

    const result = await withTransaction(async (client) => {
      // Atomic idempotency guard: prevents double-crediting under concurrent verify calls
      const locked = await client.query(
        `UPDATE wallet_transactions
         SET gateway_payment_id = $1, gateway_signature = $2, status = 'paid',
             payment_method = $3, verified_at = NOW()
         WHERE id = $4 AND status NOT IN ('paid', 'refunded')
         RETURNING id`,
        [verifiedPaymentId, verifiedSignature, method, tx.id]
      );
      if (!locked.rows[0]) {
        const cur = await client.query('SELECT wallet_balance FROM users WHERE id = $1', [req.user.id]);
        return { duplicate: true, balance: Number(cur.rows[0]?.wallet_balance || 0) };
      }

      const uUpd = await client.query(
        `UPDATE users
         SET wallet_balance = wallet_balance + $1, updated_at = NOW()
         WHERE id = $2
         RETURNING wallet_balance`,
        [tx.total_credit_inr, req.user.id]
      );

      await client.query(
        `INSERT INTO ledger_entries (entry_type, user_id, amount_inr, direction, description)
         VALUES ('wallet_topup', $1, $2, 'credit', $3)`,
        [
          req.user.id,
          tx.total_credit_inr,
          `Call Wallet recharge ₹${Number(tx.total_credit_inr).toFixed(0)} (${req.user.public_id}, ${method.toUpperCase()})`,
        ]
      );

      return { duplicate: false, balance: Number(uUpd.rows[0].wallet_balance) };
    });

    if (result.duplicate) {
      return res.json({
        message: 'Wallet already recharged',
        walletBalance: Number(result.balance.toFixed(2)),
      });
    }
    const newBalance = result.balance;

    res.json({
      message: `₹${Number(tx.total_credit_inr).toLocaleString('en-IN')} added to your Call Wallet!`,
      walletBalance: Number(newBalance.toFixed(2)),
      paymentId: verifiedPaymentId,
    });
  } catch (err) {
    console.error('Wallet verify-payment error:', err);
    res.status(500).json({ error: err.message || 'Could not verify wallet payment' });
  }
});

// POST /api/wallet/mark-failed — Records a cancelled or gateway-failed order honestly
router.post('/mark-failed', authenticate, requireRole('male'), async (req, res) => {
  const orderId = String(req.body?.orderId || '').trim();
  if (!orderId) return res.status(400).json({ error: 'orderId is required' });
  const upd = await query(
    `UPDATE wallet_transactions SET status = 'failed' WHERE order_id = $1 AND user_id = $2 AND status = 'created' RETURNING id`,
    [orderId, req.user.id]
  );
  res.json({ updated: Boolean(upd.rows[0]) });
});

export default router;
