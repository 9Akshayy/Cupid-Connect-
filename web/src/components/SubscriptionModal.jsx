import React, { useCallback, useEffect, useState } from 'react';
import {
  Wallet,
  Crown,
  CheckCircle2,
  X,
  ShieldCheck,
  CreditCard,
  PhoneCall,
  Sparkles,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { apiFetch, formatINR } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useCall } from '../context/CallContext';

export default function SubscriptionModal({ isOpen, onClose, reason, message, onActivated }) {
  const { user, refreshMe, updateWalletBalance, notify } = useAuth();
  const { startCall, subscriptionPrompt } = useCall();

  const isWalletDefault = reason !== 'PURCHASE' || Boolean(subscriptionPrompt?.pendingCall);
  const [modalTab, setModalTab] = useState(isWalletDefault ? 'wallet' : 'plans');
  const [packs, setPacks] = useState([]);
  const [plans, setPlans] = useState([]);
  const [callRate, setCallRate] = useState(subscriptionPrompt?.ratePerMinute || 30);
  const [selectedAmount, setSelectedAmount] = useState(300);
  const [customAmount, setCustomAmount] = useState('');
  const [selectedPlanId, setSelectedPlanId] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState('upi');
  const [gatewayMode, setGatewayMode] = useState('sandbox_verified');
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [processing, setProcessing] = useState(false);

  const loadPaymentOptions = useCallback(async () => {
    setLoadingOptions(true);
    setLoadError('');
    try {
      const [walletData, plansData] = await Promise.all([
        apiFetch('/api/wallet/me'),
        apiFetch('/api/subscriptions/plans'),
      ]);
      const nextPacks = walletData.packs || [];
      setPacks(nextPacks);
      if (walletData.callRatePerMinute) setCallRate(walletData.callRatePerMinute);
      if (walletData.gatewayMode) setGatewayMode(walletData.gatewayMode);
      if (nextPacks.length && !nextPacks.some((p) => p.amountInr === selectedAmount)) {
        setSelectedAmount(nextPacks[1]?.amountInr || nextPacks[0].amountInr);
      }

      const nextPlans = plansData.plans || [];
      setPlans(nextPlans);
      if (!subscriptionPrompt?.preselectPlanId) {
        const featured = nextPlans.find((p) => p.isFeatured) || nextPlans[0];
        if (featured) setSelectedPlanId(featured.id);
      }
    } catch (err) {
      setLoadError(err.message || 'Could not load payment packages from server.');
    } finally {
      setLoadingOptions(false);
    }
  }, [selectedAmount, subscriptionPrompt?.preselectPlanId]);

  useEffect(() => {
    if (!isOpen) return;
    setModalTab(subscriptionPrompt?.preselectPlanId ? 'plans' : 'wallet');
    setCallRate(subscriptionPrompt?.ratePerMinute || 30);
    if (subscriptionPrompt?.preselectPlanId) {
      setSelectedPlanId(subscriptionPrompt.preselectPlanId);
    }
    loadPaymentOptions();
  }, [isOpen, subscriptionPrompt?.preselectPlanId, subscriptionPrompt?.ratePerMinute]);

  if (!isOpen) return null;

  const finalRecharge = Number(customAmount || selectedAmount || callRate);
  const estMinutes = callRate > 0 ? Math.floor(finalRecharge / callRate) : 0;
  const currentBalance = Number(user?.wallet_balance ?? subscriptionPrompt?.walletBalance ?? 0);
  const selectedPlan = plans.find((p) => p.id === selectedPlanId);

  const handleWalletPay = async () => {
    if (!Number.isFinite(finalRecharge) || finalRecharge < callRate) {
      return notify(`Minimum recharge is ₹${callRate} (1 minute).`, 'error');
    }
    setProcessing(true);
    try {
      const order = await apiFetch('/api/wallet/create-order', {
        method: 'POST',
        body: { amountInr: finalRecharge },
      });
      const verified = await apiFetch('/api/wallet/verify-payment', {
        method: 'POST',
        body: { orderId: order.orderId, paymentMethod },
      });
      updateWalletBalance(verified.walletBalance);
      await refreshMe();
      notify(verified.message || `₹${finalRecharge} added!`, 'success');

      const pendingCall = subscriptionPrompt?.pendingCall;
      onClose();
      if (pendingCall?.host) {
        setTimeout(() => startCall(pendingCall.host, pendingCall.callType), 250);
      }
    } catch (err) {
      notify(err.message || 'Wallet recharge failed.', 'error');
    } finally {
      setProcessing(false);
    }
  };

  const handlePlanPay = async () => {
    if (!selectedPlan) return;
    setProcessing(true);
    try {
      const order = await apiFetch('/api/subscriptions/create-order', {
        method: 'POST',
        body: { planId: selectedPlan.id, autoRenewConsent: false },
      });
      const verified = await apiFetch('/api/subscriptions/verify-payment', {
        method: 'POST',
        body: { orderId: order.orderId, paymentMethod },
      });
      await refreshMe();
      notify(verified.message || 'Subscription activated!', 'success');
      onClose();
      onActivated?.(verified.subscription);
    } catch (err) {
      notify(err.message || 'Payment failed.', 'error');
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-indigo-950/65 p-4 backdrop-blur-sm">
      <div className="relative max-h-[92vh] w-full max-w-[400px] overflow-y-auto rounded-[30px] bg-white shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-white border-b border-purple-100">
          <div className="flex items-center gap-2">
            {modalTab === 'wallet' ? (
              <Wallet className="h-5 w-5 text-purple-600" />
            ) : (
              <Crown className="h-5 w-5 text-amber-500" />
            )}
            <h3 className="text-base font-extrabold text-[#1E1646]">
              {modalTab === 'wallet' ? `Add Money • ₹${callRate}/min` : 'Membership Plans'}
            </h3>
          </div>
          <button
            onClick={onClose}
            aria-label="Close payment modal"
            className="rounded-full bg-purple-50 p-1.5 text-purple-700 hover:bg-purple-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="grid grid-cols-2 bg-purple-50 p-1 mx-4 mt-3 rounded-2xl">
          <button
            type="button"
            onClick={() => setModalTab('wallet')}
            className={`rounded-xl py-2 text-xs font-extrabold transition ${
              modalTab === 'wallet' ? 'cupid-btn-grad text-white shadow' : 'text-purple-700'
            }`}
          >
            Call Wallet (₹{callRate}/min)
          </button>
          <button
            type="button"
            onClick={() => setModalTab('plans')}
            className={`rounded-xl py-2 text-xs font-extrabold transition ${
              modalTab === 'plans' ? 'cupid-btn-grad text-white shadow' : 'text-purple-700'
            }`}
          >
            Plans
          </button>
        </div>

        {loadError && (
          <div className="mx-5 mt-3 rounded-2xl bg-rose-50 border border-rose-200 p-3 flex items-center justify-between gap-2 text-xs text-rose-700">
            <span className="flex items-center gap-1.5"><AlertCircle className="h-4 w-4 shrink-0" /> {loadError}</span>
            <button onClick={loadPaymentOptions} className="inline-flex items-center gap-1 font-bold underline shrink-0">
              <RefreshCw className="h-3 w-3" /> Retry
            </button>
          </div>
        )}

        {modalTab === 'wallet' ? (
          <div className="p-5 space-y-4">
            {/* Call Rate Hero Card */}
            <div className="rounded-2xl bg-gradient-to-br from-[#3B0764] via-[#6D28D9] to-[#A21CAF] p-4 text-white text-center shadow-lg">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-200">
                <PhoneCall className="h-3 w-3" /> Pay Per Minute Calling
              </div>
              <div className="mt-2 text-4xl font-extrabold text-[#FDE047]">
                ₹{callRate}<span className="text-base font-bold text-purple-100">/min</span>
              </div>
              <p className="mt-1 text-xs text-purple-100">
                Current Balance: <strong className="text-white">{formatINR(currentBalance)}</strong>
              </p>
              {message && (
                <p className="mt-2 rounded-xl bg-black/25 px-3 py-1.5 text-[11px] font-medium text-amber-100">
                  {message}
                </p>
              )}
            </div>

            {loadingOptions && packs.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">Loading recharge packs...</div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                {packs.map((pack) => {
                  const active = !customAmount && selectedAmount === pack.amountInr;
                  return (
                    <button
                      key={pack.id}
                      type="button"
                      onClick={() => {
                        setCustomAmount('');
                        setSelectedAmount(pack.amountInr);
                      }}
                      className={`rounded-2xl border p-3 text-left transition ${
                        active
                          ? 'border-purple-600 bg-purple-50 ring-2 ring-purple-200'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-lg font-extrabold text-[#1E1646]">{formatINR(pack.amountInr)}</span>
                        <span className="rounded-full bg-purple-100 px-2 py-0.5 text-[9px] font-extrabold text-purple-700">
                          {pack.tag}
                        </span>
                      </div>
                      <div className="text-[11px] font-semibold text-emerald-700 mt-0.5">
                        {pack.minutes} min talk time
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            <div>
              <input
                type="number"
                min={callRate}
                max={50000}
                className="input-field text-sm font-bold"
                placeholder={`Or enter custom amount (min ₹${callRate})`}
                value={customAmount}
                onChange={(e) => setCustomAmount(e.target.value)}
              />
            </div>

            <div className="flex justify-center gap-2">
              {[
                { id: 'upi', label: 'UPI' },
                { id: 'card', label: 'Card' },
                { id: 'netbanking', label: 'NetBanking' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPaymentMethod(m.id)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                    paymentMethod === m.id
                      ? 'border-purple-600 bg-purple-600 text-white'
                      : 'border-purple-100 bg-purple-50 text-purple-700'
                  }`}
                >
                  <CreditCard className="h-3.5 w-3.5" /> {m.label}
                </button>
              ))}
            </div>

            <button
              onClick={handleWalletPay}
              disabled={processing || loadingOptions}
              className="btn-primary w-full py-3.5 text-base rounded-2xl disabled:opacity-60"
            >
              {processing
                ? 'Adding Money...'
                : `Pay ${formatINR(finalRecharge)} • Get ${estMinutes} min`}
            </button>

            <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold text-emerald-700">
              <ShieldCheck className="h-4 w-4" />
              <span>
                Unanswered calls charge ₹0 • {gatewayMode === 'razorpay_live' ? 'Razorpay Live' : 'Sandbox HMAC Verified'}
              </span>
            </div>
          </div>
        ) : (
          <div className="p-5 space-y-4">
            {loadingOptions && plans.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">Loading plans...</div>
            ) : !selectedPlan ? (
              <div className="py-8 text-center text-xs text-slate-500">No active membership plans available right now.</div>
            ) : (
              <>
                <div className="rounded-2xl bg-gradient-to-b from-[#3B0764] via-[#5B21B6] to-[#2E1065] p-5 text-white text-center">
                  <Sparkles className="mx-auto h-7 w-7 text-[#FDE047] mb-1" />
                  <div className="text-lg font-extrabold">{selectedPlan.name}</div>
                  <div className="mt-1 text-4xl font-extrabold text-[#FDE047]">
                    {formatINR(selectedPlan.priceInr)}
                    <span className="text-sm font-semibold text-purple-200"> / {selectedPlan.durationDays}d</span>
                  </div>
                  <ul className="mt-4 space-y-1.5 text-left text-xs max-w-xs mx-auto">
                    {(selectedPlan.features || []).slice(0, 4).map((f, i) => (
                      <li key={i} className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 text-[#FDE047] shrink-0" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {plans.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => setSelectedPlanId(p.id)}
                      className={`rounded-xl border p-2 text-center ${
                        selectedPlanId === p.id ? 'border-purple-600 bg-purple-50 text-purple-900' : 'border-slate-200'
                      }`}
                    >
                      <div className="text-sm font-extrabold">{formatINR(p.priceInr)}</div>
                      <div className="text-[10px]">{p.durationDays}d</div>
                    </button>
                  ))}
                </div>

                <button
                  onClick={handlePlanPay}
                  disabled={processing || !selectedPlan}
                  className="btn-gold w-full py-3 rounded-2xl disabled:opacity-60"
                >
                  {processing ? 'Activating...' : `Activate ${formatINR(selectedPlan.priceInr)} Plan`}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
