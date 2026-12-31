import bcrypt from 'bcryptjs';
import { query, generatePublicId } from './index.js';

export async function seedDatabase() {
  // 1. Seed platform settings
  const defaultSettings = [
    ['call_rate_per_minute', '30', 'Amount charged to male callers in INR per connected minute'],
    ['default_female_rate_per_minute', '30', 'Default host payout rate in INR per connected minute'],
    ['min_withdrawal_inr', '500', 'Minimum withdrawal amount for female hosts in INR'],
    ['allow_unused_hour_carryover', 'false', 'Whether unused subscription hours roll over on renewal'],
    ['platform_brand_name', 'CupidConnect', 'Displayed brand name across apps'],
    ['fair_usage_warning_minutes', '100', 'Admin economics alert threshold for connected minutes per ₹499 plan'],
    ['business_model_mode', 'hybrid_sustainable', 'Economics mode: subscription_only or hybrid_sustainable (with fair-usage monitoring & host payout pool)'],
    ['max_single_call_minutes', '60', 'Safety cap per single call session in minutes'],
    ['call_ring_timeout_seconds', '45', 'Seconds before an unanswered incoming call automatically expires as missed'],
    ['min_supported_app_version', '1.0.0', 'Minimum supported mobile app version'],
    ['latest_app_version', '1.0.1', 'Latest released mobile app version'],
  ];

  for (const [key, value, description] of defaultSettings) {
    await query(
      `INSERT INTO platform_settings (key, value, description)
       VALUES ($1, $2, $3)
       ON CONFLICT (key) DO NOTHING`,
      [key, value, description]
    );
  }

  // 2. Seed subscription plans
  const planCheck = await query('SELECT COUNT(*)::int AS cnt FROM subscription_plans');
  if (planCheck.rows[0].cnt === 0) {
    const plans = [
      {
        code: 'starter_trial',
        name: 'Starter Pass',
        tagline: 'Try private audio & video calling',
        price_inr: 199,
        duration_days: 7,
        included_hours: 15,
        is_featured: false,
        display_order: 1,
        features: [
          '15 connected conversation hours',
          '7 days validity',
          'Private Video & Audio Calling',
          'Access to verified profiles',
        ],
      },
      {
        code: 'premium_monthly',
        name: 'Premium Monthly Membership',
        tagline: 'Most Popular • Best Value for Regular Conversations',
        price_inr: 499,
        duration_days: 30,
        included_hours: 145,
        is_featured: true,
        display_order: 2,
        features: [
          '145 connected conversation hours',
          '30 days full validity',
          'Private HD Video Calling',
          'Private Crystal Audio Calling',
          'Full access to verified girls & mature women',
          'Complete Call History & Live Hour Tracker',
          'Subscription Dashboard — No auto-renewal',
        ],
      },
      {
        code: 'vip_quarterly',
        name: 'Royal 90-Day Pass',
        tagline: 'Extended access with priority discovery',
        price_inr: 1299,
        duration_days: 90,
        included_hours: 435,
        is_featured: false,
        display_order: 3,
        features: [
          '435 connected conversation hours',
          '90 days validity',
          'Priority call routing',
          'Private Video & Audio Calling',
          'Dedicated support & dispute review',
        ],
      },
    ];

    for (const p of plans) {
      await query(
        `INSERT INTO subscription_plans
         (code, name, tagline, price_inr, duration_days, included_hours, is_featured, is_active, features_json, display_order)
         VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, $8, $9)`,
        [
          p.code,
          p.name,
          p.tagline,
          p.price_inr,
          p.duration_days,
          p.included_hours,
          p.is_featured,
          JSON.stringify(p.features),
          p.display_order,
        ]
      );
    }
  }

  // 3. Seed default admin account if none exist
  const userCheck = await query('SELECT COUNT(*)::int AS cnt FROM users');
  if (userCheck.rows[0].cnt > 0) {
    return;
  }

  const adminPass = await bcrypt.hash(process.env.INITIAL_ADMIN_PASSWORD || 'Admin@123', 10);
  const demoPass = await bcrypt.hash('Pass@123', 10);
  const secAns = await bcrypt.hash('mumbai', 10);

  // Admin
  const adminId = await generatePublicId('admin');
  await query(
    `INSERT INTO users (public_id, username, password_hash, role, full_name, date_of_birth, gender, city, bio, security_question, security_answer_hash, status)
     VALUES ($1, 'superadmin', $2, 'admin', 'CupidConnect Super Admin', '1990-01-15', 'male', 'Mumbai', 'Platform operations administrator', 'Which city is your headquarters?', $3, 'active')`,
    [adminId, adminPass, secAns]
  );

  // Only seed sample accounts/history when explicitly enabled or outside production
  const shouldSeedDemo =
    process.env.SEED_DEMO_DATA === 'true' ||
    (process.env.NODE_ENV !== 'production' && process.env.SEED_DEMO_DATA !== 'false');
  if (!shouldSeedDemo) {
    console.log('[DB] Production mode: seeded settings, plans, and superadmin only (no dummy users/calls).');
    return;
  }

  // Male User 1 (no active subscription initially so user can immediately test auto-popup!)
  const male1PubId = await generatePublicId('male');
  const male1Res = await query(
    `INSERT INTO users (public_id, username, password_hash, role, full_name, date_of_birth, gender, city, photo_url, bio, security_question, security_answer_hash, status)
     VALUES ($1, 'rohan', $2, 'male', 'Rohan Kulkarni', '1996-05-14', 'male', 'Mumbai', '/avatars/male_1.jpg', 'Product designer from Bandra who loves late-night music and genuine conversations.', 'What is your favorite city?', $3, 'active')
     RETURNING id`,
    [male1PubId, demoPass, secAns]
  );

  // Male User 2 (already has an active ₹499 subscription + ₹600 wallet for instant live call testing!)
  const male2PubId = await generatePublicId('male');
  const male2Res = await query(
    `INSERT INTO users (public_id, username, password_hash, role, full_name, date_of_birth, gender, city, photo_url, bio, security_question, security_answer_hash, wallet_balance, status)
     VALUES ($1, 'arjun', $2, 'male', 'Arjun Mehta', '1993-08-22', 'male', 'Pune', '/avatars/male_2.jpg', 'Architect who enjoys travel stories, coffee chats, and good cinema.', 'What is your favorite city?', $3, 600.00, 'active')
     RETURNING id`,
    [male2PubId, demoPass, secAns]
  );

  // Female Hosts (2 young adult + 2 mature women + 1 pending approval for admin queue demo)
  const hosts = [
    {
      username: 'ananya',
      full_name: 'Ananya Sharma',
      dob: '2002-03-19',
      city: 'Mumbai',
      photo_url: '/avatars/female_1.jpg',
      bio: 'Warm listener from Andheri West. Let us talk travel, indie playlists, and Mumbai monsoons.',
      category: 'young_adult',
      languages: 'English, Hindi, Marathi',
      interests: 'Music, Cafes, Movies',
      rate: 30,
      is_online: true,
      approval_status: 'approved',
      id_verified: true,
      upi_id: 'ananya.sharma@okaxis',
      balance: 1800,
      total_earnings: 4200,
      total_seconds: 8400,
    },
    {
      username: 'kavya',
      full_name: 'Kavya Nair',
      dob: '1999-11-08',
      city: 'Mumbai',
      photo_url: '/avatars/female_2.jpg',
      bio: 'Friendly fashion stylist from Powai. Always up for light banter and honest life talks.',
      category: 'young_adult',
      languages: 'English, Hindi, Malayalam',
      interests: 'Fashion, Art, Fitness',
      rate: 30,
      is_online: true,
      approval_status: 'approved',
      id_verified: true,
      upi_id: 'kavya.nair@ybl',
      balance: 900,
      total_earnings: 2100,
      total_seconds: 4200,
    },
    {
      username: 'meera',
      full_name: 'Meera Deshmukh',
      dob: '1988-06-25',
      city: 'Mumbai',
      photo_url: '/avatars/female_3.jpg',
      bio: 'Poised, warm & mature companion from Juhu. Thoughtful conversations, zero judgment, genuine comfort.',
      category: 'mature',
      languages: 'Hindi, Marathi, English',
      interests: 'Literature, Classical Music, Wellness',
      rate: 30,
      is_online: true,
      approval_status: 'approved',
      id_verified: true,
      upi_id: 'meera.d@okhdfcbank',
      balance: 2700,
      total_earnings: 6300,
      total_seconds: 12600,
    },
    {
      username: 'sunita',
      full_name: 'Sunita Kapoor',
      dob: '1984-01-12',
      city: 'Navi Mumbai',
      photo_url: '/avatars/female_4.jpg',
      bio: 'Graceful mature host from Vashi. Come unwind after a long day with calm, heartfelt conversation.',
      category: 'mature',
      languages: 'Hindi, Punjabi, English',
      interests: 'Cooking, Travel, Spirituality',
      rate: 30,
      is_online: false,
      approval_status: 'approved',
      id_verified: true,
      upi_id: 'sunita.kapoor@paytm',
      balance: 1200,
      total_earnings: 2400,
      total_seconds: 4800,
    },
    {
      username: 'riya',
      full_name: 'Riya Verma',
      dob: '2000-09-02',
      city: 'Thane',
      photo_url: '/avatars/female_5.jpg',
      bio: 'Creative storyteller waiting for identity verification approval.',
      category: 'young_adult',
      languages: 'Hindi, English',
      interests: 'Books, Photography',
      rate: 30,
      is_online: false,
      approval_status: 'pending',
      id_verified: false,
      upi_id: 'riya.verma@okicici',
      balance: 0,
      total_earnings: 0,
      total_seconds: 0,
    },
  ];

  const hostIds = {};
  for (const h of hosts) {
    const pubId = await generatePublicId('female');
    const uRes = await query(
      `INSERT INTO users (public_id, username, password_hash, role, full_name, date_of_birth, gender, city, photo_url, bio, security_question, security_answer_hash, status)
       VALUES ($1, $2, $3, 'female', $4, $5, 'female', $6, $7, $8, 'What is your favorite city?', $9, 'active')
       RETURNING id`,
      [pubId, h.username, demoPass, h.full_name, h.dob, h.city, h.photo_url, h.bio, secAns]
    );
    const uid = uRes.rows[0].id;
    hostIds[h.username] = uid;

    await query(
      `INSERT INTO female_profiles
       (user_id, category, languages, interests, rate_per_minute, approval_status, id_verified, consent_accepted, consent_accepted_at, is_online, payout_method, upi_id, available_balance, total_earnings, total_connected_seconds, last_seen_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, NOW(), $8, 'upi', $9, $10, $11, $12, NOW())`,
      [
        uid,
        h.category,
        h.languages,
        h.interests,
        h.rate,
        h.approval_status,
        h.id_verified,
        h.is_online,
        h.upi_id,
        h.balance,
        h.total_earnings,
        h.total_seconds,
      ]
    );
  }

  // Give Male 2 (Arjun) an active Premium Monthly Membership (₹499 / 30 days / 145 hrs)
  const premiumPlanRes = await query("SELECT * FROM subscription_plans WHERE code = 'premium_monthly'");
  const premiumPlan = premiumPlanRes.rows[0];
  const male2Id = male2Res.rows[0].id;
  const totalSecs = Math.round(Number(premiumPlan.included_hours) * 3600);
  const subRes = await query(
    `INSERT INTO subscriptions
     (user_id, plan_id, plan_name_snapshot, price_paid_inr, total_seconds, remaining_seconds, starts_at, expires_at, auto_renew_consent, status)
     VALUES ($1, $2, $3, $4, $5, $6, NOW() - INTERVAL '2 days', NOW() + INTERVAL '28 days', FALSE, 'active')
     RETURNING id`,
    [male2Id, premiumPlan.id, premiumPlan.name, premiumPlan.price_inr, totalSecs, totalSecs - 1800]
  );
  const payRes = await query(
    `INSERT INTO payments
     (order_id, gateway_payment_id, gateway_signature, provider, user_id, plan_id, subscription_id, amount_inr, currency, status, verified_at)
     VALUES ('order_seed_arjun_499', 'pay_seed_arjun_499', 'sig_verified_seed', 'sandbox', $1, $2, $3, 499.00, 'INR', 'paid', NOW() - INTERVAL '2 days')
     RETURNING id`,
    [male2Id, premiumPlan.id, subRes.rows[0].id]
  );

  await query(
    `INSERT INTO ledger_entries (entry_type, user_id, payment_id, amount_inr, direction, description, created_at)
     VALUES ('subscription_revenue', $1, $2, 499.00, 'credit', 'Premium Monthly Membership purchase by Arjun Mehta', NOW() - INTERVAL '2 days')`,
    [male2Id, payRes.rows[0].id]
  );

  // Give Male 1 (Rohan) an expired subscription so his history looks rich & shows renewal prompt
  const male1Id = male1Res.rows[0].id;
  const starterPlan = (await query("SELECT * FROM subscription_plans WHERE code = 'starter_trial'")).rows[0];
  await query(
    `INSERT INTO subscriptions
     (user_id, plan_id, plan_name_snapshot, price_paid_inr, total_seconds, remaining_seconds, starts_at, expires_at, auto_renew_consent, status)
     VALUES ($1, $2, $3, $4, $5, 0, NOW() - INTERVAL '15 days', NOW() - INTERVAL '8 days', FALSE, 'expired')`,
    [male1Id, starterPlan.id, starterPlan.name, starterPlan.price_inr, 15 * 3600]
  );
  const pay2Res = await query(
    `INSERT INTO payments
     (order_id, gateway_payment_id, gateway_signature, provider, user_id, plan_id, amount_inr, currency, status, verified_at)
     VALUES ('order_seed_rohan_199', 'pay_seed_rohan_199', 'sig_verified_seed', 'sandbox', $1, $2, 199.00, 'INR', 'paid', NOW() - INTERVAL '15 days')
     RETURNING id`,
    [male1Id, starterPlan.id]
  );
  await query(
    `INSERT INTO ledger_entries (entry_type, user_id, payment_id, amount_inr, direction, description, created_at)
     VALUES ('subscription_revenue', $1, $2, 199.00, 'credit', 'Starter Pass purchase by Rohan Kulkarni', NOW() - INTERVAL '15 days')`,
    [male1Id, pay2Res.rows[0].id]
  );

  // Seed historical calls & host earnings
  const sampleCalls = [
    {
      uuid: 'call-seed-001',
      male: male2Id,
      female: hostIds.ananya,
      sub: subRes.rows[0].id,
      type: 'video',
      status: 'completed',
      seconds: 600,
      earned: 300,
      offset: "NOW() - INTERVAL '1 day 4 hours'",
    },
    {
      uuid: 'call-seed-002',
      male: male2Id,
      female: hostIds.meera,
      sub: subRes.rows[0].id,
      type: 'audio',
      status: 'completed',
      seconds: 1200,
      earned: 600,
      offset: "NOW() - INTERVAL '18 hours'",
    },
    {
      uuid: 'call-seed-003',
      male: male2Id,
      female: hostIds.kavya,
      sub: subRes.rows[0].id,
      type: 'video',
      status: 'rejected',
      seconds: 0,
      earned: 0,
      offset: "NOW() - INTERVAL '6 hours'",
    },
    {
      uuid: 'call-seed-004',
      male: male1Id,
      female: hostIds.sunita,
      sub: null,
      type: 'audio',
      status: 'completed',
      seconds: 900,
      earned: 450,
      offset: "NOW() - INTERVAL '9 days'",
    },
  ];

  for (const c of sampleCalls) {
    const callRes = await query(
      `INSERT INTO call_sessions
       (call_uuid, male_user_id, female_user_id, subscription_id, call_type, status, rate_per_minute_snapshot, started_at, connected_at, ended_at, connected_seconds, billed_seconds, female_earned_inr, end_reason)
       VALUES ($1, $2, $3, $4, $5, $6, 30.00, ${c.offset}, ${c.seconds > 0 ? c.offset : 'NULL'}, ${c.offset} + INTERVAL '${c.seconds} seconds', $7, $7, $8, $9)
       RETURNING id`,
      [
        c.uuid,
        c.male,
        c.female,
        c.sub,
        c.type,
        c.status,
        c.seconds,
        c.earned,
        c.status === 'rejected' ? 'host_rejected' : 'normal_end',
      ]
    );

    if (c.earned > 0) {
      await query(
        `INSERT INTO ledger_entries (entry_type, user_id, call_session_id, amount_inr, direction, description, created_at)
         VALUES ('host_call_earning', $1, $2, $3, 'credit', $4, ${c.offset})`,
        [
          c.female,
          callRes.rows[0].id,
          c.earned,
          `Connected ${c.type} call earning (${Math.round(c.seconds / 60)} min @ ₹30/min)`,
        ]
      );
    }
  }

  // Seed one pending withdrawal request for Admin dashboard
  await query(
    `INSERT INTO withdrawals (female_user_id, amount_inr, payout_method, payout_destination, status, requested_at)
     VALUES ($1, 1500.00, 'upi', 'meera.d@okhdfcbank', 'pending', NOW() - INTERVAL '5 hours')`,
    [hostIds.meera]
  );
  await query(
    `INSERT INTO withdrawals (female_user_id, amount_inr, payout_method, payout_destination, status, transaction_ref, requested_at, processed_at)
     VALUES ($1, 1200.00, 'upi', 'ananya.sharma@okaxis', 'paid', 'UTR2026121948812', NOW() - INTERVAL '3 days', NOW() - INTERVAL '2 days')`,
    [hostIds.ananya]
  );

  console.log('[DB] Seeded default CupidConnect platform data');
}
