export function calculateAge(dobString) {
  const dob = new Date(dobString);
  if (Number.isNaN(dob.getTime())) return -1;
  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const m = today.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) {
    age--;
  }
  return age;
}

export function isAdult(dobString) {
  const age = calculateAge(dobString);
  return age >= 18 && age <= 100;
}

export function formatSeconds(totalSeconds) {
  const s = Math.max(0, Math.floor(Number(totalSeconds || 0)));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export async function getActiveSubscription(userId, queryFn) {
  // Automatically mark expired subscriptions
  await queryFn(
    `UPDATE subscriptions
     SET status = 'expired', updated_at = NOW()
     WHERE user_id = $1 AND status = 'active' AND expires_at <= NOW()`,
    [userId]
  );

  // Automatically mark exhausted subscriptions
  await queryFn(
    `UPDATE subscriptions
     SET status = 'exhausted', updated_at = NOW()
     WHERE user_id = $1 AND status = 'active' AND remaining_seconds <= 0`,
    [userId]
  );

  const res = await queryFn(
    `SELECT s.*, p.code AS plan_code, p.duration_days, p.included_hours
     FROM subscriptions s
     JOIN subscription_plans p ON p.id = s.plan_id
     WHERE s.user_id = $1 AND s.status = 'active' AND s.expires_at > NOW() AND s.remaining_seconds > 0
     ORDER BY s.expires_at DESC
     LIMIT 1`,
    [userId]
  );
  return res.rows[0] || null;
}

export async function getSetting(key, fallback, queryFn) {
  const res = await queryFn('SELECT value FROM platform_settings WHERE key = $1', [key]);
  return res.rows[0]?.value ?? fallback;
}
