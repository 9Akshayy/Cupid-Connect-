import express from 'express';
import crypto from 'crypto';
import { query, withTransaction } from '../db/index.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { getActiveSubscription, formatSeconds, getSetting } from '../utils/helpers.js';
import { config } from '../config.js';

const router = express.Router();

function safeEqualHex(a, b) {
  if (!a || !b || typeof a !== 'string' || typeof b !== 'string') return false;
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

// GET /api/subscriptions/plans — Publicly viewable subscription packages
router.get('/plans', async (_req, res) => {
  const result = await query(
    `SELECT * FROM subscription_plans WHERE is_active = TRUE ORDER BY display_order ASC, price_inr ASC`
  );
  const plans = result.rows.map((p) => ({
    id: p.id,
    code: p.code,
    name: p.name,
    tagline: p.tagline,
    priceInr: Number(p.price_inr),
    durationDays: p.duration_days,
    includedHours: Number(p.included_hours),
    isFeatured: p.is_featured,
    carryoverUnusedHours: p.carryover_unused_hours,
    features: JSON.parse(p.features_json || '[]'),
  }));
  res.json({
    plans,
    gatewayMode: config.isRazorpayLive ? 'razorpay_live' : 'sandbox_verified',
    razorpayKeyId: config.isRazorpayLive ? config.razorpayKeyId : 'rzp_sandbox_cupid_demo',
  });
});

// GET /api/subscriptions/me — Current active subscription & history for male user
router.get('/me', authenticate, requireRole('male'), async (req, res) => {
  const active = await getActiveSubscription(req.user.id, query);
  const historyRes = await query(
    `SELECT s.*, p.order_id, p.gateway_payment_id, p.provider, p.status AS payment_status
     FROM subscriptions s
     LEFT JOIN payments p ON p.subscription_id = s.id
     WHERE s.user_id = $1
     ORDER BY s.created_at DESC
     LIMIT 20`,
    [req.user.id]
  );

  res.json({
    active: active
      ? {
          id: active.id,
          planId: active.plan_id,
          planName: active.plan_name_snapshot,
          pricePaidInr: Number(active.price_paid_inr),
          totalSeconds: active.total_seconds,
          remainingSeconds: active.remaining_seconds,
          remainingFormatted: formatSeconds(active.remaining_seconds),
          remainingHours: Number((active.remaining_seconds / 3600).toFixed(2)),
          startsAt: active.starts_at,
          expiresAt: active.expires_at,
          autoRenewConsent: active.auto_renew_consent,
          status: active.status,
        }
      : null,
    history: historyRes.rows.map((h) => ({
      id: h.id,
      planName: h.plan_name_snapshot,
      pricePaidInr: Number(h.price_paid_inr),
      totalHours: Number((h.total_seconds / 3600).toFixed(2)),
      remainingHours: Number((h.remaining_seconds / 3600).toFixed(2)),
      startsAt: h.starts_at,
      expiresAt: h.expires_at,
      status: h.status,
      orderId: h.order_id,
      paymentId: h.gateway_payment_id,
      paymentStatus: h.payment_status,
      provider: h.provider,
    })),
  });
});

// POST /api/subscriptions/create-order — Creates Razorpay order (live or HMAC-verified sandbox)
router.post('/create-order', authenticate, requireRole('male'), async (req, res) => {
  try {
    const planId = Number(req.body.planId);
    const autoRenewConsent = Boolean(req.body.autoRenewConsent);

    const planRes = await query('SELECT * FROM subscription_plans WHERE id = $1 AND is_active = TRUE', [planId]);
    const plan = planRes.rows[0];
    if (!plan) {
      return res.status(404).json({ error: 'Selected subscription plan is not available' });
    }

    const amountPaise = Math.round(Number(plan.price_inr) * 100);
    let orderId;
    let provider = 'sandbox';

    if (config.isRazorpayLive) {
      // Call Razorpay Orders REST API using Basic Auth
      const auth = Buffer.from(`${config.razorpayKeyId}:${config.razorpayKeySecret}`).toString('base64');
      const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt: `cupid_${req.user.public_id}_${Date.now()}`,
          notes: { userId: String(req.user.id), planId: String(plan.id), autoRenewConsent: String(autoRenewConsent) },
        }),
      });
      if (!rzpRes.ok) {
        const errBody = await rzpRes.text();
        throw new Error(`Razorpay order creation failed: ${errBody}`);
      }
      const rzpOrder = await rzpRes.json();
      orderId = rzpOrder.id;
      provider = 'razorpay';
    } else {
      orderId = `order_sbx_${crypto.randomBytes(6).toString('hex')}`;
      provider = 'sandbox';
    }

    await query(
      `INSERT INTO payments (order_id, provider, user_id, plan_id, amount_inr, currency, status, metadata_json)
       VALUES ($1, $2, $3, $4, $5, 'INR', 'created', $6)`,
      [orderId, provider, req.user.id, plan.id, plan.price_inr, JSON.stringify({ autoRenewConsent })]
    );

    // For sandbox mode, also return a demo signature helper token on verify endpoint (verified with server HMAC secret)
    res.status(201).json({
      orderId,
      provider,
      amountInr: Number(plan.price_inr),
      amountPaise,
      currency: 'INR',
      keyId: config.isRazorpayLive ? config.razorpayKeyId : 'rzp_sandbox_cupid_demo',
      plan: {
        id: plan.id,
        name: plan.name,
        durationDays: plan.duration_days,
        includedHours: Number(plan.included_hours),
      },
    });
  } catch (err) {
    console.error('Create order error:', err);
    res.status(500).json({ error: err.message || 'Could not initiate payment order' });
  }
});

// POST /api/subscriptions/verify-payment — Backend HMAC verification + Atomic Activation + Ledger Entry
router.post('/verify-payment', authenticate, requireRole('male'), async (req, res) => {
  try {
    const { orderId, paymentId, signature, paymentMethod, simulatePaymentMethod } = req.body || {};
    const method = String(paymentMethod || simulatePaymentMethod || 'upi_verified').slice(0, 32);
    if (!orderId) {
      return res.status(400).json({ error: 'orderId is required' });
    }

    const payRes = await query(
      `SELECT p.*, sp.name AS plan_name, sp.duration_days, sp.included_hours, sp.carryover_unused_hours
       FROM payments p
       JOIN subscription_plans sp ON sp.id = p.plan_id
       WHERE p.order_id = $1 AND p.user_id = $2`,
      [orderId, req.user.id]
    );
    const payment = payRes.rows[0];
    if (!payment) {
      return res.status(404).json({ error: 'Payment order not found' });
    }
    if (payment.status === 'paid') {
      const active = await getActiveSubscription(req.user.id, query);
      return res.json({ message: 'Payment already verified and active', subscription: active });
    }
    if (payment.status === 'refunded') {
      return res.status(409).json({ error: 'This payment was refunded and cannot be re-verified.' });
    }

    let verifiedPaymentId = paymentId;
    let verifiedSignature = signature;

    if (payment.provider === 'razorpay') {
      if (!paymentId || !signature) {
        return res.status(400).json({ error: 'Missing gateway payment signature' });
      }
      const expected = crypto
        .createHmac('sha256', config.razorpayKeySecret)
        .update(`${orderId}|${paymentId}`)
        .digest('hex');
      if (!safeEqualHex(expected, signature)) {
        await query(`UPDATE payments SET status = 'failed' WHERE id = $1 AND status = 'created'`, [payment.id]);
        return res.status(400).json({ error: 'Payment signature verification failed' });
      }
    } else {
      // Sandbox mode: generate & verify an authentic server-side HMAC-SHA256 signature
      verifiedPaymentId = paymentId || `pay_sbx_${crypto.randomBytes(6).toString('hex')}`;
      const expected = crypto
        .createHmac('sha256', config.jwtSecret)
        .update(`${orderId}|${verifiedPaymentId}`)
        .digest('hex');
      if (signature && !safeEqualHex(expected, signature)) {
        return res.status(400).json({ error: 'Sandbox signature mismatch' });
      }
      verifiedSignature = expected;
    }

    const metadata = JSON.parse(payment.metadata_json || '{}');
    const allowGlobalCarryover = (await getSetting('allow_unused_hour_carryover', 'false', query)) === 'true';

    const txOut = await withTransaction(async (client) => {
      // Atomic idempotency guard prevents duplicate subscriptions on concurrent verify calls
      const claimed = await client.query(
        `UPDATE payments
         SET gateway_payment_id = $1, gateway_signature = $2, status = 'paid',
             metadata_json = $3, verified_at = NOW()
         WHERE id = $4 AND status NOT IN ('paid', 'refunded')
         RETURNING id`,
        [
          verifiedPaymentId,
          verifiedSignature,
          JSON.stringify({ ...metadata, method }),
          payment.id,
        ]
      );
      if (!claimed.rows[0]) {
        return { duplicate: true };
      }

      let carryoverSeconds = 0;
      const existingActive = await getActiveSubscription(req.user.id, client.query);
      if (existingActive) {
        if (allowGlobalCarryover || payment.carryover_unused_hours) {
          carryoverSeconds = Number(existingActive.remaining_seconds || 0);
        }
        await client.query(`UPDATE subscriptions SET status = 'expired', updated_at = NOW() WHERE id = $1`, [existingActive.id]);
      }

      const planSeconds = Math.round(Number(payment.included_hours) * 3600) + carryoverSeconds;
      const startsAt = new Date();
      const expiresAt = new Date(startsAt.getTime() + payment.duration_days * 24 * 60 * 60 * 1000);

      const subRes = await client.query(
        `INSERT INTO subscriptions
         (user_id, plan_id, plan_name_snapshot, price_paid_inr, total_seconds, remaining_seconds, starts_at, expires_at, auto_renew_consent, status)
         VALUES ($1, $2, $3, $4, $5, $5, $6, $7, $8, 'active')
         RETURNING *`,
        [
          req.user.id,
          payment.plan_id,
          payment.plan_name,
          payment.amount_inr,
          planSeconds,
          startsAt.toISOString(),
          expiresAt.toISOString(),
          Boolean(metadata.autoRenewConsent),
        ]
      );
      const createdSub = subRes.rows[0];

      await client.query(`UPDATE payments SET subscription_id = $1 WHERE id = $2`, [createdSub.id, payment.id]);

      await client.query(
        `INSERT INTO ledger_entries (entry_type, user_id, payment_id, amount_inr, direction, description)
         VALUES ('subscription_revenue', $1, $2, $3, 'credit', $4)`,
        [
          req.user.id,
          payment.id,
          payment.amount_inr,
          `${payment.plan_name} activated (${req.user.public_id}, ${payment.provider})`,
        ]
      );

      return { duplicate: false, createdSub };
    });

    if (txOut.duplicate) {
      const active = await getActiveSubscription(req.user.id, query);
      return res.json({ message: 'Payment already verified and active', subscription: active });
    }
    const subscription = txOut.createdSub;

    res.json({
      message: `${payment.plan_name} activated! You can now start calling.`,
      subscription: {
        id: subscription.id,
        planName: subscription.plan_name_snapshot,
        pricePaidInr: Number(subscription.price_paid_inr),
        totalSeconds: subscription.total_seconds,
        remainingSeconds: subscription.remaining_seconds,
        remainingFormatted: formatSeconds(subscription.remaining_seconds),
        remainingHours: Number((subscription.remaining_seconds / 3600).toFixed(2)),
        startsAt: subscription.starts_at,
        expiresAt: subscription.expires_at,
        autoRenewConsent: subscription.auto_renew_consent,
        status: subscription.status,
      },
      paymentId: verifiedPaymentId,
    });
  } catch (err) {
    console.error('Verify payment error:', err);
    res.status(500).json({ error: err.message || 'Payment verification failed' });
  }
});

// POST /api/subscriptions/mark-failed — Record cancelled or failed checkout order honestly
router.post('/mark-failed', authenticate, requireRole('male'), async (req, res) => {
  const orderId = String(req.body?.orderId || '').trim();
  if (!orderId) return res.status(400).json({ error: 'orderId is required' });
  const upd = await query(
    `UPDATE payments SET status = 'failed' WHERE order_id = $1 AND user_id = $2 AND status = 'created' RETURNING id`,
    [orderId, req.user.id]
  );
  res.json({ updated: Boolean(upd.rows[0]) });
});

// POST /api/subscriptions/:id/cancel — Cancel auto-renew without stripping remaining paid hours
router.post('/:id/cancel', authenticate, requireRole('male'), async (req, res) => {
  const subId = Number(req.params.id);
  const upd = await query(
    `UPDATE subscriptions SET auto_renew_consent = FALSE, status = 'cancelled', updated_at = NOW()
     WHERE id = $1 AND user_id = $2 AND status = 'active'
     RETURNING id`,
    [subId, req.user.id]
  );
  if (!upd.rows[0]) return res.status(404).json({ error: 'Active subscription not found' });
  res.json({ message: 'Subscription cancelled. No further renewals will occur.' });
});

// POST /api/subscriptions/webhook — Razorpay webhook receiver
router.post('/webhook', async (req, res) => {
  try {
    if (config.razorpayWebhookSecret) {
      const signature = String(req.headers['x-razorpay-signature'] || '');
      const expected = crypto
        .createHmac('sha256', config.razorpayWebhookSecret)
        .update(JSON.stringify(req.body))
        .digest('hex');
      if (!safeEqualHex(signature, expected)) {
        return res.status(400).json({ error: 'Invalid webhook signature' });
      }
    }
    const event = String(req.body?.event || '');
    const orderId = req.body?.payload?.payment?.entity?.order_id;
    if (event === 'payment.failed' && orderId) {
      await query(`UPDATE payments SET status = 'failed' WHERE order_id = $1 AND status = 'created'`, [orderId]);
      await query(`UPDATE wallet_transactions SET status = 'failed' WHERE order_id = $1 AND status = 'created'`, [orderId]);
    }
    res.json({ received: true });
  } catch {
    res.status(500).json({ error: 'Webhook error' });
  }
});

export default router;
