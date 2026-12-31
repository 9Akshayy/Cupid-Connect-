import React, { useEffect, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Bell, X, CheckCheck, ShieldAlert, PhoneMissed, IndianRupee, UserCheck, Info } from 'lucide-react';
import { apiFetch, formatDateTime } from '../lib/api';

function categoryIcon(cat) {
  if (cat === 'security') return <ShieldAlert className="h-4 w-4 text-rose-600 shrink-0" />;
  if (cat === 'missed_call' || cat === 'call') return <PhoneMissed className="h-4 w-4 text-amber-600 shrink-0" />;
  if (cat === 'payout') return <IndianRupee className="h-4 w-4 text-emerald-600 shrink-0" />;
  if (cat === 'profile') return <UserCheck className="h-4 w-4 text-purple-600 shrink-0" />;
  return <Info className="h-4 w-4 text-blue-600 shrink-0" />;
}

export default function NotificationsButton({ light = false, liveBump = 0 }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await apiFetch('/api/notifications');
      setItems(d.notifications || []);
      setUnread(d.unreadCount || 0);
    } catch {}
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    load();
  }, [load, liveBump]);

  const markAllRead = async () => {
    try {
      await apiFetch('/api/notifications/read-all', { method: 'PUT' });
      setItems((prev) => prev.map((x) => ({ ...x, is_read: true })));
      setUnread(0);
    } catch {}
  };

  const markOneRead = async (id) => {
    try {
      await apiFetch(`/api/notifications/${id}/read`, { method: 'PUT' });
      setItems((prev) => prev.map((x) => (x.id === id ? { ...x, is_read: true } : x)));
      setUnread((c) => Math.max(0, c - 1));
    } catch {}
  };

  return (
    <>
      <button
        type="button"
        onClick={() => { setOpen(true); load(); }}
        aria-label={`Notifications (${unread} unread)`}
        className={`relative rounded-full p-2 transition ${
          light ? 'bg-white/15 text-white hover:bg-white/25' : 'bg-purple-50 text-purple-700 hover:bg-purple-100'
        }`}
      >
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-extrabold text-white shadow">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-indigo-950/65 p-4 backdrop-blur-sm">
          <div className="relative max-h-[82vh] w-full max-w-[390px] rounded-[28px] bg-white shadow-2xl flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-purple-100">
              <div className="flex items-center gap-2 font-extrabold text-[#1E1646]">
                <Bell className="h-4 w-4 text-purple-600" /> Notifications
              </div>
              <div className="flex items-center gap-2">
                {unread > 0 && (
                  <button onClick={markAllRead} className="inline-flex items-center gap-1 text-[11px] font-bold text-purple-700">
                    <CheckCheck className="h-3.5 w-3.5" /> Read all
                  </button>
                )}
                <button onClick={() => setOpen(false)} aria-label="Close notifications" className="rounded-full bg-purple-50 p-1.5 text-purple-700">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-3.5 space-y-2">
              {loading && items.length === 0 ? (
                <p className="text-center text-xs text-slate-500 py-8">Loading notifications...</p>
              ) : items.length === 0 ? (
                <p className="text-center text-xs text-slate-500 py-8">You are all caught up — no notifications yet.</p>
              ) : (
                items.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => !n.is_read && markOneRead(n.id)}
                    className={`w-full text-left rounded-2xl p-3 flex items-start gap-2.5 transition border ${
                      n.is_read ? 'bg-slate-50 border-slate-100' : 'bg-purple-50/80 border-purple-200'
                    }`}
                  >
                    <div className="mt-0.5">{categoryIcon(n.category)}</div>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-extrabold text-[#1E1646]">{n.title}</div>
                      <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">{n.body}</p>
                      <div className="text-[10px] text-slate-400 mt-1">{formatDateTime(n.created_at)}</div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
