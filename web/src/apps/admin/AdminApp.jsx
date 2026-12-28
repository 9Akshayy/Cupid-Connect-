import React, { useState, useEffect, useCallback } from 'react';
import {
  LayoutDashboard,
  Users,
  Sparkles,
  Crown,
  PhoneCall,
  IndianRupee,
  Wallet,
  FileSpreadsheet,
  Settings,
  LogOut,
  TrendingUp,
  AlertTriangle,
  Search,
  Download,
  Plus,
  Lock,
  Check,
  X,
  UserCircle2,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { useAuth } from '../../context/AuthContext';
import { apiFetch, formatINR, formatShortDate, formatDateTime, getToken, getApiBaseUrl } from '../../lib/api';
import CupidLogo from '../../components/CupidLogo';

export default function AdminApp() {
  const { user, logout, notify } = useAuth();
  const [section, setSection] = useState('dashboard');
  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState([]);
  const [searchId, setSearchId] = useState('');
  const [plans, setPlans] = useState([]);
  const [subs, setSubs] = useState([]);
  const [calls, setCalls] = useState([]);
  const [privacyNotice, setPrivacyNotice] = useState('');
  const [withdrawals, setWithdrawals] = useState([]);
  const [ledger, setLedger] = useState([]);
  const [reports, setReports] = useState([]);
  const [settings, setSettings] = useState([]);
  const [settingsDraft, setSettingsDraft] = useState({});

  const [showAddHost, setShowAddHost] = useState(false);
  const [newHost, setNewHost] = useState({
    fullName: '', username: '', password: '', dateOfBirth: '1995-04-10',
    city: 'Mumbai', bio: '', category: 'young_adult', ratePerMinute: 30, upiId: '', consentAccepted: false,
  });

  const loadOverview = useCallback(async () => setOverview(await apiFetch('/api/admin/overview')), []);
  const loadUsers = useCallback(async (role) => {
    const qs = new URLSearchParams();
    if (role) qs.set('role', role);
    if (searchId.trim()) qs.set('search', searchId.trim());
    setUsers((await apiFetch(`/api/admin/users?${qs.toString()}`)).users || []);
  }, [searchId]);
  const loadSubscriptions = useCallback(async () => {
    const [p, s] = await Promise.all([apiFetch('/api/admin/plans'), apiFetch('/api/admin/subscriptions')]);
    setPlans(p.plans || []);
    setSubs(s.subscriptions || []);
  }, []);
  const loadCalls = useCallback(async () => {
    const d = await apiFetch('/api/admin/calls');
    setCalls(d.calls || []);
    setPrivacyNotice(d.privacyNotice || '');
  }, []);
  const loadWithdrawals = useCallback(async () => setWithdrawals((await apiFetch('/api/admin/withdrawals')).withdrawals || []), []);
  const loadLedger = useCallback(async () => setLedger((await apiFetch('/api/admin/ledger')).entries || []), []);
  const loadReports = useCallback(async () => setReports((await apiFetch('/api/admin/reports')).reports || []), []);
  const loadSettings = useCallback(async () => {
    const d = await apiFetch('/api/admin/settings');
    setSettings(d.settings || []);
    const map = {};
    (d.settings || []).forEach((s) => (map[s.key] = s.value));
    setSettingsDraft(map);
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
    if (section === 'dashboard') {
      loadOverview().catch(() => {});
      loadLedger().catch(() => {});
    }
    if (section === 'males') loadUsers('male').catch(() => {});
    if (section === 'females') loadUsers('female').catch(() => {});
    if (section === 'subscriptions') loadSubscriptions().catch(() => {});
    if (section === 'calls') loadCalls().catch(() => {});
    if (section === 'earnings') loadLedger().catch(() => {});
    if (section === 'withdrawals') loadWithdrawals().catch(() => {});
    if (section === 'reports') { loadReports().catch(() => {}); loadLedger().catch(() => {}); }
    if (section === 'settings') loadSettings().catch(() => {});
  }, [section, loadOverview, loadUsers, loadSubscriptions, loadCalls, loadLedger, loadWithdrawals, loadReports, loadSettings]);

  const exportCsv = async () => {
    const res = await fetch(`${getApiBaseUrl()}/api/admin/reports/export`, { headers: { Authorization: `Bearer ${getToken()}` } });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'cupidconnect-ledger.csv';
    a.click();
    URL.revokeObjectURL(url);
    notify('CSV exported!', 'success');
  };

  const sidebarItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'males', label: 'Male Users', icon: Users },
    { id: 'females', label: 'Female Users', icon: Sparkles },
    { id: 'subscriptions', label: 'Subscriptions', icon: Crown },
    { id: 'calls', label: 'Live Calls', icon: PhoneCall },
    { id: 'earnings', label: 'Earnings', icon: IndianRupee },
    { id: 'withdrawals', label: 'Withdrawals', icon: Wallet },
    { id: 'reports', label: 'Reports', icon: FileSpreadsheet },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const stats = overview?.stats;
  const econ = overview?.unitEconomics;

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[#F4F2FA]">
      {/* Deep Indigo Sidebar matching reference */}
      <aside className="lg:w-64 shrink-0 bg-gradient-to-b from-[#1E1646] to-[#2E1065] text-white p-4 flex flex-col justify-between">
        <div>
          <div className="px-2 pb-6">
            <CupidLogo light size={34} showTagline={false} />
          </div>
          <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-2 lg:pb-0">
            {sidebarItems.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setSection(item.id)}
                  className={`flex items-center gap-2.5 whitespace-nowrap rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                    active
                      ? 'cupid-btn-grad text-white shadow-btn'
                      : 'text-purple-200/80 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>
        <button onClick={logout} className="hidden lg:inline-flex items-center justify-center gap-2 rounded-xl bg-white/10 hover:bg-white/20 px-4 py-2.5 text-sm font-bold text-white transition">
          <LogOut className="h-4 w-4" /> Sign Out
        </button>
      </aside>

      {/* Bright Clean Workspace */}
      <main className="flex-1 p-5 md:p-7 space-y-5 overflow-x-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-[#1E1646]">
              {sidebarItems.find((i) => i.id === section)?.label}
            </h1>
            <p className="text-xs text-slate-500">CupidConnect Super Admin • Live Ledger & Verification Console</p>
          </div>
          <div className="flex items-center gap-3">
            <button onClick={exportCsv} className="btn-secondary text-xs">
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
            <div className="inline-flex items-center gap-2 rounded-full bg-white border border-purple-100 px-3 py-1.5 text-xs font-bold text-[#1E1646] shadow-soft">
              <UserCircle2 className="h-5 w-5 text-purple-600" />
              <span>Admin ({user?.username})</span>
            </div>
          </div>
        </div>

        {/* 1. DASHBOARD (EXACT Reference Blue/Pink/Green Colorful KPI Cards) */}
        {section === 'dashboard' && stats && (
          <>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="rounded-3xl bg-gradient-to-br from-[#3B82F6] to-[#2563EB] text-white p-5 shadow-lg text-center">
                <Users className="mx-auto h-7 w-7 opacity-90" />
                <div className="mt-2 text-3xl font-extrabold">{stats.totalMales}</div>
                <div className="text-xs font-bold text-blue-100">Male Users</div>
              </div>
              <div className="rounded-3xl bg-gradient-to-br from-[#EC4899] to-[#DB2777] text-white p-5 shadow-lg text-center">
                <Sparkles className="mx-auto h-7 w-7 opacity-90" />
                <div className="mt-2 text-3xl font-extrabold">{stats.totalFemales}</div>
                <div className="text-xs font-bold text-pink-100">Female Hosts ({stats.pendingApprovals} Pending)</div>
              </div>
              <div className="rounded-3xl bg-gradient-to-br from-[#22C55E] to-[#16A34A] text-white p-5 shadow-lg text-center">
                <PhoneCall className="mx-auto h-7 w-7 opacity-90" />
                <div className="mt-2 text-3xl font-extrabold">{stats.onlineFemales}</div>
                <div className="text-xs font-bold text-emerald-100">Online Now</div>
              </div>
            </div>

            {/* Subscription Revenue Banner Card matching reference */}
            <div className="grid gap-4 lg:grid-cols-12">
              <div className="rounded-3xl bg-[#EDE9FE] border border-purple-200 p-5 lg:col-span-5 flex flex-col justify-between">
                <div className="flex items-center gap-4">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-purple-600 text-white shadow-btn">
                    <TrendingUp className="h-7 w-7" />
                  </div>
                  <div>
                    <div className="text-3xl font-extrabold text-[#1E1646]">{formatINR(stats.totalSubscriptionRevenue)}</div>
                    <div className="text-xs font-bold text-purple-800">Subscription Revenue</div>
                  </div>
                </div>
                <div className="mt-5 grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-xl bg-white p-3">
                    <div className="text-slate-500">Female Earnings</div>
                    <div className="text-base font-extrabold text-pink-600">{formatINR(stats.totalFemaleEarnings)}</div>
                  </div>
                  <div className="rounded-xl bg-white p-3">
                    <div className="text-slate-500">Pending Payouts</div>
                    <div className="text-base font-extrabold text-amber-600">{formatINR(stats.pendingWithdrawals)}</div>
                  </div>
                  <div className="rounded-xl bg-white p-3">
                    <div className="text-slate-500">Wallet Recharges</div>
                    <div className="text-base font-extrabold text-emerald-600">{formatINR(stats.totalWalletRecharges || 0)}</div>
                  </div>
                  <div className="rounded-xl bg-white p-3">
                    <div className="text-slate-500">Call Charges (₹30/m)</div>
                    <div className="text-base font-extrabold text-indigo-600">{formatINR(stats.totalMaleCallCharges || 0)}</div>
                  </div>
                </div>
              </div>

              <div className="cupid-card rounded-3xl p-5 lg:col-span-7">
                <h3 className="text-sm font-extrabold text-[#1E1646] mb-3">7-Day Revenue vs. Host Payout Liability</h3>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={overview.trend || []}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E9D5FF" />
                      <XAxis dataKey="label" fontSize={11} stroke="#64748b" />
                      <YAxis fontSize={11} stroke="#64748b" />
                      <Tooltip />
                      <Area type="monotone" dataKey="revenue" stroke="#7C3AED" fill="#7C3AED" fillOpacity={0.2} name="Revenue (₹)" />
                      <Area type="monotone" dataKey="payouts" stroke="#EC4899" fill="#EC4899" fillOpacity={0.18} name="Host Payout (₹)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {econ?.warning && (
              <div className="rounded-2xl bg-amber-50 border border-amber-300 p-4 flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-900">
                  <strong className="block mb-0.5">Unit Economics & Payout Sustainability Alert</strong>
                  {econ.warning}
                </div>
              </div>
            )}

            {/* Recent Activity matching reference */}
            <div className="cupid-card rounded-3xl p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-base font-extrabold text-[#1E1646]">Recent Activity</h3>
                <button onClick={() => setSection('earnings')} className="text-xs font-bold text-purple-700 hover:underline">View All →</button>
              </div>
              <div className="space-y-2.5">
                {ledger.slice(0, 5).map((l) => (
                  <div key={l.id} className="flex items-center justify-between rounded-2xl bg-[#F8F5FF] p-3">
                    <div>
                      <div className="text-xs font-bold text-[#1E1646]">{l.description}</div>
                      <div className="text-[11px] text-slate-500">{formatDateTime(l.created_at)}</div>
                    </div>
                    <span className={`text-xs font-extrabold ${l.direction === 'credit' ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {l.direction === 'credit' ? '+' : '−'}{formatINR(l.amount_inr)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {/* MALE USERS */}
        {section === 'males' && (
          <div className="cupid-card rounded-3xl p-5 space-y-4">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3.5 top-3 h-4 w-4 text-purple-500" />
                <input className="input-field pl-10" placeholder="Search by ID (M10001), name, username..." value={searchId} onChange={(e) => setSearchId(e.target.value)} />
              </div>
              <button onClick={() => loadUsers('male')} className="btn-primary">Search</button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-purple-100 text-slate-500">
                  <tr>
                    <th className="py-2.5 pr-4">ID</th><th className="py-2.5 pr-4">Name</th><th className="py-2.5 pr-4">City</th>
                    <th className="py-2.5 pr-4">Plan Status</th><th className="py-2.5 pr-4">Hours Left</th><th className="py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-purple-50">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="py-3 pr-4 font-extrabold text-purple-700">{u.public_id}</td>
                      <td className="py-3 pr-4 font-semibold">{u.full_name} <span className="text-slate-400">@{u.username}</span></td>
                      <td className="py-3 pr-4 text-slate-600">{u.city}</td>
                      <td className="py-3 pr-4 uppercase text-[10px] font-bold">{u.sub_status || 'none'}</td>
                      <td className="py-3 pr-4 font-bold text-emerald-600 tabular-nums">{u.remaining_formatted || '00:00:00'}</td>
                      <td className="py-3">
                        <button
                          onClick={async () => {
                            await apiFetch(`/api/admin/users/${u.id}`, { method: 'PUT', body: { status: u.status === 'active' ? 'suspended' : 'active' } });
                            loadUsers('male');
                          }}
                          className={`rounded-lg px-2.5 py-1 font-bold text-[11px] ${u.status === 'active' ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}`}
                        >
                          {u.status === 'active' ? 'Suspend' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* FEMALE USERS */}
        {section === 'females' && (
          <div className="space-y-4">
            <div className="flex justify-between gap-2 flex-wrap">
              <div className="relative flex-1 max-w-sm">
                <Search className="absolute left-3.5 top-3 h-4 w-4 text-purple-500" />
                <input className="input-field pl-10" placeholder="Search host ID (F10001)..." value={searchId} onChange={(e) => setSearchId(e.target.value)} />
              </div>
              <button onClick={() => setShowAddHost(!showAddHost)} className="btn-primary">
                <Plus className="h-4 w-4" /> Add Verified Host
              </button>
            </div>
            {showAddHost && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const r = await apiFetch('/api/admin/females', { method: 'POST', body: newHost });
                  notify(r.message, 'success');
                  setShowAddHost(false);
                  loadUsers('female');
                }}
                className="cupid-card rounded-3xl p-5 grid gap-3 sm:grid-cols-3"
              >
                <input className="input-field" required placeholder="Full Name" value={newHost.fullName} onChange={(e) => setNewHost({ ...newHost, fullName: e.target.value })} />
                <input className="input-field" required placeholder="Username" value={newHost.username} onChange={(e) => setNewHost({ ...newHost, username: e.target.value })} />
                <input className="input-field" type="password" required placeholder="Password" value={newHost.password} onChange={(e) => setNewHost({ ...newHost, password: e.target.value })} />
                <input className="input-field" type="date" required value={newHost.dateOfBirth} onChange={(e) => setNewHost({ ...newHost, dateOfBirth: e.target.value })} />
                <input className="input-field" required placeholder="City" value={newHost.city} onChange={(e) => setNewHost({ ...newHost, city: e.target.value })} />
                <select className="input-field" value={newHost.category} onChange={(e) => setNewHost({ ...newHost, category: e.target.value })}>
                  <option value="young_adult">Young Adult</option>
                  <option value="mature">Mature / Aunty</option>
                </select>
                <input className="input-field" type="number" placeholder="Rate ₹/min" value={newHost.ratePerMinute} onChange={(e) => setNewHost({ ...newHost, ratePerMinute: e.target.value })} />
                <input className="input-field" placeholder="UPI ID" value={newHost.upiId} onChange={(e) => setNewHost({ ...newHost, upiId: e.target.value })} />
                <input className="input-field" placeholder="Bio" value={newHost.bio} onChange={(e) => setNewHost({ ...newHost, bio: e.target.value })} />
                <label className="sm:col-span-2 flex items-center gap-2 text-xs">
                  <input type="checkbox" required checked={newHost.consentAccepted} onChange={(e) => setNewHost({ ...newHost, consentAccepted: e.target.checked })} className="accent-purple-600" />
                  Informed consent & 18+ identity verification documented
                </label>
                <button type="submit" className="btn-primary">Create Host</button>
              </form>
            )}
            <div className="cupid-card rounded-3xl p-5 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-purple-100 text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Host ID</th><th className="py-2 pr-4">Name</th><th className="py-2 pr-4">Approval</th>
                    <th className="py-2 pr-4">Rate</th><th className="py-2 pr-4">Online</th><th className="py-2 pr-4">Earnings</th><th className="py-2">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-purple-50">
                  {users.map((f) => (
                    <tr key={f.id}>
                      <td className="py-3 pr-4 font-extrabold text-pink-600">{f.public_id}</td>
                      <td className="py-3 pr-4 font-semibold">{f.full_name} ({f.age}y)</td>
                      <td className="py-3 pr-4 uppercase text-[10px] font-bold">{f.approval_status}</td>
                      <td className="py-3 pr-4 font-bold text-purple-700">{formatINR(f.rate_per_minute)}/min</td>
                      <td className="py-3 pr-4">
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${f.is_online ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                          {f.is_online ? 'Online' : 'Offline'}
                        </span>
                      </td>
                      <td className="py-3 pr-4 font-bold text-emerald-600">{formatINR(f.total_earnings)}</td>
                      <td className="py-3">
                        {f.approval_status !== 'approved' && (
                          <button
                            onClick={async () => {
                              await apiFetch(`/api/admin/females/${f.id}`, { method: 'PUT', body: { approvalStatus: 'approved', idVerified: true } });
                              notify('Approved & verified!', 'success');
                              loadUsers('female');
                            }}
                            className="rounded-lg bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-700"
                          >
                            Approve
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* SUBSCRIPTIONS */}
        {section === 'subscriptions' && (
          <div className="space-y-4">
            <div className="grid gap-4 md:grid-cols-3">
              {plans.map((p, idx) => (
                <div key={p.id} className={`rounded-3xl p-5 space-y-3 ${p.is_featured ? 'bg-gradient-to-b from-[#3B0764] to-[#5B21B6] text-white' : 'cupid-card'}`}>
                  <input className={`input-field font-bold ${p.is_featured ? 'text-[#1E1646]' : ''}`} value={p.name} onChange={(e) => setPlans(plans.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))} />
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className={`block text-[10px] font-bold mb-1 ${p.is_featured ? 'text-purple-200' : 'text-slate-500'}`}>Price (₹)</label>
                      <input type="number" className="input-field text-xs text-[#1E1646]" value={p.price_inr} onChange={(e) => setPlans(plans.map((x, i) => (i === idx ? { ...x, price_inr: e.target.value } : x)))} />
                    </div>
                    <div>
                      <label className={`block text-[10px] font-bold mb-1 ${p.is_featured ? 'text-purple-200' : 'text-slate-500'}`}>Days</label>
                      <input type="number" className="input-field text-xs text-[#1E1646]" value={p.duration_days} onChange={(e) => setPlans(plans.map((x, i) => (i === idx ? { ...x, duration_days: e.target.value } : x)))} />
                    </div>
                    <div>
                      <label className={`block text-[10px] font-bold mb-1 ${p.is_featured ? 'text-purple-200' : 'text-slate-500'}`}>Hours</label>
                      <input type="number" className="input-field text-xs text-[#1E1646]" value={p.included_hours} onChange={(e) => setPlans(plans.map((x, i) => (i === idx ? { ...x, included_hours: e.target.value } : x)))} />
                    </div>
                  </div>
                  <button
                    onClick={async () => {
                      await apiFetch(`/api/admin/plans/${p.id}`, { method: 'PUT', body: { name: p.name, priceInr: Number(p.price_inr), durationDays: Number(p.duration_days), includedHours: Number(p.included_hours) } });
                      notify('Plan updated live!', 'success');
                      loadSubscriptions();
                    }}
                    className={p.is_featured ? 'btn-gold w-full text-xs' : 'btn-primary w-full text-xs'}
                  >
                    Save Plan Live
                  </button>
                </div>
              ))}
            </div>
            <div className="cupid-card rounded-3xl p-5 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-purple-100 text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">User</th><th className="py-2 pr-4">Plan</th><th className="py-2 pr-4">Paid</th>
                    <th className="py-2 pr-4">Left</th><th className="py-2 pr-4">Expiry</th><th className="py-2 pr-4">Status</th><th className="py-2">Refund</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-purple-50">
                  {subs.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2.5 pr-4 font-bold">{s.full_name} ({s.public_id})</td>
                      <td className="py-2.5 pr-4">{s.plan_name_snapshot}</td>
                      <td className="py-2.5 pr-4 font-bold text-purple-700">{formatINR(s.price_paid_inr)}</td>
                      <td className="py-2.5 pr-4 text-emerald-600 tabular-nums">{s.remaining_formatted}</td>
                      <td className="py-2.5 pr-4 text-slate-500">{formatShortDate(s.expires_at)}</td>
                      <td className="py-2.5 pr-4 uppercase text-[10px] font-bold">{s.status}</td>
                      <td className="py-2.5">
                        {s.payment_id && s.payment_status === 'paid' && (
                          <button
                            onClick={async () => {
                              const reason = window.prompt('Enter refund reason:');
                              if (!reason) return;
                              try {
                                const r = await apiFetch(`/api/admin/payments/${s.payment_id}/refund`, { method: 'POST', body: { reason } });
                                notify(r.message, 'success');
                                loadSubscriptions();
                              } catch (err) {
                                notify(err.message, 'error');
                              }
                            }}
                            className="rounded-lg bg-rose-100 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-200"
                          >
                            Refund
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* LIVE CALLS */}
        {section === 'calls' && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 rounded-2xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800 font-semibold">
              <Lock className="h-4 w-4" /> {privacyNotice || 'Metadata only — private audio/video content is end-to-end encrypted and inaccessible.'}
            </div>
            <div className="cupid-card rounded-3xl p-5 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-purple-100 text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Male</th><th className="py-2 pr-4">Host</th><th className="py-2 pr-4">Type</th>
                    <th className="py-2 pr-4">Duration</th><th className="py-2 pr-4">Host Earned</th><th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-purple-50">
                  {calls.map((c) => (
                    <tr key={c.id}>
                      <td className="py-2.5 pr-4 font-semibold">{c.male_name} ({c.male_public_id})</td>
                      <td className="py-2.5 pr-4 font-semibold text-pink-600">{c.female_name} ({c.female_public_id})</td>
                      <td className="py-2.5 pr-4 capitalize">{c.call_type}</td>
                      <td className="py-2.5 pr-4 tabular-nums font-bold">{c.duration_formatted}</td>
                      <td className="py-2.5 pr-4 font-bold text-emerald-600">{formatINR(c.female_earned_inr)}</td>
                      <td className="py-2.5 uppercase text-[10px] font-bold">{c.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* EARNINGS LEDGER */}
        {section === 'earnings' && (
          <div className="cupid-card rounded-3xl p-5 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-purple-100 text-slate-500">
                <tr>
                  <th className="py-2 pr-4">Time</th><th className="py-2 pr-4">Type</th><th className="py-2 pr-4">Amount</th><th className="py-2">Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-purple-50">
                {ledger.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2.5 pr-4 text-slate-500">{formatDateTime(l.created_at)}</td>
                    <td className="py-2.5 pr-4 uppercase text-[10px] font-bold text-purple-700">{l.entry_type}</td>
                    <td className={`py-2.5 pr-4 font-extrabold ${l.direction === 'credit' ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {l.direction === 'credit' ? '+' : '−'}{formatINR(l.amount_inr)}
                    </td>
                    <td className="py-2.5">{l.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* WITHDRAWALS */}
        {section === 'withdrawals' && (
          <div className="cupid-card rounded-3xl p-5 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-purple-100 text-slate-500">
                <tr>
                  <th className="py-2 pr-4">Host</th><th className="py-2 pr-4">Amount</th><th className="py-2 pr-4">Destination</th>
                  <th className="py-2 pr-4">Status</th><th className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-purple-50">
                {withdrawals.map((w) => (
                  <tr key={w.id}>
                    <td className="py-3 pr-4 font-bold">{w.full_name} ({w.public_id})</td>
                    <td className="py-3 pr-4 font-extrabold text-purple-700">{formatINR(w.amount_inr)}</td>
                    <td className="py-3 pr-4 text-slate-600">{w.payout_destination}</td>
                    <td className="py-3 pr-4 uppercase text-[10px] font-bold">{w.status}</td>
                    <td className="py-3 flex gap-1.5">
                      {w.status === 'pending' && (
                        <>
                          <button
                            onClick={async () => {
                              await apiFetch(`/api/admin/withdrawals/${w.id}`, { method: 'PUT', body: { action: 'pay', transactionRef: `UTR${Date.now()}` } });
                              notify('Marked Paid', 'success');
                              loadWithdrawals();
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2.5 py-1 font-bold text-emerald-700"
                          >
                            <Check className="h-3 w-3" /> Pay
                          </button>
                          <button
                            onClick={async () => {
                              await apiFetch(`/api/admin/withdrawals/${w.id}`, { method: 'PUT', body: { action: 'reject' } });
                              notify('Rejected & refunded to host balance', 'info');
                              loadWithdrawals();
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-rose-100 px-2.5 py-1 font-bold text-rose-700"
                          >
                            <X className="h-3 w-3" /> Reject
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* REPORTS */}
        {section === 'reports' && (
          <div className="cupid-card rounded-3xl p-5 flex items-center justify-between">
            <div>
              <h3 className="font-extrabold text-[#1E1646]">Download Full Financial Ledger (CSV)</h3>
              <p className="text-xs text-slate-500">Safety reports open: {reports.length}</p>
            </div>
            <button onClick={exportCsv} className="btn-primary"><Download className="h-4 w-4" /> Export CSV</button>
          </div>
        )}

        {/* SETTINGS */}
        {section === 'settings' && (
          <div className="cupid-card rounded-3xl p-6 max-w-2xl space-y-4">
            {settings.map((s) => (
              <div key={s.key}>
                <label className="block text-xs font-extrabold text-purple-800 mb-1">{s.key}</label>
                <input className="input-field" value={settingsDraft[s.key] ?? ''} onChange={(e) => setSettingsDraft({ ...settingsDraft, [s.key]: e.target.value })} />
                <p className="text-[11px] text-slate-500 mt-0.5">{s.description}</p>
              </div>
            ))}
            <button
              onClick={async () => {
                await apiFetch('/api/admin/settings', { method: 'PUT', body: { settings: settingsDraft } });
                notify('Settings saved!', 'success');
              }}
              className="btn-primary"
            >
              Save Settings
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
