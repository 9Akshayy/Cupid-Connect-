import React, { useEffect, useState, useCallback } from 'react';
import { Smartphone, LogOut, RefreshCw } from 'lucide-react';
import { apiFetch, formatDateTime } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export default function ActiveSessionsCard() {
  const { notify } = useAuth();
  const [sessions, setSessions] = useState([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await apiFetch('/api/auth/sessions');
      setSessions(d.sessions || []);
    } catch {}
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const revokeOthers = async () => {
    if (!window.confirm('Sign out from all other devices?')) return;
    setBusy(true);
    try {
      const res = await apiFetch('/api/auth/sessions/revoke-others', { method: 'POST' });
      notify(res.message, 'success');
      load();
    } catch (err) {
      notify(err.message || 'Could not sign out other devices.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="cupid-card rounded-3xl p-5 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-extrabold text-[#1E1646] flex items-center gap-1.5">
          <Smartphone className="h-4 w-4 text-purple-600" /> Active Devices ({sessions.length})
        </h3>
        <button type="button" onClick={load} aria-label="Refresh active sessions" className="text-purple-600 p-1">
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="space-y-2 text-xs">
        {sessions.slice(0, 5).map((s) => (
          <div key={s.sessionId} className="flex items-center justify-between rounded-xl bg-[#F8F5FF] px-3 py-2">
            <div>
              <div className="font-bold text-[#1E1646]">
                {s.deviceLabel} {s.isCurrent && <span className="ml-1 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[9px] text-emerald-700">This Device</span>}
              </div>
              <div className="text-[10px] text-slate-500">Active {formatDateTime(s.lastSeenAt)}</div>
            </div>
            {!s.isCurrent && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await apiFetch(`/api/auth/sessions/${s.sessionId}`, { method: 'DELETE' });
                    notify('Device signed out.', 'info');
                    load();
                  } catch (err) {
                    notify(err.message || 'Failed', 'error');
                  }
                }}
                className="text-[10px] font-bold text-rose-600"
              >
                Sign out
              </button>
            )}
          </div>
        ))}
      </div>
      {sessions.length > 1 && (
        <button
          type="button"
          disabled={busy}
          onClick={revokeOthers}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
        >
          <LogOut className="h-3.5 w-3.5" /> Log Out Other Devices
        </button>
      )}
    </div>
  );
}
