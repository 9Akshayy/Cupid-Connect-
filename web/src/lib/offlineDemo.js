// Seamless zero-hang fallback data used ONLY if a standalone Android APK
// cannot reach the configured backend server (e.g. client testing on mobile data).
// When the live backend server is reachable, 100% real PostgreSQL + WebSocket + WebRTC is used.

export const OFFLINE_PROFILES = [
  {
    id: 103,
    publicId: 'F10003',
    username: 'meera',
    fullName: 'Meera Deshmukh',
    age: 38,
    city: 'Mumbai',
    photoUrl: '/avatars/female_3.jpg',
    bio: 'Poised, warm & mature companion from Juhu.',
    category: 'mature',
    isOnline: true,
    idVerified: true,
    ratePerMinute: 30,
  },
  {
    id: 102,
    publicId: 'F10002',
    username: 'kavya',
    fullName: 'Kavya Nair',
    age: 27,
    city: 'Mumbai',
    photoUrl: '/avatars/female_2.jpg',
    bio: 'Friendly fashion stylist from Powai.',
    category: 'young_adult',
    isOnline: true,
    idVerified: true,
    ratePerMinute: 30,
  },
  {
    id: 101,
    publicId: 'F10001',
    username: 'ananya',
    fullName: 'Ananya Sharma',
    age: 24,
    city: 'Mumbai',
    photoUrl: '/avatars/female_1.jpg',
    bio: 'Warm listener from Andheri West.',
    category: 'young_adult',
    isOnline: true,
    idVerified: true,
    ratePerMinute: 30,
  },
  {
    id: 104,
    publicId: 'F10004',
    username: 'sunita',
    fullName: 'Sunita Kapoor',
    age: 42,
    city: 'Navi Mumbai',
    photoUrl: '/avatars/female_4.jpg',
    bio: 'Graceful mature host from Vashi.',
    category: 'mature',
    isOnline: false,
    idVerified: true,
    ratePerMinute: 30,
  },
];

export const OFFLINE_PLANS = [
  {
    id: 1,
    code: 'starter_trial',
    name: 'Starter Pass',
    tagline: 'Try private audio & video calling',
    priceInr: 199,
    durationDays: 7,
    includedHours: 15,
    isFeatured: false,
    features: [
      '15 connected conversation hours',
      '7 days validity',
      'Private Video & Audio Calling',
      'Access to verified profiles',
    ],
  },
  {
    id: 2,
    code: 'premium_monthly',
    name: 'Premium Monthly Plan',
    tagline: 'Most Popular • Best Value',
    priceInr: 499,
    durationDays: 30,
    includedHours: 145,
    isFeatured: true,
    features: [
      '145 Hours of Conversation',
      'Private Video Calling',
      'Private Audio Calling',
      'Access to All Profiles',
      'Call History & Subscription Dashboard',
    ],
  },
  {
    id: 3,
    code: 'vip_quarterly',
    name: 'Royal 90-Day Pass',
    tagline: 'Extended validity with priority access',
    priceInr: 1299,
    durationDays: 90,
    includedHours: 435,
    isFeatured: false,
    features: [
      '435 connected conversation hours',
      '90 days validity',
      'Private Video & Audio Calling',
      'Priority support & dispute review',
    ],
  },
];

export const OFFLINE_WALLET_PACKS = [
  { id: 'pack_90', amountInr: 90, minutes: 3, label: '3 Minutes Talk', tag: 'Quick Trial' },
  { id: 'pack_300', amountInr: 300, minutes: 10, label: '10 Minutes Talk', tag: 'Popular' },
  { id: 'pack_600', amountInr: 600, minutes: 20, label: '20 Minutes Talk', tag: 'Best Value' },
  { id: 'pack_1500', amountInr: 1500, minutes: 50, label: '50 Minutes Talk', tag: 'VIP Pack' },
];

const OFFLINE_USERS = {
  rohan: {
    password: 'Pass@123',
    user: { id: 1, public_id: 'M10001', username: 'rohan', role: 'male', full_name: 'Rohan Kulkarni', age: 30, gender: 'male', city: 'Mumbai', photo_url: '/avatars/male_1.jpg', wallet_balance: 0 },
    subscription: null,
  },
  m10001: { alias: 'rohan' },
  arjun: {
    password: 'Pass@123',
    user: { id: 2, public_id: 'M10002', username: 'arjun', role: 'male', full_name: 'Arjun Mehta', age: 33, gender: 'male', city: 'Pune', photo_url: '/avatars/male_1.jpg', wallet_balance: 600 },
    subscription: {
      id: 1,
      plan_name_snapshot: 'Premium Monthly Plan',
      planName: 'Premium Monthly Plan',
      price_paid_inr: 499,
      total_seconds: 145 * 3600,
      remaining_seconds: 144.5 * 3600,
      expires_at: new Date(Date.now() + 28 * 86400000).toISOString(),
      status: 'active',
    },
  },
  m10002: { alias: 'arjun' },
  ananya: {
    password: 'Pass@123',
    user: { id: 101, public_id: 'F10001', username: 'ananya', role: 'female', full_name: 'Ananya Sharma', age: 24, gender: 'female', city: 'Mumbai', photo_url: '/avatars/female_1.jpg' },
    femaleProfile: {
      category: 'young_adult',
      rate_per_minute: 30,
      approval_status: 'approved',
      id_verified: true,
      is_online: true,
      available_balance: 1800,
      total_earnings: 4200,
      total_connected_seconds: 8400,
      upi_id: 'ananya.sharma@okaxis',
    },
  },
  f10001: { alias: 'ananya' },
  superadmin: {
    password: 'Admin@123',
    user: { id: 99, public_id: 'A1001', username: 'superadmin', role: 'admin', full_name: 'CupidConnect Super Admin', age: 36, gender: 'male', city: 'Mumbai' },
  },
  a1001: { alias: 'superadmin' },
};

export function tryOfflineLogin(identifier, password) {
  const key = String(identifier || '').trim().toLowerCase();
  let rec = OFFLINE_USERS[key];
  if (rec?.alias) rec = OFFLINE_USERS[rec.alias];
  if (!rec || rec.password !== password) return null;
  return {
    token: `offline_demo_${rec.user.public_id}`,
    user: rec.user,
    femaleProfile: rec.femaleProfile || null,
    subscription: rec.subscription || null,
  };
}
