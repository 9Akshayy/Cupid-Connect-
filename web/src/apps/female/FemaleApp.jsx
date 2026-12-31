import React, { useState, useEffect, useCallback } from 'react';
import {
  Home,
  PhoneIncoming,
  IndianRupee,
  Wallet,
  User,
  Settings,
  ChevronRight,
  PhoneCall,
  Clock,
  Calendar,
  TrendingUp,
  LogOut,
  Camera,
  AlertCircle,
  Power,
  ScanFace,
  RefreshCw,
  Trash2,
  Flag,
  Ban,
  Video,
  Phone,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useCall } from '../../context/CallContext';
import { apiFetch, formatINR, formatDateTime } from '../../lib/api';
import { requestNotificationPermissionQuietly, unlockRingAudio } from '../../lib/ringtone';
import { CupidMark } from '../../components/CupidLogo';
import FaceLoginModal from '../../components/FaceLoginModal';
import NotificationsButton from '../../components/NotificationsButton';
import ActiveSessionsCard from '../../components/ActiveSessionsCard';

export default function FemaleApp() {
  const { user, logout, refreshMe, notify, disableFaceLogin } = useAuth();
  const { lastCallEndedAt, startCall, notifBump } = useCall();
  const [showFaceEnroll, setShowFaceEnroll] = useState(false);
  const [tab, setTab] = useState('home'); // home | incoming | earnings | withdrawals | profile
  const [dash, setDash] = useState(null);
  const [dashError, setDashError] = useState('');
  const [calls, setCalls] = useState([]);
  const [callsError, setCallsError] = useState('');
  const [earningsData, setEarningsData] = useState({ callEarnings: [] });
  const [earningsError, setEarningsError] = useState('');
  const [withdrawals, setWithdrawals] = useState([]);
  const [wdError, setWdError] = useState('');
  const [blockedUsers, setBlockedUsers] = useState([]);
  const [earnFilter, setEarnFilter] = useState('month');

  const [wdAmount, setWdAmount] = useState('500');
  const [wdMethod, setWdMethod] = useState('upi');
  const [wdDest, setWdDest] = useState('');
  const [submittingWd, setSubmittingWd] = useState(false);

  const [editBio, setEditBio] = useState(user?.bio || '');
  const [editCity, setEditCity] = useState(user?.city || '');
  const [editUpi, setEditUpi] = useState('');
  const [editBankName, setEditBankName] = useState('');
  const [editBankNum, setEditBankNum] = useState('');
  const [editIfsc, setEditIfsc] = useState('');
  const [photoFile, setPhotoFile] = useState(null);
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    setEditCity(user?.city || '');
    setEditBio(user?.bio || '');
  }, [user?.city, user?.bio]);

  const loadDashboard = useCallback(async () => {
    setDashError('');
    try {
      const data = await apiFetch('/api/female/dashboard');
      setDash(data);
      setEditUpi(data.profile.upiId || '');
      setEditBankName(data.profile.bankAccountName || '');
      setEditBankNum(data.profile.bankAccountNumber || '');
      setEditIfsc(data.profile.bankIfsc || '');
      setWdDest((prev) => prev || data.profile.upiId || '');
    } catch (err) {
      setDashError(err.message || 'Could not load host dashboard.');
    }
  }, []);

  const loadCalls = useCallback(async () => {
    setCallsError('');
    try {
      const data = await apiFetch('/api/calls/history');
      setCalls(data.calls || []);
    } catch (err) {
      setCallsError(err.message || 'Could not load calls.');
    }
  }, []);

  const loadEarnings = useCallback(async () => {
    setEarningsError('');
    try {
      const data = await apiFetch('/api/female/earnings');
      setEarningsData(data);
    } catch (err) {
      setEarningsError(err.message || 'Could not load earnings history.');
    }
  }, []);

  const loadWithdrawals = useCallback(async () => {
    setWdError('');
    try {
      const data = await apiFetch('/api/female/withdrawals');
      setWithdrawals(data.withdrawals || []);
    } catch (err) {
      setWdError(err.message || 'Could not load withdrawals.');
    }
  }, []);

  const loadBlocked = useCallback(async () => {
    try {
      const data = await apiFetch('/api/profiles/blocked');
      setBlockedUsers(data.blocked || []);
    } catch (err) {
      notify(err.message || 'Could not load blocked users.', 'error');
    }
  }, [notify]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    window.scrollTo(0, 0);
    if (tab === 'incoming') loadCalls();
    if (tab === 'earnings') loadEarnings();
    if (tab === 'withdrawals') loadWithdrawals();
    if (tab === 'profile') loadBlocked();
  }, [tab, loadCalls, loadEarnings, loadWithdrawals, loadBlocked]);

  // Auto-refresh host earnings, calls, and balance immediately when a call ends
  useEffect(() => {
    if (!lastCallEndedAt) return;
    loadDashboard();
    if (tab === 'incoming') loadCalls();
    if (tab === 'earnings') loadEarnings();
    if (tab === 'withdrawals') loadWithdrawals();
  }, [lastCallEndedAt, tab, loadDashboard, loadCalls, loadEarnings, loadWithdrawals]);

  const toggleOnline = async () => {
    if (!dash) return;
    const next = !dash?.profile?.isOnline;
    if (next) {
      unlockRingAudio();
      requestNotificationPermissionQuietly();
    }
    try {
      const res = await apiFetch('/api/female/availability', { method: 'PUT', body: { isOnline: next } });
      notify(res.message, next ? 'success' : 'info');
      loadDashboard();
    } catch (err) {
      notify(err.message || 'Could not change availability.', 'error');
    }
  };

  const handleMethodChange = (method) => {
    setWdMethod(method);
    if (method === 'upi') {
      setWdDest(dash?.profile?.upiId || '');
    } else if (dash?.profile?.bankAccountNumber) {
      setWdDest(`${dash.profile.bankAccountName || ''} | A/C ${dash.profile.bankAccountNumber} | IFSC ${dash.profile.bankIfsc || ''}`);
    } else {
      setWdDest('');
    }
  };

  const handleRequestWithdrawal = async (e) => {
    e.preventDefault();
    setSubmittingWd(true);
    try {
      const res = await apiFetch('/api/female/withdrawals', {
        method: 'POST',
        body: { amountInr: Number(wdAmount), payoutMethod: wdMethod, payoutDestination: wdDest },
      });
      notify(res.message, 'success');
      setWdAmount(String(dash?.stats?.minWithdrawalInr || 500));
      loadDashboard();
      loadWithdrawals();
    } catch (err) {
      notify(err.message || 'Withdrawal request failed.', 'error');
    } finally {
      setSubmittingWd(false);
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const fd = new FormData();
      fd.append('city', editCity);
      fd.append('bio', editBio);
      if (photoFile) fd.append('photo', photoFile);
      await apiFetch('/api/auth/profile', { method: 'PUT', body: fd });
      await apiFetch('/api/female/payout-details', {
        method: 'PUT',
        body: { upiId: editUpi, bankAccountName: editBankName, bankAccountNumber: editBankNum, bankIfsc: editIfsc },
      });
      await refreshMe();
      await loadDashboard();
      setPhotoFile(null);
      notify('Host profile & payout settings saved!', 'success');
    } catch (err) {
      notify(err.message || 'Could not save host settings.', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleReportCaller = async (peer, callSessionId) => {
    const reason = window.prompt(`Report ${peer?.name}: Enter reason:`);
    if (!reason || !reason.trim()) return;
    try {
      const res = await apiFetch('/api/profiles/report', {
        method: 'POST',
        body: { reportedUserId: peer.id, callSessionId, reason: reason.trim() },
      });
      notify(res.message, 'success');
    } catch (err) {
      notify(err.message || 'Report failed.', 'error');
    }
  };

  const handleBlockCaller = async (peer) => {
    if (!window.confirm(`Block ${peer?.name}? They will no longer be able to call you.`)) return;
    try {
      const res = await apiFetch('/api/profiles/block', {
        method: 'POST',
        body: { blockedUserId: peer.id },
      });
      notify(res.message, 'success');
      loadBlocked();
    } catch (err) {
      notify(err.message || 'Could not block caller.', 'error');
    }
  };

  const isOnline = Boolean(dash?.profile?.isOnline);
  const approved = dash?.profile?.approvalStatus === 'approved' && dash?.profile?.idVerified;
  const rate = dash?.profile?.ratePerMinute || 30;
  const minWithdrawal = dash?.stats?.minWithdrawalInr || 500;

  const navItems = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'incoming', label: 'Calls', icon: PhoneIncoming },
    { id: 'earnings', label: 'Earnings', icon: IndianRupee },
    { id: 'withdrawals', label: 'Withdrawals', icon: Wallet },
    { id: 'profile', label: 'Profile', icon: User },
  ];

  return (
    <div className="min-h-screen w-full flex justify-center bg-[#EBE5FA]">
      <div className="relative w-full max-w-[430px] min-h-screen bg-[#F7F3FF] pb-24 shadow-[0_0_55px_rgba(91,33,182,0.16)] border-x border-purple-100/80 overflow-x-hidden">
        {/* Top White Bar */}
        <header className="bg-white border-b border-purple-100 sticky top-0 z-40">
          <div className="px-4 py-3.5 flex items-center justify-between">
            <div className="flex items-center gap-2 text-lg font-extrabold text-[#1E1646]">
              <CupidMark size={30} />
              <span>{tab === 'earnings' ? 'Earnings History' : tab === 'withdrawals' ? 'Withdrawals' : tab === 'incoming' ? 'Call History' : 'My Dashboard'}</span>
            </div>
            <div className="flex items-center gap-2">
              <NotificationsButton liveBump={notifBump} />
              <button
                onClick={() => setTab('profile')}
                aria-label="Open Host Profile Settings"
                className="rounded-full bg-purple-50 p-2 text-purple-700 hover:bg-purple-100"
              >
                <Settings className="h-5 w-5" />
              </button>
            </div>
          </div>
        </header>

        <main className="px-3.5 py-4 space-y-4">
          {dashError && (
            <div className="rounded-2xl bg-rose-50 border border-rose-200 p-3 flex items-center justify-between gap-2 text-xs text-rose-700">
              <span className="flex items-center gap-1.5"><AlertCircle className="h-4 w-4 shrink-0" /> {dashError}</span>
              <button onClick={loadDashboard} className="inline-flex items-center gap-1 font-bold underline shrink-0">
                <RefreshCw className="h-3 w-3" /> Retry
              </button>
            </div>
          )}

          {dash && !approved && (
            <div className="flex items-start gap-2.5 rounded-2xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-800">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                Your account status is <strong className="uppercase">{dash.profile.approvalStatus}</strong>. Admin identity verification & approval are required before going online.
              </span>
            </div>
          )}

          {/* HOME */}
          {tab === 'home' && (
            <div className="space-y-4">
              <div className="cupid-card rounded-3xl p-4 flex items-center justify-between">
                <div className="flex items-center gap-3.5">
                  <img
                    src={user?.photo_url || '/avatars/female_1.jpg'}
                    onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/avatars/female_1.jpg'; }}
                    alt=""
                    className="h-16 w-16 rounded-full object-cover object-top border-2 border-purple-200 shadow"
                  />
                  <div>
                    <h2 className="text-lg font-extrabold text-[#1E1646]">{user?.full_name}</h2>
                    <p className="text-xs font-semibold text-slate-500">ID: {user?.public_id} • ₹{rate}/min</p>
                    <span className={`mt-1 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${isOnline ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${isOnline ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
                      {isOnline ? 'Online' : 'Offline'}
                    </span>
                  </div>
                </div>
                <button
                  onClick={toggleOnline}
                  aria-label={isOnline ? 'Go Offline' : 'Go Online'}
                  className={`rounded-xl p-2.5 transition ${isOnline ? 'bg-emerald-500 text-white shadow' : 'bg-slate-100 text-slate-500'}`}
                  title="Toggle Availability"
                >
                  <Power className="h-5 w-5" />
                </button>
              </div>

              {/* 2x2 Pastel Stat Grid */}
              <div className="grid grid-cols-2 gap-3.5">
                <div className="rounded-3xl bg-[#EFEAFF] p-4 text-center border border-purple-100">
                  <PhoneCall className="mx-auto h-5 w-5 text-purple-600" />
                  <div className="mt-1.5 text-2xl font-extrabold text-[#1E1646]">{dash?.stats?.completedCalls ?? 0}</div>
                  <div className="text-xs font-semibold text-slate-600">Total Calls</div>
                </div>
                <div className="rounded-3xl bg-[#E7FBEF] p-4 text-center border border-emerald-100">
                  <Clock className="mx-auto h-5 w-5 text-emerald-600" />
                  <div className="mt-1.5 text-2xl font-extrabold text-[#1E1646]">{dash?.stats?.totalConnectedMinutes ?? 0}m</div>
                  <div className="text-xs font-semibold text-slate-600">Total Minutes</div>
                </div>
                <div className="rounded-3xl bg-[#FFEAF4] p-4 text-center border border-pink-100">
                  <IndianRupee className="mx-auto h-5 w-5 text-pink-600" />
                  <div className="mt-1.5 text-2xl font-extrabold text-[#1E1646]">{formatINR(dash?.stats?.totalEarnings)}</div>
                  <div className="text-xs font-semibold text-slate-600">Total Earnings</div>
                </div>
                <div className="rounded-3xl bg-[#E8F3FF] p-4 text-center border border-sky-100">
                  <Calendar className="mx-auto h-5 w-5 text-sky-600" />
                  <div className="mt-1.5 text-2xl font-extrabold text-[#1E1646]">{formatINR(dash?.stats?.dailyEarnings)}</div>
                  <div className="text-xs font-semibold text-slate-600">Today</div>
                </div>
              </div>

              {/* Withdrawal Balance Card */}
              <div className="cupid-card rounded-3xl p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-slate-500">Withdrawal Balance</div>
                  <div className="text-2xl font-extrabold text-[#1E1646] mt-0.5">
                    {formatINR(dash?.stats?.availableBalance)}
                  </div>
                </div>
                <button onClick={() => setTab('withdrawals')} className="btn-primary rounded-xl px-4 py-2.5 text-xs">
                  Withdraw Request
                </button>
              </div>

              {/* Menu List Rows */}
              <div className="cupid-card rounded-3xl divide-y divide-purple-50 overflow-hidden">
                <button onClick={() => setTab('earnings')} className="w-full flex items-center justify-between px-4 py-3.5 hover:bg-purple-50/60">
                  <span className="flex items-center gap-3 text-sm font-bold text-[#1E1646]">
                    <IndianRupee className="h-4 w-4 text-purple-600" /> Earnings History
                  </span>
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                </button>
                <button onClick={() => setTab('incoming')} className="w-full flex items-center justify-between px-4 py-3.5 hover:bg-purple-50/60">
                  <span className="flex items-center gap-3 text-sm font-bold text-[#1E1646]">
                    <PhoneIncoming className="h-4 w-4 text-purple-600" /> Call History
                  </span>
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                </button>
                <button onClick={() => setTab('profile')} className="w-full flex items-center justify-between px-4 py-3.5 hover:bg-purple-50/60">
                  <span className="flex items-center gap-3 text-sm font-bold text-[#1E1646]">
                    <User className="h-4 w-4 text-purple-600" /> My Profile
                  </span>
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                </button>
                <div className="flex items-center justify-between px-4 py-3.5">
                  <span className="flex items-center gap-3 text-sm font-bold text-[#1E1646]">
                    <Power className="h-4 w-4 text-purple-600" /> {isOnline ? 'Go Offline' : 'Go Online'}
                  </span>
                  <button
                    onClick={toggleOnline}
                    aria-label={isOnline ? 'Switch Offline' : 'Switch Online'}
                    className={`relative h-6 w-11 rounded-full transition ${isOnline ? 'bg-purple-600' : 'bg-slate-300'}`}
                  >
                    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${isOnline ? 'left-5' : 'left-0.5'}`} />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* EARNINGS HISTORY */}
          {tab === 'earnings' && (
            <div className="space-y-4">
              {earningsError && (
                <div className="rounded-2xl bg-rose-50 border border-rose-200 p-3 flex items-center justify-between text-xs text-rose-700">
                  <span>{earningsError}</span>
                  <button onClick={loadEarnings} className="font-bold underline">Retry</button>
                </div>
              )}

              <div className="cupid-header-grad rounded-3xl p-6 text-white shadow-xl">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="text-xs font-semibold text-purple-200">Total Earnings</div>
                    <div className="mt-1 text-4xl font-extrabold">{formatINR(dash?.stats?.totalEarnings)}</div>
                  </div>
                  <TrendingUp className="h-7 w-7 text-[#FDE047]" />
                </div>
                <div className="mt-5 flex items-end justify-between gap-2 h-16 px-1">
                  {[28, 36, 44, 52, 62, 72, 85, 98].map((h, i) => (
                    <div
                      key={i}
                      style={{ height: `${h}%` }}
                      className="flex-1 rounded-t-md bg-gradient-to-t from-[#EAB308] to-[#FEF08A] opacity-95"
                    />
                  ))}
                </div>
              </div>

              <div className="flex gap-2 border-b border-purple-100 pb-1">
                {[
                  { id: 'month', label: 'This Month' },
                  { id: 'last', label: 'Last Month' },
                  { id: 'all', label: 'All Time' },
                ].map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setEarnFilter(f.id)}
                    className={`px-4 py-2 text-xs font-bold rounded-t-xl border-b-2 transition ${
                      earnFilter === f.id ? 'border-purple-700 text-purple-700' : 'border-transparent text-slate-500'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="space-y-2.5">
                {(() => {
                  const now = new Date();
                  const filtered = earningsData.callEarnings.filter((e) => {
                    if (earnFilter === 'all') return true;
                    const dt = new Date(e.startedAt);
                    if (earnFilter === 'month') {
                      return dt.getMonth() === now.getMonth() && dt.getFullYear() === now.getFullYear();
                    }
                    const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
                    return dt.getMonth() === lastMonth.getMonth() && dt.getFullYear() === lastMonth.getFullYear();
                  });
                  if (filtered.length === 0) {
                    return (
                      <div className="cupid-card rounded-2xl p-6 text-center text-xs text-slate-500">
                        No earnings recorded for this period yet.
                      </div>
                    );
                  }
                  return filtered.map((e) => (
                    <div key={e.id} className="cupid-card rounded-2xl p-3.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <img
                          src={e.callerPhoto || '/avatars/male_1.jpg'}
                          onError={(ev) => { ev.currentTarget.onerror = null; ev.currentTarget.src = '/avatars/male_1.jpg'; }}
                          alt={e.callerName}
                          className="h-11 w-11 rounded-full object-cover object-top border border-purple-100"
                        />
                        <div>
                          <div className="text-sm font-bold text-[#1E1646]">Call with {e.callerName}</div>
                          <div className="text-[11px] text-slate-500">{e.connectedMinutes} min • ₹{e.ratePerMinute}/min</div>
                          <div className="text-[10px] text-slate-400">{formatDateTime(e.startedAt)}</div>
                        </div>
                      </div>
                      <div className="text-base font-extrabold text-emerald-600">{formatINR(e.earnedInr)}</div>
                    </div>
                  ));
                })()}
              </div>
            </div>
          )}

          {/* INCOMING / CALL LOGS */}
          {tab === 'incoming' && (
            <div className="space-y-2.5">
              {callsError && (
                <div className="rounded-2xl bg-rose-50 border border-rose-200 p-3 flex items-center justify-between text-xs text-rose-700">
                  <span>{callsError}</span>
                  <button onClick={loadCalls} className="font-bold underline">Retry</button>
                </div>
              )}
              {calls.length === 0 ? (
                <div className="cupid-card rounded-2xl p-6 text-center text-xs text-slate-500">
                  No incoming or completed calls yet. Toggle Online on Home to receive live calls.
                </div>
              ) : (
                calls.map((c) => (
                  <div key={c.id} className="cupid-card rounded-2xl p-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <img
                          src={c.peer?.photoUrl || '/avatars/male_1.jpg'}
                          onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/avatars/male_1.jpg'; }}
                          alt=""
                          className="h-11 w-11 rounded-full object-cover object-top"
                        />
                        <div>
                          <div className="text-sm font-bold text-[#1E1646]">{c.peer?.name} ({c.peer?.publicId})</div>
                          <div className="text-xs text-slate-500"><span className="capitalize">{c.callType}</span> • {formatDateTime(c.startedAt)}</div>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-sm font-extrabold text-emerald-600">{formatINR(c.femaleEarnedInr || 0)}</div>
                        <div className="text-[10px] font-bold uppercase text-slate-400">{c.durationFormatted} • {c.status}</div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-purple-50 text-[10px] font-bold">
                      <div className="flex gap-1.5">
                        <button
                          onClick={() => startCall(c.peer, 'video')}
                          aria-label={`Video call ${c.peer?.name}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-purple-100 px-2 py-1 text-purple-700 hover:bg-purple-200"
                        >
                          <Video className="h-3 w-3" /> Video
                        </button>
                        <button
                          onClick={() => startCall(c.peer, 'audio')}
                          aria-label={`Audio call ${c.peer?.name}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2 py-1 text-emerald-700 hover:bg-emerald-200"
                        >
                          <Phone className="h-3 w-3" /> Audio
                        </button>
                      </div>
                      <div className="flex gap-3">
                        <button onClick={() => handleReportCaller(c.peer, c.id)} className="inline-flex items-center gap-0.5 text-amber-700">
                          <Flag className="h-3 w-3" /> Report
                        </button>
                        <button onClick={() => handleBlockCaller(c.peer)} className="inline-flex items-center gap-0.5 text-rose-600">
                          <Ban className="h-3 w-3" /> Block
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* WITHDRAWALS */}
          {tab === 'withdrawals' && (
            <div className="space-y-4">
              {wdError && (
                <div className="rounded-2xl bg-rose-50 border border-rose-200 p-3 flex items-center justify-between text-xs text-rose-700">
                  <span>{wdError}</span>
                  <button onClick={loadWithdrawals} className="font-bold underline">Retry</button>
                </div>
              )}

              <form onSubmit={handleRequestWithdrawal} className="cupid-card rounded-3xl p-4 space-y-3">
                <div className="text-xs font-semibold text-slate-500">Available Withdrawal Balance</div>
                <div className="text-3xl font-extrabold text-purple-700">{formatINR(dash?.stats?.availableBalance)}</div>
                <div>
                  <input
                    type="number"
                    min={minWithdrawal}
                    className="input-field"
                    value={wdAmount}
                    onChange={(e) => setWdAmount(e.target.value)}
                    placeholder={`Amount (min ₹${minWithdrawal})`}
                    required
                  />
                  <p className="text-[10px] text-slate-500 mt-1">Minimum withdrawal: {formatINR(minWithdrawal)}</p>
                </div>
                <select className="input-field" value={wdMethod} onChange={(e) => handleMethodChange(e.target.value)}>
                  <option value="upi">UPI Payout</option>
                  <option value="bank">Bank Transfer</option>
                </select>
                <input className="input-field" value={wdDest} onChange={(e) => setWdDest(e.target.value)} placeholder="UPI ID or Bank details" required />
                <button type="submit" disabled={submittingWd} className="btn-primary w-full py-3 rounded-2xl disabled:opacity-60">
                  {submittingWd ? 'Submitting...' : 'Submit Withdrawal Request'}
                </button>
              </form>

              <div className="cupid-card rounded-3xl p-4 space-y-2.5">
                <h3 className="text-base font-extrabold text-[#1E1646] mb-2">Payout History</h3>
                {withdrawals.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-3">No withdrawal requests yet.</p>
                ) : (
                  withdrawals.map((w) => (
                    <div key={w.id} className="flex items-center justify-between rounded-2xl bg-[#F8F5FF] p-3">
                      <div>
                        <div className="text-sm font-extrabold text-[#1E1646]">{formatINR(w.amountInr)} • <span className="uppercase text-xs text-purple-600">{w.payoutMethod}</span></div>
                        <div className="text-[11px] text-slate-500">{w.payoutDestination}</div>
                        {w.transactionRef && <div className="text-[10px] font-semibold text-emerald-700">Ref: {w.transactionRef}</div>}
                      </div>
                      <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${w.status === 'paid' ? 'bg-emerald-100 text-emerald-700' : w.status === 'rejected' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700'}`}>
                        {w.status}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* PROFILE */}
          {tab === 'profile' && (
            <div className="space-y-4">
              <form onSubmit={handleSaveProfile} className="cupid-card rounded-3xl p-5 space-y-3.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-extrabold text-[#1E1646]">Profile & Payout Details</h3>
                  <button type="button" onClick={logout} className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-600">
                    <LogOut className="h-4 w-4" /> Sign Out
                  </button>
                </div>

                <div className="rounded-2xl bg-[#F8F5FF] border border-purple-100 p-3 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <ScanFace className="h-5 w-5 text-purple-600" />
                    <div>
                      <div className="text-xs font-extrabold text-[#1E1646]">Face Login</div>
                      <div className="text-[10px] text-slate-500">
                        {user?.face_login_enabled ? 'Enabled • Ready to scan' : 'Not set up yet'}
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <button type="button" onClick={() => setShowFaceEnroll(true)} className="rounded-xl cupid-btn-grad px-3 py-1.5 text-[10px] font-bold text-white">
                      {user?.face_login_enabled ? 'Re-scan' : 'Enable'}
                    </button>
                    {user?.face_login_enabled && (
                      <button type="button" onClick={disableFaceLogin} className="rounded-xl bg-rose-50 px-2.5 py-1.5 text-[10px] font-bold text-rose-600">
                        Off
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-3">
                  <input className="input-field" value={editCity} onChange={(e) => setEditCity(e.target.value)} placeholder="City" required />
                  <input className="input-field" value={editUpi} onChange={(e) => setEditUpi(e.target.value)} placeholder="UPI ID (name@okaxis)" />
                  <input className="input-field" value={editBankName} onChange={(e) => setEditBankName(e.target.value)} placeholder="Bank Account Name" />
                  <input className="input-field" value={editBankNum} onChange={(e) => setEditBankNum(e.target.value)} placeholder="Bank Account Number" />
                  <input className="input-field" value={editIfsc} onChange={(e) => setEditIfsc(e.target.value)} placeholder="IFSC Code" />
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-purple-50 border border-purple-200 px-3 py-2 text-xs font-bold text-purple-700">
                    <Camera className="h-4 w-4" /> {photoFile ? photoFile.name : 'Upload Photo'}
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => setPhotoFile(e.target.files?.[0] || null)} />
                  </label>
                </div>
                <textarea rows={3} className="input-field" value={editBio} onChange={(e) => setEditBio(e.target.value)} placeholder="Introduction" />
                <button type="submit" disabled={savingProfile} className="btn-primary w-full py-3 rounded-2xl disabled:opacity-60">
                  {savingProfile ? 'Saving...' : 'Save Settings'}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (!window.confirm('Delete your host account permanently?')) return;
                    try {
                      await apiFetch('/api/auth/account', { method: 'DELETE' });
                      logout();
                      notify('Your account has been deleted.', 'info');
                    } catch (err) {
                      notify(err.message || 'Could not delete account.', 'error');
                    }
                  }}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-2xl bg-rose-50 text-rose-600 px-4 py-2 text-xs font-bold hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete Account
                </button>
              </form>

              <ActiveSessionsCard />

              {blockedUsers.length > 0 && (
                <div className="cupid-card rounded-3xl p-5 space-y-2.5">
                  <h3 className="text-sm font-extrabold text-[#1E1646]">Blocked Users</h3>
                  {blockedUsers.map((b) => (
                    <div key={b.id} className="flex items-center justify-between rounded-2xl bg-[#F8F5FF] p-2.5 text-xs">
                      <span className="font-bold text-[#1E1646]">{b.full_name} ({b.public_id})</span>
                      <button
                        onClick={async () => {
                          try {
                            await apiFetch(`/api/profiles/block/${b.id}`, { method: 'DELETE' });
                            notify('User unblocked.', 'success');
                            loadBlocked();
                          } catch (err) {
                            notify(err.message || 'Could not unblock.', 'error');
                          }
                        }}
                        className="rounded-lg bg-purple-100 px-2.5 py-1 text-[10px] font-bold text-purple-700"
                      >
                        Unblock
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </main>

        {/* Bottom 5-Tab Nav Locked to Android 430px Shell */}
        <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] z-50 bg-white border-t border-purple-100 shadow-[0_-6px_25px_rgba(91,33,182,0.12)]">
          <div className="grid grid-cols-5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`flex flex-col items-center gap-0.5 py-2.5 text-[10px] font-bold transition ${
                    active ? 'text-purple-700' : 'text-slate-400'
                  }`}
                >
                  <Icon className="h-5 w-5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>

      <FaceLoginModal
        isOpen={showFaceEnroll}
        mode="enroll"
        onClose={() => setShowFaceEnroll(false)}
      />
    </div>
  );
}
