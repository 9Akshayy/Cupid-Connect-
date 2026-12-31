import React, { useState, useEffect, useCallback } from 'react';
import {
  Home,
  Search,
  Crown,
  History,
  User,
  Video,
  Phone,
  BadgeCheck,
  LogOut,
  Camera,
  Trash2,
  Calendar,
  CheckCircle2,
  ShieldCheck,
  Clock,
  Sparkles,
  ScanFace,
  Wallet,
  AlertCircle,
  RefreshCw,
  Flag,
  Ban,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useCall } from '../../context/CallContext';
import { apiFetch, formatINR, formatShortDate, formatDateTime } from '../../lib/api';
import { CupidMark } from '../../components/CupidLogo';
import FaceLoginModal from '../../components/FaceLoginModal';
import NotificationsButton from '../../components/NotificationsButton';
import ActiveSessionsCard from '../../components/ActiveSessionsCard';

function PortraitProfileCard({ profile, onVideo, onAudio, onOpenDetail }) {
  return (
    <div className="cupid-card h-full rounded-3xl overflow-hidden flex flex-col transition hover:shadow-xl">
      <button
        type="button"
        onClick={() => onOpenDetail(profile)}
        className="relative h-[212px] w-full shrink-0 bg-purple-100 overflow-hidden text-left"
      >
        <img
          src={profile.photoUrl || '/avatars/female_1.jpg'}
          loading="eager"
          decoding="async"
          onError={(e) => {
            e.currentTarget.onerror = null;
            e.currentTarget.src = '/avatars/female_1.jpg';
          }}
          alt={profile.fullName}
          className="h-full w-full object-cover object-top"
        />
        <span
          className={`absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold shadow ${
            profile.isOnline ? 'bg-emerald-500 text-white' : 'bg-slate-800/75 text-slate-100'
          }`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${profile.isOnline ? 'bg-white animate-pulse' : 'bg-slate-300'}`} />
          {profile.isOnline ? 'Online' : 'Offline'}
        </span>
        {profile.category === 'mature' && (
          <span className="absolute left-2.5 top-2.5 rounded-full bg-amber-400 text-[#2E1065] px-2 py-0.5 text-[10px] font-extrabold shadow">
            Mature
          </span>
        )}
      </button>

      <div className="p-2.5 flex-1 flex flex-col gap-1.5">
        <button
          type="button"
          onClick={() => onOpenDetail(profile)}
          className="flex items-center gap-1 min-w-0 h-[22px] text-left"
        >
          <h4 className="font-extrabold text-[13.5px] leading-tight text-[#1E1646] truncate">
            {profile.fullName.split(' ')[0]}
            {profile.category === 'mature' ? ' Aunty' : ''}, {profile.age}
          </h4>
          {profile.idVerified && (
            <BadgeCheck className="h-4 w-4 shrink-0 text-blue-500 fill-blue-500/15" />
          )}
        </button>
        <div className="text-[11px] font-bold text-purple-700 truncate">
          ₹{profile.ratePerMinute || 30}/min • {profile.city}
        </div>
        <div className="mt-auto pt-1 flex flex-col gap-1.5">
          <button onClick={() => onVideo(profile)} className="btn-primary w-full py-2 text-[11.5px] rounded-xl">
            <Video className="h-3.5 w-3.5" /> Video Call
          </button>
          <button onClick={() => onAudio(profile)} className="btn-secondary w-full py-2 text-[11.5px] rounded-xl">
            <Phone className="h-3.5 w-3.5" /> Audio Call
          </button>
        </div>
      </div>
    </div>
  );
}

export default function MaleApp() {
  const { user, subscription, logout, refreshMe, notify, disableFaceLogin } = useAuth();
  const { startCall, presenceMap, setSubscriptionPrompt, wsConnected, lastCallEndedAt, notifBump } = useCall();
  const [showFaceEnroll, setShowFaceEnroll] = useState(false);
  const [selectedProfile, setSelectedProfile] = useState(null);

  const [tab, setTab] = useState('home'); // home | discover | subscription | history | profile
  const [profiles, setProfiles] = useState([]);
  const [profilesLoading, setProfilesLoading] = useState(true);
  const [profilesError, setProfilesError] = useState('');

  const [plans, setPlans] = useState([]);
  const [subHistory, setSubHistory] = useState([]);
  const [walletInfo, setWalletInfo] = useState({ walletBalance: 0, callRatePerMinute: 30, availableMinutes: 0, transactions: [], ledger: [] });
  const [subLoading, setSubLoading] = useState(false);
  const [subError, setSubError] = useState('');

  const [calls, setCalls] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');

  const [blockedUsers, setBlockedUsers] = useState([]);

  const [filterCat, setFilterCat] = useState('all');
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [search, setSearch] = useState('');

  const [editName, setEditName] = useState(user?.full_name || '');
  const [editCity, setEditCity] = useState(user?.city || '');
  const [editBio, setEditBio] = useState(user?.bio || '');
  const [photoFile, setPhotoFile] = useState(null);
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    setEditName(user?.full_name || '');
    setEditCity(user?.city || '');
    setEditBio(user?.bio || '');
  }, [user?.full_name, user?.city, user?.bio]);

  const loadProfiles = useCallback(async () => {
    setProfilesLoading(true);
    setProfilesError('');
    try {
      const qs = new URLSearchParams();
      if (filterCat !== 'all') qs.set('category', filterCat);
      if (onlineOnly) qs.set('onlineOnly', 'true');
      if (search.trim()) qs.set('search', search.trim());
      const data = await apiFetch(`/api/profiles/female?${qs.toString()}`);
      setProfiles(data.profiles || []);
    } catch (err) {
      setProfiles([]);
      setProfilesError(err.message || 'Could not load available hosts.');
    } finally {
      setProfilesLoading(false);
    }
  }, [filterCat, onlineOnly, search]);

  const loadSubAndPlans = useCallback(async () => {
    setSubLoading(true);
    setSubError('');
    try {
      const [pData, sData, wData] = await Promise.all([
        apiFetch('/api/subscriptions/plans'),
        apiFetch('/api/subscriptions/me'),
        apiFetch('/api/wallet/me'),
      ]);
      setPlans(pData.plans || []);
      setSubHistory(sData.history || []);
      setWalletInfo(wData);
    } catch (err) {
      setSubError(err.message || 'Could not load wallet and plans.');
    } finally {
      setSubLoading(false);
    }
  }, []);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const data = await apiFetch('/api/calls/history');
      setCalls(data.calls || []);
    } catch (err) {
      setHistoryError(err.message || 'Could not load call history.');
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  const loadBlocked = useCallback(async () => {
    try {
      const data = await apiFetch('/api/profiles/blocked');
      setBlockedUsers(data.blocked || []);
    } catch (err) {
      notify(err.message || 'Could not load blocked list.', 'error');
    }
  }, [notify]);

  useEffect(() => {
    loadProfiles();
  }, [loadProfiles]);

  useEffect(() => {
    window.scrollTo(0, 0);
    if (tab === 'subscription') loadSubAndPlans();
    if (tab === 'history') loadHistory();
    if (tab === 'profile') loadBlocked();
  }, [tab, loadSubAndPlans, loadHistory, loadBlocked]);

  // Auto-refresh live data right after any connected/missed/rejected call ends
  useEffect(() => {
    if (!lastCallEndedAt) return;
    if (tab === 'history') loadHistory();
    if (tab === 'subscription') loadSubAndPlans();
  }, [lastCallEndedAt, tab, loadHistory, loadSubAndPlans]);

  const hydratedProfiles = profiles.map((p) => ({
    ...p,
    isOnline: presenceMap[p.id] !== undefined ? presenceMap[p.id] : p.isOnline,
  }));

  const totalSeconds = subscription?.total_seconds ?? subscription?.totalSeconds ?? 0;
  const remainingSeconds = subscription?.remaining_seconds ?? subscription?.remainingSeconds ?? 0;
  const hasActiveSub = Boolean(subscription && remainingSeconds > 0);
  const remainingHours = (remainingSeconds / 3600).toFixed(1);
  const progressPct = totalSeconds > 0 ? Math.min(100, Math.round((remainingSeconds / totalSeconds) * 100)) : 0;
  const daysLeft = hasActiveSub
    ? Math.max(0, Math.ceil((new Date(subscription.expires_at || subscription.expiresAt) - new Date()) / 86400000))
    : 0;

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const fd = new FormData();
      fd.append('fullName', editName);
      fd.append('city', editCity);
      fd.append('bio', editBio);
      if (photoFile) fd.append('photo', photoFile);
      await apiFetch('/api/auth/profile', { method: 'PUT', body: fd });
      await refreshMe();
      setPhotoFile(null);
      notify('Profile updated!', 'success');
    } catch (err) {
      notify(err.message || 'Could not update profile.', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleReportUser = async (targetUser, callSessionId = null) => {
    const reason = window.prompt(`Report ${targetUser.name || targetUser.fullName}: Enter reason (e.g. inappropriate behavior, fake profile):`);
    if (!reason || !reason.trim()) return;
    try {
      const res = await apiFetch('/api/profiles/report', {
        method: 'POST',
        body: { reportedUserId: targetUser.id, callSessionId, reason: reason.trim() },
      });
      notify(res.message, 'success');
    } catch (err) {
      notify(err.message || 'Could not submit report.', 'error');
    }
  };

  const handleBlockUser = async (targetUser) => {
    const name = targetUser.name || targetUser.fullName;
    if (!window.confirm(`Block ${name}? You will no longer see or call each other.`)) return;
    try {
      const res = await apiFetch('/api/profiles/block', {
        method: 'POST',
        body: { blockedUserId: targetUser.id },
      });
      notify(res.message, 'success');
      setSelectedProfile(null);
      loadProfiles();
      loadBlocked();
    } catch (err) {
      notify(err.message || 'Could not block user.', 'error');
    }
  };

  const handleUnblockUser = async (userId) => {
    try {
      await apiFetch(`/api/profiles/block/${userId}`, { method: 'DELETE' });
      notify('User unblocked.', 'success');
      loadBlocked();
      loadProfiles();
    } catch (err) {
      notify(err.message || 'Could not unblock user.', 'error');
    }
  };

  const handleDisputeCall = async (callId) => {
    const note = window.prompt('Describe the billing or call issue for admin review:');
    if (!note || !note.trim()) return;
    try {
      const res = await apiFetch(`/api/calls/${callId}/dispute`, {
        method: 'POST',
        body: { note: note.trim() },
      });
      notify(res.message, 'success');
      loadHistory();
    } catch (err) {
      notify(err.message || 'Could not submit dispute.', 'error');
    }
  };

  const navItems = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'discover', label: 'Discover', icon: Search },
    { id: 'subscription', label: 'Subscription', icon: Crown },
    { id: 'history', label: 'History', icon: History },
    { id: 'profile', label: 'Profile', icon: User },
  ];

  const renderProfileGrid = () => {
    if (profilesLoading) {
      return (
        <div className="grid grid-cols-2 gap-3">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="cupid-card rounded-3xl overflow-hidden animate-pulse">
              <div className="h-[212px] bg-purple-100" />
              <div className="p-2.5 space-y-2">
                <div className="h-4 bg-purple-100 rounded w-3/4" />
                <div className="h-3 bg-purple-50 rounded w-1/2" />
                <div className="h-8 bg-purple-100 rounded-xl" />
                <div className="h-8 bg-purple-50 rounded-xl" />
              </div>
            </div>
          ))}
        </div>
      );
    }
    if (profilesError) {
      return (
        <div className="cupid-card rounded-3xl p-6 text-center space-y-3">
          <AlertCircle className="mx-auto h-7 w-7 text-rose-500" />
          <p className="text-xs font-semibold text-rose-700">{profilesError}</p>
          <button onClick={loadProfiles} className="btn-secondary text-xs mx-auto">
            <RefreshCw className="h-3.5 w-3.5" /> Retry
          </button>
        </div>
      );
    }
    if (hydratedProfiles.length === 0) {
      return (
        <div className="cupid-card rounded-3xl p-6 text-center text-xs text-slate-500">
          No verified hosts match this filter right now.
        </div>
      );
    }
    return (
      <div className="grid grid-cols-2 gap-3">
        {hydratedProfiles.map((p) => (
          <PortraitProfileCard
            key={p.id}
            profile={p}
            onVideo={(h) => startCall(h, 'video')}
            onAudio={(h) => startCall(h, 'audio')}
            onOpenDetail={setSelectedProfile}
          />
        ))}
      </div>
    );
  };

  return (
    <div className="min-h-screen w-full flex justify-center bg-[#EBE5FA]">
      <div className="relative w-full max-w-[430px] min-h-screen bg-[#F7F3FF] pb-24 shadow-[0_0_55px_rgba(91,33,182,0.16)] border-x border-purple-100/80 overflow-x-hidden">
        {/* Clean Purple Header — NO subscription banner on Main Dashboard */}
        <header className="cupid-header-grad text-white rounded-b-[26px] shadow-lg px-4 pt-4 pb-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CupidMark size={30} />
              <div className="leading-tight">
                <div className="text-sm font-extrabold tracking-wide">
                  Cupid<span className="text-pink-200">Connect</span>
                </div>
                <div className="text-[10px] font-medium text-purple-100">
                  {wsConnected ? '● Live Ready' : 'Connecting...'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <NotificationsButton light liveBump={notifBump} />
              <button onClick={() => setTab('profile')} aria-label="Open Profile" className="shrink-0">
                <img
                  src={user?.photo_url || '/avatars/male_1.jpg'}
                  onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/avatars/male_1.jpg'; }}
                  alt={user?.full_name}
                  className="h-10 w-10 rounded-full object-cover object-top border-2 border-white shadow"
                />
              </button>
            </div>
          </div>

          <div className="mt-4">
            <h1 className="text-[22px] font-extrabold tracking-tight leading-tight">
              {tab === 'home'
                ? `Welcome, ${user?.full_name?.split(' ')[0]} 👋`
                : tab === 'discover'
                ? 'Discover Profiles'
                : tab === 'subscription'
                ? 'Subscription & Wallet'
                : tab === 'history'
                ? 'Call History'
                : 'My Profile'}
            </h1>
            <p className="text-xs font-medium text-purple-100 mt-0.5">
              ID: {user?.public_id} • {user?.city}
            </p>
          </div>
        </header>

        <main className="px-3.5 py-4 space-y-4">
          {/* 1. CLEAN MAIN DASHBOARD (No subscription widgets or promo clutter!) */}
          {tab === 'home' && (
            <section>
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-base font-extrabold text-[#1E1646]">
                  Available Girls & Women
                </h2>
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-700">
                  {hydratedProfiles.filter((p) => p.isOnline).length} Online
                </span>
              </div>
              {renderProfileGrid()}
            </section>
          )}

          {/* 2. DISCOVER */}
          {tab === 'discover' && (
            <div className="space-y-3.5">
              <div className="cupid-card rounded-2xl p-3 space-y-2.5">
                <div className="relative">
                  <Search className="absolute left-3.5 top-3 h-4 w-4 text-purple-500" />
                  <input
                    className="input-field pl-10"
                    placeholder="Search name, city, or ID..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: 'all', label: 'All' },
                    { id: 'young_adult', label: 'Girls (18–31)' },
                    { id: 'mature', label: 'Mature / Aunty' },
                  ].map((c) => (
                    <button
                      key={c.id}
                      onClick={() => setFilterCat(c.id)}
                      className={`rounded-xl px-3 py-1.5 text-[11px] font-bold transition ${
                        filterCat === c.id ? 'cupid-btn-grad text-white shadow' : 'bg-purple-50 text-purple-700'
                      }`}
                    >
                      {c.label}
                    </button>
                  ))}
                  <button
                    onClick={() => setOnlineOnly(!onlineOnly)}
                    className={`rounded-xl px-3 py-1.5 text-[11px] font-bold transition ${
                      onlineOnly ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    ● Online
                  </button>
                </div>
              </div>
              {renderProfileGrid()}
            </div>
          )}

          {/* 3. SEPARATE SUBSCRIPTION & CALL WALLET SECTION */}
          {tab === 'subscription' && (
            <div className="space-y-4">
              {subError && (
                <div className="rounded-2xl bg-rose-50 border border-rose-200 p-3 flex items-center justify-between gap-2 text-xs text-rose-700">
                  <span className="flex items-center gap-1.5"><AlertCircle className="h-4 w-4 shrink-0" /> {subError}</span>
                  <button onClick={loadSubAndPlans} className="font-bold underline shrink-0">Retry</button>
                </div>
              )}

              {/* Call Wallet (₹30/min Pay-Per-Minute) Card */}
              <div className="rounded-[26px] bg-gradient-to-br from-[#3B0764] via-[#6D28D9] to-[#A21CAF] p-5 text-white shadow-xl">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-200">
                      <Wallet className="h-3 w-3" /> Call Wallet • ₹{walletInfo.callRatePerMinute || 30}/min
                    </div>
                    <div className="mt-2 text-4xl font-extrabold text-[#FDE047] tabular-nums">
                      {formatINR(user?.wallet_balance ?? walletInfo.walletBalance ?? 0)}
                    </div>
                    <div className="text-xs text-purple-100 mt-0.5">
                      ≈ {Math.floor(Number(user?.wallet_balance ?? walletInfo.walletBalance ?? 0) / (walletInfo.callRatePerMinute || 30))} minutes talk time remaining
                    </div>
                  </div>
                  <button
                    onClick={() =>
                      setSubscriptionPrompt({
                        reason: 'INSUFFICIENT_BALANCE',
                        ratePerMinute: walletInfo.callRatePerMinute || 30,
                        walletBalance: Number(user?.wallet_balance ?? walletInfo.walletBalance ?? 0),
                        message: `Add money to call girls & mature women at ₹${walletInfo.callRatePerMinute || 30}/minute.`,
                        pendingCall: null,
                      })
                    }
                    className="btn-gold rounded-2xl px-4 py-2.5 text-xs shrink-0"
                  >
                    + Add Money
                  </button>
                </div>
              </div>

              {/* Current Membership Status Card */}
              <div className="cupid-card rounded-3xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-purple-600">
                      Current Membership
                    </div>
                    <div className="text-base font-extrabold text-[#1E1646] mt-0.5">
                      {hasActiveSub
                        ? subscription.plan_name_snapshot || subscription.planName || 'Premium Monthly Plan'
                        : 'No Active Plan'}
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-3 py-1 text-[10px] font-extrabold uppercase ${
                      hasActiveSub ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
                    }`}
                  >
                    {hasActiveSub ? 'Active' : 'Inactive'}
                  </span>
                </div>

                {hasActiveSub ? (
                  <>
                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      <div className="rounded-xl bg-[#F8F5FF] p-2.5">
                        <div className="text-slate-500 flex items-center gap-1"><Clock className="h-3.5 w-3.5 text-purple-600" /> Hours Left</div>
                        <div className="text-lg font-extrabold text-purple-800 mt-0.5">{remainingHours} hrs</div>
                      </div>
                      <div className="rounded-xl bg-[#F8F5FF] p-2.5">
                        <div className="text-slate-500 flex items-center gap-1"><Calendar className="h-3.5 w-3.5 text-purple-600" /> Valid Until</div>
                        <div className="text-sm font-extrabold text-[#1E1646] mt-1">{daysLeft} Days Left</div>
                      </div>
                    </div>
                    <div className="h-2 w-full rounded-full bg-purple-100 overflow-hidden">
                      <div className="h-full cupid-btn-grad rounded-full transition-all" style={{ width: `${progressPct}%` }} />
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-slate-500">
                    Choose a membership plan below or add wallet money (₹{walletInfo.callRatePerMinute || 30}/min) for private calling.
                  </p>
                )}
              </div>

              {/* Billing Transparency Strip */}
              <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 flex items-center gap-2 text-[11px] font-semibold text-emerald-800">
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>Only connected calls deduct money. Unanswered calls cost ₹0. No auto-renewal.</span>
              </div>

              {/* Available Plans */}
              {subLoading && plans.length === 0 ? (
                <div className="cupid-card rounded-3xl p-6 text-center text-xs text-slate-500">Loading plans...</div>
              ) : (
                <div className="space-y-4">
                  {plans.map((p) => (
                    <div
                      key={p.id}
                      className={`rounded-[26px] overflow-hidden shadow-lg ${
                        p.isFeatured
                          ? 'bg-gradient-to-b from-[#3B0764] via-[#5B21B6] to-[#2E1065] text-white ring-2 ring-[#F5C542]'
                          : 'cupid-card text-[#1E1646]'
                      }`}
                    >
                      <div className="p-5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            {p.isFeatured && (
                              <span className="mb-1.5 inline-flex items-center gap-1 rounded-full bg-[#F5C542] px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-[#2E1065]">
                                <Sparkles className="h-3 w-3" /> Best Value • Main Plan
                              </span>
                            )}
                            <h3 className="text-lg font-extrabold">{p.name}</h3>
                            <p className={`text-xs ${p.isFeatured ? 'text-purple-200' : 'text-slate-500'}`}>
                              {p.durationDays} Days Validity • {p.includedHours} Hours
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <div className={`text-3xl font-extrabold leading-none ${p.isFeatured ? 'text-[#FDE047]' : 'text-purple-700'}`}>
                              {formatINR(p.priceInr)}
                            </div>
                            <div className={`text-[10px] font-semibold mt-0.5 ${p.isFeatured ? 'text-purple-200' : 'text-slate-400'}`}>
                              /{p.durationDays === 30 ? 'Month' : `${p.durationDays}d`}
                            </div>
                          </div>
                        </div>

                        <ul className="mt-4 space-y-2 text-xs font-medium">
                          {p.features.map((f, i) => (
                            <li key={i} className="flex items-center gap-2">
                              <CheckCircle2 className={`h-4 w-4 shrink-0 ${p.isFeatured ? 'text-[#FDE047]' : 'text-purple-600'}`} />
                              <span>{f}</span>
                            </li>
                          ))}
                        </ul>

                        <button
                          onClick={() =>
                            setSubscriptionPrompt({
                              reason: 'PURCHASE',
                              message: `Activate ${p.name} (${formatINR(p.priceInr)} for ${p.durationDays} days / ${p.includedHours} hours).`,
                              pendingCall: null,
                              preselectPlanId: p.id,
                            })
                          }
                          className={`${p.isFeatured ? 'btn-gold' : 'btn-primary'} mt-5 w-full py-3 rounded-2xl`}
                        >
                          {p.isFeatured ? 'Subscribe Now' : `Select ${formatINR(p.priceInr)} Plan`}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Wallet Recharges & Call Debits */}
              <div className="cupid-card rounded-3xl p-4">
                <h3 className="text-sm font-extrabold text-[#1E1646] mb-2.5">Wallet Transactions</h3>
                {(walletInfo.ledger || []).length === 0 ? (
                  <p className="text-xs text-slate-500">No wallet transactions yet.</p>
                ) : (
                  <div className="divide-y divide-purple-50 text-xs">
                    {walletInfo.ledger.map((tx) => (
                      <div key={tx.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-[#1E1646]">{tx.description}</div>
                          <div className="text-[10px] text-slate-500">{formatDateTime(tx.createdAt)}</div>
                        </div>
                        <span className={`font-extrabold tabular-nums shrink-0 ${tx.direction === 'credit' ? 'text-emerald-600' : 'text-rose-600'}`}>
                          {tx.direction === 'credit' ? '+' : '−'}{formatINR(tx.amountInr)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Subscription & Billing History */}
              <div className="cupid-card rounded-3xl p-4">
                <h3 className="text-sm font-extrabold text-[#1E1646] mb-2.5">Plan Billing History</h3>
                {subHistory.length === 0 ? (
                  <p className="text-xs text-slate-500">No previous plan payments found.</p>
                ) : (
                  <div className="divide-y divide-purple-50 text-xs">
                    {subHistory.map((h) => (
                      <div key={h.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-[#1E1646]">{h.planName}</div>
                          <div className="text-[11px] text-slate-500">
                            Expires {formatShortDate(h.expiresAt)} • {h.remainingHours}/{h.totalHours} hrs
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-extrabold text-purple-700">{formatINR(h.pricePaidInr)}</div>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${h.status === 'active' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                            {h.status}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 4. CALL HISTORY */}
          {tab === 'history' && (
            <div className="cupid-card rounded-3xl p-4 space-y-2.5">
              {historyError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 flex items-center justify-between text-xs text-rose-700">
                  <span>{historyError}</span>
                  <button onClick={loadHistory} className="font-bold underline">Retry</button>
                </div>
              )}
              {historyLoading ? (
                <p className="text-xs text-slate-500 text-center py-6">Loading call history...</p>
              ) : calls.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6">No calls made yet.</p>
              ) : (
                calls.map((c) => (
                  <div key={c.id} className="rounded-2xl bg-[#F8F5FF] p-3 border border-purple-100 space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <img
                          src={c.peer?.photoUrl || '/avatars/female_1.jpg'}
                          onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/avatars/female_1.jpg'; }}
                          alt=""
                          className="h-11 w-11 rounded-full object-cover object-top border-2 border-white shadow shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-[#1E1646] truncate">{c.peer?.name}</div>
                          <div className="text-[11px] text-slate-500">
                            <span className="capitalize">{c.callType}</span> • {formatDateTime(c.startedAt)}
                          </div>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-xs font-extrabold text-purple-700 tabular-nums">{c.durationFormatted}</div>
                        {c.maleChargedInr > 0 && (
                          <div className="text-[11px] font-bold text-rose-600 tabular-nums">−{formatINR(c.maleChargedInr)}</div>
                        )}
                        <div className="text-[10px] font-bold uppercase text-emerald-600">{c.status}</div>
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-2 pt-1 border-t border-purple-100/70">
                      {c.disputed ? (
                        <span className="text-[10px] font-bold text-amber-700 uppercase">Dispute: {c.disputeStatus || 'open'}</span>
                      ) : (
                        <button
                          onClick={() => handleDisputeCall(c.id)}
                          className="text-[10px] font-bold text-slate-500 hover:text-purple-700"
                        >
                          Dispute Call
                        </button>
                      )}
                      <button
                        onClick={() => handleReportUser(c.peer, c.id)}
                        className="inline-flex items-center gap-0.5 text-[10px] font-bold text-rose-600 hover:underline"
                      >
                        <Flag className="h-3 w-3" /> Report
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* 5. PROFILE */}
          {tab === 'profile' && (
            <div className="space-y-4">
              <div className="cupid-card rounded-3xl p-5 text-center">
                <img
                  src={user?.photo_url || '/avatars/male_1.jpg'}
                  onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = '/avatars/male_1.jpg'; }}
                  alt=""
                  className="mx-auto h-24 w-24 rounded-full object-cover object-top border-4 border-purple-200 shadow-lg"
                />
                <h3 className="mt-3 text-xl font-extrabold text-[#1E1646]">{user?.full_name}</h3>
                <p className="text-xs font-bold text-purple-600">{user?.public_id} • @{user?.username}</p>

                {/* Face Login Management */}
                <div className="mt-4 rounded-2xl bg-[#F8F5FF] border border-purple-100 p-3 flex items-center justify-between text-left">
                  <div className="flex items-center gap-2.5">
                    <ScanFace className="h-5 w-5 text-purple-600 shrink-0" />
                    <div>
                      <div className="text-xs font-extrabold text-[#1E1646]">Face Login</div>
                      <div className="text-[10px] text-slate-500">
                        {user?.face_login_enabled ? 'Enabled • Ready to scan' : 'Not set up yet'}
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowFaceEnroll(true)}
                      className="rounded-xl cupid-btn-grad px-3 py-1.5 text-[10px] font-bold text-white"
                    >
                      {user?.face_login_enabled ? 'Re-scan' : 'Enable'}
                    </button>
                    {user?.face_login_enabled && (
                      <button
                        type="button"
                        onClick={disableFaceLogin}
                        className="rounded-xl bg-rose-50 px-2.5 py-1.5 text-[10px] font-bold text-rose-600"
                      >
                        Off
                      </button>
                    )}
                  </div>
                </div>

                {/* Call Privacy Toggle */}
                <div className="mt-2.5 rounded-2xl bg-[#F8F5FF] border border-purple-100 p-3 flex items-center justify-between text-left">
                  <div>
                    <div className="text-xs font-extrabold text-[#1E1646]">Allow Incoming Callbacks</div>
                    <div className="text-[10px] text-slate-500">
                      {user?.allow_calls === false ? 'Paused — hosts cannot call you' : 'Enabled — hosts can call you back'}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Toggle incoming callbacks"
                    onClick={async () => {
                      try {
                        const next = user?.allow_calls === false;
                        const res = await apiFetch('/api/auth/privacy', { method: 'PUT', body: { allowCalls: next } });
                        await refreshMe();
                        notify(res.message, 'info');
                      } catch (err) {
                        notify(err.message || 'Could not update privacy setting.', 'error');
                      }
                    }}
                    className={`relative h-6 w-11 rounded-full transition ${user?.allow_calls === false ? 'bg-slate-300' : 'bg-purple-600'}`}
                  >
                    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${user?.allow_calls === false ? 'left-0.5' : 'left-5'}`} />
                  </button>
                </div>

                <button onClick={logout} className="btn-secondary mt-4 w-full rounded-2xl">
                  <LogOut className="h-4 w-4" /> Sign Out
                </button>
                <button
                  onClick={async () => {
                    if (!window.confirm('Delete your account permanently?')) return;
                    try {
                      await apiFetch('/api/auth/account', { method: 'DELETE' });
                      logout();
                      notify('Your account has been deleted.', 'info');
                    } catch (err) {
                      notify(err.message || 'Could not delete account.', 'error');
                    }
                  }}
                  className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-2xl bg-rose-50 text-rose-600 px-4 py-2 text-xs font-bold hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete Account
                </button>
              </div>

              <form onSubmit={handleSaveProfile} className="cupid-card rounded-3xl p-5 space-y-3">
                <h3 className="text-base font-extrabold text-[#1E1646]">Edit Profile</h3>
                <input className="input-field" value={editName} onChange={(e) => setEditName(e.target.value)} placeholder="Full Name" required />
                <input className="input-field" value={editCity} onChange={(e) => setEditCity(e.target.value)} placeholder="City" required />
                <textarea rows={3} className="input-field" value={editBio} onChange={(e) => setEditBio(e.target.value)} placeholder="Short bio" />
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-purple-50 border border-purple-200 px-4 py-2 text-xs font-bold text-purple-700">
                  <Camera className="h-4 w-4" /> {photoFile ? photoFile.name : 'Upload New Photo'}
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => setPhotoFile(e.target.files?.[0] || null)} />
                </label>
                <button type="submit" disabled={savingProfile} className="btn-primary w-full rounded-2xl py-3 disabled:opacity-60">
                  {savingProfile ? 'Saving...' : 'Save Changes'}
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
                        onClick={() => handleUnblockUser(b.id)}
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

        {/* Solid White Bottom Navigation locked to Android 430px Shell */}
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
                    active ? 'text-purple-700' : 'text-slate-400 hover:text-purple-500'
                  }`}
                >
                  <Icon className={`h-5 w-5 ${active ? 'fill-purple-100 stroke-[2.5]' : ''}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>

      {/* Host Profile Detail Sheet (Bio, Report, Block) */}
      {selectedProfile && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-indigo-950/65 p-4 backdrop-blur-sm">
          <div className="relative w-full max-w-[380px] rounded-[28px] bg-white overflow-hidden shadow-2xl">
            <button
              onClick={() => setSelectedProfile(null)}
              aria-label="Close profile details"
              className="absolute right-3 top-3 z-10 rounded-full bg-black/50 p-1.5 text-white"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={selectedProfile.photoUrl || '/avatars/female_1.jpg'}
              alt={selectedProfile.fullName}
              className="h-64 w-full object-cover object-top"
            />
            <div className="p-5 space-y-3">
              <div>
                <h3 className="text-xl font-extrabold text-[#1E1646] flex items-center gap-1.5">
                  {selectedProfile.fullName}, {selectedProfile.age}
                  {selectedProfile.idVerified && <BadgeCheck className="h-5 w-5 text-blue-500" />}
                </h3>
                <p className="text-xs font-bold text-purple-700">
                  {selectedProfile.publicId} • {selectedProfile.city} • ₹{selectedProfile.ratePerMinute || 30}/min
                </p>
              </div>
              {selectedProfile.bio && <p className="text-xs text-slate-600 leading-relaxed">{selectedProfile.bio}</p>}
              {selectedProfile.languages && (
                <p className="text-[11px] text-slate-500"><strong>Languages:</strong> {selectedProfile.languages}</p>
              )}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  onClick={() => {
                    const p = selectedProfile;
                    setSelectedProfile(null);
                    startCall(p, 'video');
                  }}
                  className="btn-primary py-2.5 text-xs rounded-xl"
                >
                  <Video className="h-4 w-4" /> Video Call
                </button>
                <button
                  onClick={() => {
                    const p = selectedProfile;
                    setSelectedProfile(null);
                    startCall(p, 'audio');
                  }}
                  className="btn-secondary py-2.5 text-xs rounded-xl"
                >
                  <Phone className="h-4 w-4" /> Audio Call
                </button>
              </div>
              <div className="flex justify-center gap-5 pt-2 border-t border-purple-50 text-[11px] font-bold">
                <button
                  onClick={() => handleReportUser(selectedProfile)}
                  className="inline-flex items-center gap-1 text-amber-700 hover:underline"
                >
                  <Flag className="h-3.5 w-3.5" /> Report
                </button>
                <button
                  onClick={() => handleBlockUser(selectedProfile)}
                  className="inline-flex items-center gap-1 text-rose-600 hover:underline"
                >
                  <Ban className="h-3.5 w-3.5" /> Block
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <FaceLoginModal
        isOpen={showFaceEnroll}
        mode="enroll"
        onClose={() => setShowFaceEnroll(false)}
      />
    </div>
  );
}
