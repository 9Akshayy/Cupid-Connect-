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
  AlertCircle,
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
  const [sectionError, setSectionError] = useState('');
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
  const [metrics, setMetrics] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);

  const [showAddHost, setShowAddHost] = useState(false);
  const [newHost, setNewHost] = useState({
    fullName: '', username: '', password: '', dateOfBirth: '1995-04-10',
    city: 'Mumbai', bio: '', category: 'young_adult', ratePerMinute: 30, upiId: '', consentAccepted: false,
  });

  const [showAddPlan, setShowAddPlan] = useState(false);
  const [newPlan, setNewPlan] = useState({
    name: '', tagline: '', priceInr: 299, durationDays: 14, includedHours: 40, isFeatured: false,
  });
  const [announcement, setAnnouncement] = useState({ targetRole: 'all', title: '', body: '' });

  const runAction = async (fn, successMsg) => {
    try {
      const res = await fn();
      if (successMsg) notify(typeof successMsg === 'function' ? successMsg(res) : successMsg, 'success');
    } catch (err) {
      notify(err.message || 'Action failed.', 'error');
    }
  };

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
  const loadReports = useCallback(async () => {
    const [r, a] = await Promise.all([apiFetch('/api/admin/reports'), apiFetch('/api/admin/audit-logs')]);
    setReports(r.reports || []);
    setAuditLogs(a.logs || []);
  }, []);
  const loadSettings = useCallback(async () => {
    const [d, m] = await Promise.all([apiFetch('/api/admin/settings'), apiFetch('/api/admin/metrics')]);
    setSettings(d.settings || []);
    setMetrics(m);
    const map = {};
    (d.settings || []).forEach((s) => (map[s.key] = s.value));
    setSettingsDraft(map);
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
    setSectionError('');
    const handleErr = (err) => setSectionError(err.message || 'Could not load data from server.');
    if (section === 'dashboard') {
      Promise.all([loadOverview(), loadLedger()]).catch(handleErr);
    }
    if (section === 'males') loadUsers('male').catch(handleErr);
    if (section === 'females') loadUsers('female').catch(handleErr);
    if (section === 'subscriptions') loadSubscriptions().catch(handleErr);
    if (section === 'calls') loadCalls().catch(handleErr);
    if (section === 'earnings') loadLedger().catch(handleErr);
    if (section === 'withdrawals') loadWithdrawals().catch(handleErr);
    if (section === 'reports') Promise.all([loadReports(), loadLedger()]).catch(handleErr);
    if (section === 'settings') loadSettings().catch(handleErr);
  }, [section, loadOverview, loadUsers, loadSubscriptions, loadCalls, loadLedger, loadWithdrawals, loadReports, loadSettings]);

  const exportCsv = async () => {
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/admin/reports/export`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) throw new Error('CSV export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'cupidconnect-ledger.csv';
      a.click();
      URL.revokeObjectURL(url);
      notify('CSV exported!', 'success');
    } catch (err) {
      notify(err.message || 'Could not export CSV.', 'error');
    }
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
      <aside className="lg:w-64 lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto shrink-0 bg-gradient-to-b from-[#1E1646] to-[#2E1065] text-white p-4 flex flex-col justify-between">
        <div>
          <div className="px-2 pb-4 lg:pb-6 flex items-center justify-between">
            <CupidLogo light size={34} showTagline={false} />
            <button onClick={logout} aria-label="Sign Out" className="lg:hidden rounded-xl bg-white/10 p-2 text-white">
              <LogOut className="h-4 w-4" />
            </button>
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
                    active ? 'cupid-btn-grad text-white shadow-btn' : 'text-purple-200/80 hover:bg-white/10 hover:text-white'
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

        {sectionError && (
          <div className="rounded-2xl bg-rose-50 border border-rose-200 p-3 flex items-center gap-2 text-xs font-semibold text-rose-700">
            <AlertCircle className="h-4 w-4 shrink-0" /> {sectionError}
          </div>
        )}

        {/* 1. DASHBOARD */}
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
                <div className="text-xs font-bold text-emerald-100">Online Now ({stats.offlineFemales} Offline)</div>
              </div>
            </div>

            <div className="grid gap-4 lg:grid-cols-12">
              <div className="rounded-3xl bg-[#EDE9FE] border border-purple-200 p-5 lg:col-span-5 flex flex-col justify-between">
                <div className="flex items-center gap-4">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-purple-600 text-white shadow-btn">
                    <TrendingUp className="h-7 w-7" />
                  </div>
                  <div>
                    <div className="text-3xl font-extrabold text-[#1E1646]">{formatINR(stats.platformRevenue)}</div>
                    <div className="text-xs font-bold text-purple-800">Net Platform Revenue (Subs + Wallet − Host − Refunds)</div>
                  </div>
                </div>
                <div className="mt-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-xl bg-white p-3">
                    <div className="text-slate-500">Sub Revenue</div>
                    <div className="text-base font-extrabold text-purple-700">{formatINR(stats.totalSubscriptionRevenue)}</div>
                  </div>
                  <div className="rounded-xl bg-white p-3">
                    <div className="text-slate-500">Wallet Recharges</div>
                    <div className="text-base font-extrabold text-emerald-600">{formatINR(stats.totalWalletRecharges || 0)}</div>
                  </div>
                  <div className="rounded-xl bg-white p-3">
                    <div className="text-slate-500">Active Subs</div>
                    <div className="text-base font-extrabold text-blue-600">{stats.activeSubscriptions} <span className="text-[10px] text-slate-400">({stats.expiredSubscriptions} exp)</span></div>
                  </div>
                  <div className="rounded-xl bg-white p-3">
                    <div className="text-slate-500">Talk Hours</div>
                    <div className="text-base font-extrabold text-indigo-600">{stats.totalConversationHours} hrs <span className="text-[10px] text-slate-400">({stats.totalConnectedCalls} calls)</span></div>
                  </div>
                  <div className="rounded-xl bg-white p-3">
                    <div className="text-slate-500">Host Earnings</div>
                    <div className="text-base font-extrabold text-pink-600">{formatINR(stats.totalFemaleEarnings)}</div>
                  </div>
                  <div className="rounded-xl bg-white p-3">
                    <div className="text-slate-500">Pending Payouts</div>
                    <div className="text-base font-extrabold text-amber-600">{formatINR(stats.pendingWithdrawals)}</div>
                  </div>
                </div>
              </div>

              <div className="cupid-card rounded-3xl p-5 lg:col-span-7">
                <h3 className="text-sm font-extrabold text-[#1E1646] mb-3">7-Day Revenue (Subs + Wallet) vs. Host Payouts</h3>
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
                  <strong className="block mb-0.5">Unit Economics & Payout Sustainability</strong>
                  {econ.warning}
                </div>
              </div>
            )}

            <div className="cupid-card rounded-3xl p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-base font-extrabold text-[#1E1646]">Recent Activity</h3>
                <button onClick={() => setSection('earnings')} className="text-xs font-bold text-purple-700 hover:underline">View All →</button>
              </div>
              <div className="space-y-2.5">
                {ledger.length === 0 ? (
                  <p className="text-xs text-slate-500">No ledger entries recorded yet.</p>
                ) : (
                  ledger.slice(0, 5).map((l) => (
                    <div key={l.id} className="flex items-center justify-between rounded-2xl bg-[#F8F5FF] p-3">
                      <div>
                        <div className="text-xs font-bold text-[#1E1646]">{l.description}</div>
                        <div className="text-[11px] text-slate-500">{formatDateTime(l.created_at)}</div>
                      </div>
                      <span className={`text-xs font-extrabold ${l.direction === 'credit' ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {l.direction === 'credit' ? '+' : '−'}{formatINR(l.amount_inr)}
                      </span>
                    </div>
                  ))
                )}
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
                    <th className="py-2.5 pr-4">Wallet</th><th className="py-2.5 pr-4">Plan</th><th className="py-2.5 pr-4">Status</th><th className="py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-purple-50">
                  {users.length === 0 ? (
                    <tr><td colSpan={7} className="py-6 text-center text-slate-500">No male users found.</td></tr>
                  ) : users.map((u) => (
                    <tr key={u.id}>
                      <td className="py-3 pr-4 font-extrabold text-purple-700">{u.public_id}</td>
                      <td className="py-3 pr-4 font-semibold">{u.full_name} <span className="text-slate-400">@{u.username}</span></td>
                      <td className="py-3 pr-4 text-slate-600">{u.city}</td>
                      <td className="py-3 pr-4 font-bold text-emerald-700 tabular-nums">{formatINR(u.wallet_balance || 0)}</td>
                      <td className="py-3 pr-4 uppercase text-[10px] font-bold">{u.sub_status || 'none'}</td>
                      <td className="py-3 pr-4 uppercase text-[10px] font-bold">{u.status}</td>
                      <td className="py-3 flex gap-1.5">
                        <button
                          onClick={() => runAction(async () => {
                            await apiFetch(`/api/admin/users/${u.id}`, { method: 'PUT', body: { status: u.status === 'active' ? 'suspended' : 'active' } });
                            await loadUsers('male');
                          }, u.status === 'active' ? 'User suspended.' : 'User activated.')}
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
              <div className="flex gap-2 flex-1 max-w-md">
                <div className="relative flex-1">
                  <Search className="absolute left-3.5 top-3 h-4 w-4 text-purple-500" />
                  <input className="input-field pl-10" placeholder="Search host ID (F10001)..." value={searchId} onChange={(e) => setSearchId(e.target.value)} />
                </div>
                <button onClick={() => loadUsers('female')} className="btn-secondary text-xs">Search</button>
              </div>
              <button onClick={() => setShowAddHost(!showAddHost)} className="btn-primary">
                <Plus className="h-4 w-4" /> Add Verified Host
              </button>
            </div>
            {showAddHost && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runAction(async () => {
                    const r = await apiFetch('/api/admin/females', { method: 'POST', body: newHost });
                    setShowAddHost(false);
                    setNewHost({ fullName: '', username: '', password: '', dateOfBirth: '1995-04-10', city: 'Mumbai', bio: '', category: 'young_adult', ratePerMinute: 30, upiId: '', consentAccepted: false });
                    await loadUsers('female');
                    return r.message;
                  }, (msg) => msg);
                }}
                className="cupid-card rounded-3xl p-5 grid gap-3 sm:grid-cols-3"
              >
                <input className="input-field" required placeholder="Full Name" value={newHost.fullName} onChange={(e) => setNewHost({ ...newHost, fullName: e.target.value })} />
                <input className="input-field" required placeholder="Username" value={newHost.username} onChange={(e) => setNewHost({ ...newHost, username: e.target.value })} />
                <input className="input-field" type="password" required minLength={6} placeholder="Password" value={newHost.password} onChange={(e) => setNewHost({ ...newHost, password: e.target.value })} />
                <input className="input-field" type="date" required value={newHost.dateOfBirth} onChange={(e) => setNewHost({ ...newHost, dateOfBirth: e.target.value })} />
                <input className="input-field" required placeholder="City" value={newHost.city} onChange={(e) => setNewHost({ ...newHost, city: e.target.value })} />
                <select className="input-field" value={newHost.category} onChange={(e) => setNewHost({ ...newHost, category: e.target.value })}>
                  <option value="young_adult">Young Adult</option>
                  <option value="mature">Mature / Aunty</option>
                </select>
                <input className="input-field" type="number" min={1} placeholder="Rate ₹/min" value={newHost.ratePerMinute} onChange={(e) => setNewHost({ ...newHost, ratePerMinute: e.target.value })} />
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
                  {users.length === 0 ? (
                    <tr><td colSpan={7} className="py-6 text-center text-slate-500">No female hosts found.</td></tr>
                  ) : users.map((f) => (
                    <tr key={f.id}>
                      <td className="py-3 pr-4 font-extrabold text-pink-600">{f.public_id}</td>
                      <td className="py-3 pr-4 font-semibold">{f.full_name} ({f.age}y)</td>
                      <td className="py-3 pr-4 uppercase text-[10px] font-bold">{f.approval_status}</td>
                      <td className="py-3 pr-4 font-bold text-purple-700">{formatINR(f.rate_per_minute)}/min</td>
                      <td className="py-3 pr-4">
                        <button
                          onClick={() => runAction(async () => {
                            await apiFetch(`/api/admin/females/${f.id}`, { method: 'PUT', body: { isOnline: !f.is_online } });
                            await loadUsers('female');
                          }, f.is_online ? 'Set Offline' : 'Set Online')}
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${f.is_online ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}
                        >
                          {f.is_online ? 'Online' : 'Offline'}
                        </button>
                      </td>
                      <td className="py-3 pr-4 font-bold text-emerald-600">{formatINR(f.total_earnings)}</td>
                      <td className="py-3 flex flex-wrap gap-1.5">
                        {f.approval_status !== 'approved' && (
                          <button
                            onClick={() => runAction(async () => {
                              await apiFetch(`/api/admin/females/${f.id}`, { method: 'PUT', body: { approvalStatus: 'approved', idVerified: true } });
                              await loadUsers('female');
                            }, 'Host approved & verified!')}
                            className="rounded-lg bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-700"
                          >
                            Approve
                          </button>
                        )}
                        {f.approval_status === 'pending' && (
                          <button
                            onClick={() => runAction(async () => {
                              await apiFetch(`/api/admin/females/${f.id}`, { method: 'PUT', body: { approvalStatus: 'rejected', idVerified: false, isOnline: false } });
                              await loadUsers('female');
                            }, 'Host application rejected.')}
                            className="rounded-lg bg-rose-100 px-2.5 py-1 text-[11px] font-bold text-rose-700"
                          >
                            Reject
                          </button>
                        )}
                        <button
                          onClick={() => {
                            const nextRate = window.prompt(`New earning rate (₹/min) for ${f.full_name}:`, String(f.rate_per_minute || 30));
                            if (!nextRate || Number.isNaN(Number(nextRate)) || Number(nextRate) <= 0) return;
                            runAction(async () => {
                              await apiFetch(`/api/admin/females/${f.id}`, { method: 'PUT', body: { ratePerMinute: Number(nextRate) } });
                              await loadUsers('female');
                            }, `Updated rate to ₹${nextRate}/min`);
                          }}
                          className="rounded-lg bg-purple-100 px-2.5 py-1 text-[11px] font-bold text-purple-700"
                        >
                          Rate
                        </button>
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
            <div className="flex justify-end">
              <button onClick={() => setShowAddPlan(!showAddPlan)} className="btn-primary text-xs">
                <Plus className="h-4 w-4" /> Create New Plan
              </button>
            </div>
            {showAddPlan && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runAction(async () => {
                    await apiFetch('/api/admin/plans', {
                      method: 'POST',
                      body: {
                        name: newPlan.name,
                        tagline: newPlan.tagline,
                        priceInr: Number(newPlan.priceInr),
                        durationDays: Number(newPlan.durationDays),
                        includedHours: Number(newPlan.includedHours),
                        isFeatured: Boolean(newPlan.isFeatured),
                      },
                    });
                    setShowAddPlan(false);
                    setNewPlan({ name: '', tagline: '', priceInr: 299, durationDays: 14, includedHours: 40, isFeatured: false });
                    await loadSubscriptions();
                  }, 'New subscription plan created!');
                }}
                className="cupid-card rounded-3xl p-5 grid gap-3 sm:grid-cols-3"
              >
                <input className="input-field" required placeholder="Plan Name" value={newPlan.name} onChange={(e) => setNewPlan({ ...newPlan, name: e.target.value })} />
                <input className="input-field sm:col-span-2" placeholder="Tagline" value={newPlan.tagline} onChange={(e) => setNewPlan({ ...newPlan, tagline: e.target.value })} />
                <input className="input-field" type="number" min={1} required placeholder="Price (₹)" value={newPlan.priceInr} onChange={(e) => setNewPlan({ ...newPlan, priceInr: e.target.value })} />
                <input className="input-field" type="number" min={1} required placeholder="Duration Days" value={newPlan.durationDays} onChange={(e) => setNewPlan({ ...newPlan, durationDays: e.target.value })} />
                <input className="input-field" type="number" min={1} required placeholder="Included Hours" value={newPlan.includedHours} onChange={(e) => setNewPlan({ ...newPlan, includedHours: e.target.value })} />
                <label className="flex items-center gap-2 text-xs sm:col-span-2">
                  <input type="checkbox" checked={newPlan.isFeatured} onChange={(e) => setNewPlan({ ...newPlan, isFeatured: e.target.checked })} className="accent-purple-600" />
                  Highlight as Featured Main Plan
                </label>
                <button type="submit" className="btn-primary text-xs">Save New Plan</button>
              </form>
            )}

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
                  <div className="flex items-center justify-between text-[11px]">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={Boolean(p.is_active)} onChange={(e) => setPlans(plans.map((x, i) => (i === idx ? { ...x, is_active: e.target.checked } : x)))} />
                      Active
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input type="checkbox" checked={Boolean(p.is_featured)} onChange={(e) => setPlans(plans.map((x, i) => (i === idx ? { ...x, is_featured: e.target.checked } : x)))} />
                      Featured
                    </label>
                  </div>
                  <button
                    onClick={() => runAction(async () => {
                      await apiFetch(`/api/admin/plans/${p.id}`, {
                        method: 'PUT',
                        body: {
                          name: p.name,
                          priceInr: Number(p.price_inr),
                          durationDays: Number(p.duration_days),
                          includedHours: Number(p.included_hours),
                          isActive: Boolean(p.is_active),
                          isFeatured: Boolean(p.is_featured),
                        },
                      });
                      await loadSubscriptions();
                    }, 'Plan updated live!')}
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
                  {subs.length === 0 ? (
                    <tr><td colSpan={7} className="py-6 text-center text-slate-500">No subscriptions yet.</td></tr>
                  ) : subs.map((s) => (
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
                            onClick={() => {
                              const reason = window.prompt('Enter refund reason:');
                              if (!reason) return;
                              runAction(async () => {
                                const r = await apiFetch(`/api/admin/payments/${s.payment_id}/refund`, { method: 'POST', body: { reason } });
                                await loadSubscriptions();
                                return r.message;
                              }, (msg) => msg);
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
              <Lock className="h-4 w-4 shrink-0" /> {privacyNotice || 'Metadata only — private audio/video content is end-to-end encrypted and inaccessible.'}
            </div>
            <div className="cupid-card rounded-3xl p-5 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-purple-100 text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Male</th><th className="py-2 pr-4">Host</th><th className="py-2 pr-4">Type</th>
                    <th className="py-2 pr-4">Duration</th><th className="py-2 pr-4">Male Charged</th><th className="py-2 pr-4">Host Earned</th>
                    <th className="py-2 pr-4">Status</th><th className="py-2">Dispute</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-purple-50">
                  {calls.length === 0 ? (
                    <tr><td colSpan={8} className="py-6 text-center text-slate-500">No calls recorded yet.</td></tr>
                  ) : calls.map((c) => (
                    <tr key={c.id}>
                      <td className="py-2.5 pr-4 font-semibold">{c.male_name} ({c.male_public_id})</td>
                      <td className="py-2.5 pr-4 font-semibold text-pink-600">{c.female_name} ({c.female_public_id})</td>
                      <td className="py-2.5 pr-4 capitalize">{c.call_type}</td>
                      <td className="py-2.5 pr-4 tabular-nums font-bold">{c.duration_formatted}</td>
                      <td className="py-2.5 pr-4 font-bold text-rose-600">{formatINR(c.male_charged_inr || 0)}</td>
                      <td className="py-2.5 pr-4 font-bold text-emerald-600">{formatINR(c.female_earned_inr)}</td>
                      <td className="py-2.5 pr-4 uppercase text-[10px] font-bold">{c.status}</td>
                      <td className="py-2.5">
                        {c.disputed ? (
                          <div className="space-y-1">
                            <div className="text-[10px] text-amber-800 max-w-[160px] truncate" title={c.dispute_note}>{c.dispute_note}</div>
                            {c.dispute_status === 'open' ? (
                              <button
                                onClick={() => runAction(async () => {
                                  await apiFetch(`/api/admin/calls/${c.id}/dispute`, { method: 'PUT', body: { disputeStatus: 'resolved' } });
                                  await loadCalls();
                                }, 'Dispute resolved.')}
                                className="rounded bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700"
                              >
                                Resolve
                              </button>
                            ) : (
                              <span className="text-[10px] font-bold uppercase text-emerald-700">{c.dispute_status}</span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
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
                {ledger.length === 0 ? (
                  <tr><td colSpan={4} className="py-6 text-center text-slate-500">No ledger entries yet.</td></tr>
                ) : ledger.map((l) => (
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
                {withdrawals.length === 0 ? (
                  <tr><td colSpan={5} className="py-6 text-center text-slate-500">No withdrawal requests yet.</td></tr>
                ) : withdrawals.map((w) => (
                  <tr key={w.id}>
                    <td className="py-3 pr-4 font-bold">{w.full_name} ({w.public_id})</td>
                    <td className="py-3 pr-4 font-extrabold text-purple-700">{formatINR(w.amount_inr)}</td>
                    <td className="py-3 pr-4 text-slate-600">
                      <div>{w.payout_destination}</div>
                      {w.transaction_ref && <div className="text-[10px] font-bold text-emerald-700">Ref: {w.transaction_ref}</div>}
                    </td>
                    <td className="py-3 pr-4 uppercase text-[10px] font-bold">{w.status}</td>
                    <td className="py-3 flex gap-1.5">
                      {w.status === 'pending' && (
                        <button
                          onClick={() => runAction(async () => {
                            await apiFetch(`/api/admin/withdrawals/${w.id}`, { method: 'PUT', body: { action: 'approve' } });
                            await loadWithdrawals();
                          }, 'Withdrawal approved for payout.')}
                          className="rounded-lg bg-blue-100 px-2.5 py-1 font-bold text-blue-700"
                        >
                          Approve
                        </button>
                      )}
                      {(w.status === 'pending' || w.status === 'approved') && (
                        <>
                          <button
                            onClick={() => {
                              const ref = window.prompt('Enter bank/UPI UTR reference (optional):', `UTR${Date.now()}`);
                              if (ref === null) return;
                              runAction(async () => {
                                await apiFetch(`/api/admin/withdrawals/${w.id}`, { method: 'PUT', body: { action: 'pay', transactionRef: ref || `UTR${Date.now()}` } });
                                await loadWithdrawals();
                              }, 'Marked Paid');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2.5 py-1 font-bold text-emerald-700"
                          >
                            <Check className="h-3 w-3" /> Pay
                          </button>
                          <button
                            onClick={() => runAction(async () => {
                              await apiFetch(`/api/admin/withdrawals/${w.id}`, { method: 'PUT', body: { action: 'reject' } });
                              await loadWithdrawals();
                            }, 'Rejected & refunded to host balance.')}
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
          <div className="space-y-4">
            <div className="cupid-card rounded-3xl p-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-extrabold text-[#1E1646]">Download Full Financial Ledger (CSV)</h3>
                <p className="text-xs text-slate-500">Safety reports open: {reports.filter((r) => r.status === 'open').length} / {reports.length} total</p>
              </div>
              <button onClick={exportCsv} className="btn-primary"><Download className="h-4 w-4" /> Export CSV</button>
            </div>

            <div className="cupid-card rounded-3xl p-5 overflow-x-auto">
              <h3 className="text-sm font-extrabold text-[#1E1646] mb-3">Safety & Moderation Reports</h3>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-purple-100 text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Reporter</th><th className="py-2 pr-4">Reported User</th><th className="py-2 pr-4">Reason</th>
                    <th className="py-2 pr-4">Status</th><th className="py-2">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-purple-50">
                  {reports.length === 0 ? (
                    <tr><td colSpan={5} className="py-6 text-center text-slate-500">No safety reports submitted.</td></tr>
                  ) : reports.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 pr-4 font-semibold">{r.reporter_name} ({r.reporter_public_id})</td>
                      <td className="py-2.5 pr-4 font-semibold text-rose-600">{r.reported_name} ({r.reported_public_id})</td>
                      <td className="py-2.5 pr-4">
                        <div className="font-bold text-[#1E1646]">{r.reason}</div>
                        {r.details && <div className="text-[11px] text-slate-500">{r.details}</div>}
                      </td>
                      <td className="py-2.5 pr-4 uppercase text-[10px] font-bold">{r.status}</td>
                      <td className="py-2.5 flex gap-1.5">
                        {r.status !== 'resolved' && (
                          <button
                            onClick={() => runAction(async () => {
                              await apiFetch(`/api/admin/reports/${r.id}`, { method: 'PUT', body: { status: 'resolved' } });
                              await loadReports();
                            }, 'Report marked resolved.')}
                            className="rounded-lg bg-emerald-100 px-2.5 py-1 text-[10px] font-bold text-emerald-700"
                          >
                            Resolve
                          </button>
                        )}
                        {r.status === 'open' && (
                          <button
                            onClick={() => runAction(async () => {
                              await apiFetch(`/api/admin/reports/${r.id}`, { method: 'PUT', body: { status: 'dismissed' } });
                              await loadReports();
                            }, 'Report dismissed.')}
                            className="rounded-lg bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-600"
                          >
                            Dismiss
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="cupid-card rounded-3xl p-5 overflow-x-auto">
              <h3 className="text-sm font-extrabold text-[#1E1646] mb-3">Security & Activity Audit Logs</h3>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-purple-100 text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Time</th><th className="py-2 pr-4">Actor</th><th className="py-2 pr-4">Action</th><th className="py-2">Target</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-purple-50">
                  {auditLogs.length === 0 ? (
                    <tr><td colSpan={4} className="py-5 text-center text-slate-500">No audit logs yet.</td></tr>
                  ) : auditLogs.slice(0, 40).map((a) => (
                    <tr key={a.id}>
                      <td className="py-2 pr-4 text-slate-500 whitespace-nowrap">{formatDateTime(a.created_at)}</td>
                      <td className="py-2 pr-4 font-semibold">{a.actor_public_id || a.actor_role}</td>
                      <td className="py-2 pr-4 font-mono text-[11px] text-purple-700">{a.action}</td>
                      <td className="py-2 text-slate-600">{a.target_type} {a.target_id}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* SETTINGS & MONITORING */}
        {section === 'settings' && (
          <div className="grid gap-5 lg:grid-cols-12">
            <div className="cupid-card rounded-3xl p-6 lg:col-span-7 space-y-4">
              {settings.map((s) => (
                <div key={s.key}>
                  <label className="block text-xs font-extrabold text-purple-800 mb-1">{s.key}</label>
                  <input className="input-field" value={settingsDraft[s.key] ?? ''} onChange={(e) => setSettingsDraft({ ...settingsDraft, [s.key]: e.target.value })} />
                  <p className="text-[11px] text-slate-500 mt-0.5">{s.description}</p>
                </div>
              ))}
              <button
                onClick={() => runAction(async () => {
                  await apiFetch('/api/admin/settings', { method: 'PUT', body: { settings: settingsDraft } });
                }, 'Settings saved!')}
                className="btn-primary"
              >
                Save Settings
              </button>
            </div>
            {metrics && (
              <div className="cupid-card rounded-3xl p-6 lg:col-span-5 space-y-3 h-fit">
                <h3 className="text-base font-extrabold text-[#1E1646]">System & Call Diagnostics</h3>
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-xl bg-[#F8F5FF] p-3"><div className="text-slate-500">Environment</div><div className="font-extrabold uppercase">{metrics.env}</div></div>
                  <div className="rounded-xl bg-[#F8F5FF] p-3"><div className="text-slate-500">Database</div><div className="font-extrabold uppercase">{metrics.dbMode}</div></div>
                  <div className="rounded-xl bg-[#F8F5FF] p-3"><div className="text-slate-500">Payments</div><div className="font-extrabold text-[11px]">{metrics.paymentMode}</div></div>
                  <div className="rounded-xl bg-[#F8F5FF] p-3"><div className="text-slate-500">TURN Relay</div><div className={`font-extrabold ${metrics.hasTurnRelay ? 'text-emerald-600' : 'text-amber-600'}`}>{metrics.hasTurnRelay ? 'Active' : 'Missing'}</div></div>
                  <div className="rounded-xl bg-[#F8F5FF] p-3"><div className="text-slate-500">Memory (RSS / Heap)</div><div className="font-extrabold">{metrics.memoryMb?.rss} / {metrics.memoryMb?.heapUsed} MB</div></div>
                  <div className="rounded-xl bg-[#F8F5FF] p-3"><div className="text-slate-500">Uptime / Sockets</div><div className="font-extrabold">{metrics.uptimeSec}s / {metrics.connectedSockets}</div></div>
                  <div className="rounded-xl bg-[#F8F5FF] p-3"><div className="text-slate-500">Calls (Att / Conn / Fail)</div><div className="font-extrabold">{metrics.calls?.attempted || 0} / {metrics.calls?.connected || 0} / {metrics.calls?.failed || 0}</div></div>
                  <div className="rounded-xl bg-[#F8F5FF] p-3"><div className="text-slate-500">API Errors</div><div className="font-extrabold">{metrics.apiErrors || 0}</div></div>
                  <div className="rounded-xl bg-[#F8F5FF] p-3"><div className="text-slate-500">API Latency (avg / p95)</div><div className="font-extrabold">{metrics.perf?.avgLatencyMs || 0} / {metrics.perf?.p95LatencyMs || 0} ms</div></div>
                  <div className="rounded-xl bg-[#F8F5FF] p-3"><div className="text-slate-500">Closed-App Push (FCM)</div><div className={`font-extrabold ${metrics.pushConfigured ? 'text-emerald-600' : 'text-amber-600'}`}>{metrics.pushConfigured ? 'Active' : 'In-App Only'}</div></div>
                </div>
              </div>
            )}
            <div className="cupid-card rounded-3xl p-6 lg:col-span-12 space-y-3">
              <h3 className="text-base font-extrabold text-[#1E1646]">Broadcast System Announcement</h3>
              <p className="text-xs text-slate-500">Sends a persistent in-app notification (plus live WebSocket alert) to active users.</p>
              <div className="grid gap-3 md:grid-cols-4">
                <select className="input-field text-xs" value={announcement.targetRole} onChange={(e) => setAnnouncement({ ...announcement, targetRole: e.target.value })}>
                  <option value="all">All Active Users</option>
                  <option value="male">Male Users Only</option>
                  <option value="female">Female Hosts Only</option>
                </select>
                <input className="input-field text-xs md:col-span-3" placeholder="Announcement title (e.g. Scheduled Maintenance)" value={announcement.title} onChange={(e) => setAnnouncement({ ...announcement, title: e.target.value })} />
              </div>
              <textarea className="input-field text-xs min-h-[70px]" placeholder="Write your message..." value={announcement.body} onChange={(e) => setAnnouncement({ ...announcement, body: e.target.value })} />
              <button
                onClick={() => runAction(async () => {
                  const r = await apiFetch('/api/admin/announcements', { method: 'POST', body: announcement });
                  setAnnouncement({ targetRole: 'all', title: '', body: '' });
                  return r.message;
                }, (msg) => msg)}
                className="btn-primary text-xs"
              >
                Send Announcement
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
