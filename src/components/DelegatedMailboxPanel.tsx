import React, { useEffect, useState, useCallback } from 'react';
import { ShieldCheck, KeyRound, CheckCircle2, AlertCircle, RefreshCw } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

interface AccessibleMailbox {
  email: string;
  displayName: string;
  unitSlug: string | null;
  isDelegated: boolean;
  delegationPermissions: { canRead: boolean; canDraft: boolean; canSend: boolean } | null;
  connectionStatus: 'unconfigured' | 'configured' | 'verified' | 'error';
  lastTestedAt: string;
  lastTestError: string;
}

interface DelegatedMailboxPanelProps {
  selectedMailbox: string;
  onSelectMailbox: (email: string) => void;
  users?: { id: number; fullName: string; email: string; globalRole: string }[];
}

const STATUS_TEXT: Record<string, { label: string; color: string }> = {
  verified: { label: 'Doğrulandı', color: 'text-emerald-700 dark:text-emerald-400' },
  configured: { label: 'Yapılandırıldı', color: 'text-[#004AC6] dark:text-blue-400' },
  error: { label: 'Bağlantı Hatası', color: 'text-rose-700 dark:text-rose-400' },
  unconfigured: { label: 'Kimlik Bilgisi Bekleniyor', color: 'text-[#6B7280] dark:text-slate-400' },
};

export function DelegatedMailboxPanel({
  selectedMailbox,
  onSelectMailbox,
  users = [],
}: DelegatedMailboxPanelProps) {
  const [mailboxes, setMailboxes] = useState<AccessibleMailbox[]>([]);
  const [canManageDelegations, setCanManageDelegations] = useState(false);
  const [delegations, setDelegations] = useState<any[]>([]);
  const [showDelegationForm, setShowDelegationForm] = useState(false);
  const [delegateUserId, setDelegateUserId] = useState('');
  const [canSend, setCanSend] = useState(false);
  const [testingEmail, setTestingEmail] = useState<string | null>(null);
  const [testNotice, setTestNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const res = await apiRequest<{
        mailboxes: AccessibleMailbox[];
        canManageDelegations: boolean;
      }>('/v4/mail/accessible');
      setMailboxes(res.mailboxes || []);
      setCanManageDelegations(Boolean(res.canManageDelegations));
      if (res.canManageDelegations) {
        const delRes = await apiRequest<{ delegations: any[] }>('/v4/mail/delegations').catch(() => ({
          delegations: [],
        }));
        setDelegations(delRes.delegations || []);
      }
    } catch {
      // Non-blocking
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleGrantDelegation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!delegateUserId) return;
    await apiRequest('/v4/mail/delegations', {
      method: 'PUT',
      body: {
        mailboxEmail: 'efe.ozkan@cagdasmuzik.com',
        delegateUserId: Number(delegateUserId),
        canRead: true,
        canDraft: true,
        canSend,
        isActive: true,
      },
    });
    setDelegateUserId('');
    setCanSend(false);
    await loadData();
  };

  const handleRevokeDelegation = async (mailboxEmail: string, targetUserId: number) => {
    await apiRequest('/v4/mail/delegations', {
      method: 'PUT',
      body: {
        mailboxEmail,
        delegateUserId: targetUserId,
        canRead: false,
        canDraft: false,
        canSend: false,
        isActive: false,
      },
    });
    await loadData();
  };

  const handleTestConnection = async (email: string) => {
    setTestingEmail(email);
    setTestNotice(null);
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>('/v4/mail/accounts/test', {
        method: 'POST',
        body: { mailboxEmail: email },
      });
      setTestNotice(`${email}: ${res.message}`);
      await loadData();
    } catch (err: any) {
      setTestNotice(err?.message || 'Bağlantı testi yapılamadı.');
    } finally {
      setTestingEmail(null);
    }
  };

  if (mailboxes.length === 0) return null;

  return (
    <section
      aria-label="Yetkili Kurumsal Posta Kutuları ve Yetki Devri"
      className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#6B7280] dark:text-slate-400">
            Yetkili Resmi Posta Kutuları ({mailboxes.length})
          </h2>
          <p className="text-xs text-[#6B7280] dark:text-slate-400">
            Her kullanıcı yalnızca kendi resmi hesabını ve açıkça yetki devredilmiş posta kutularını görür; tüm delege işlemler denetim loguna yazılır.
          </p>
        </div>
        {canManageDelegations && (
          <button
            type="button"
            onClick={() => setShowDelegationForm((v) => !v)}
            className="h-8 px-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 text-xs font-semibold text-[#1A1C1C] dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#F3F4F6] dark:hover:bg-slate-800"
          >
            <KeyRound className="w-3.5 h-3.5 text-[#004AC6]" />
            Kurucu Posta Yetki Devri
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {mailboxes.map((mb) => {
          const active = selectedMailbox.toLowerCase() === mb.email.toLowerCase();
          const st = STATUS_TEXT[mb.connectionStatus] || STATUS_TEXT.unconfigured;
          return (
            <div
              key={mb.email}
              className={`rounded-lg border px-3 py-2 text-xs flex items-center gap-2 transition-colors ${
                active
                  ? 'border-[#004AC6] bg-[#004AC6]/6 dark:bg-blue-950/30'
                  : 'border-[#E5E7EB] dark:border-slate-800 bg-[#FAFAFB] dark:bg-[#0D1117]'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectMailbox(mb.email)}
                className="text-left cursor-pointer"
              >
                <div className="font-semibold text-[#1A1C1C] dark:text-white flex items-center gap-1.5">
                  <span>{mb.email}</span>
                  {mb.isDelegated && (
                    <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                      · Delege Erişim
                    </span>
                  )}
                </div>
                <div className={`text-[11px] ${st.color}`}>{st.label}</div>
              </button>
              {canManageDelegations && (
                <button
                  type="button"
                  disabled={testingEmail === mb.email}
                  onClick={() => void handleTestConnection(mb.email)}
                  aria-label={`Bağlantı testi: ${mb.email}`}
                  title="IMAP/SMTP Bağlantı Testi"
                  className="p-1 rounded text-[#6B7280] hover:text-[#004AC6] cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${testingEmail === mb.email ? 'animate-spin' : ''}`} />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {testNotice && (
        <p className="text-xs text-[#434655] dark:text-slate-300 flex items-center gap-1.5">
          {testNotice.includes('doğrulandı') ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          )}
          <span>{testNotice}</span>
        </p>
      )}

      {showDelegationForm && canManageDelegations && (
        <div className="pt-3 border-t border-[#ECEEF2] dark:border-slate-800 space-y-3">
          <form onSubmit={handleGrantDelegation} className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-[#1A1C1C] dark:text-white inline-flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-[#004AC6]" />
              efe.ozkan@cagdasmuzik.com yetki devri:
            </span>
            <select
              value={delegateUserId}
              onChange={(e) => setDelegateUserId(e.target.value)}
              className="h-8 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-xs text-[#1A1C1C] dark:text-white"
              required
            >
              <option value="">Kullanıcı seçin (örn. Genel Sekreter)</option>
              {users
                .filter((u) => u.globalRole !== 'general_artistic_director' && u.globalRole !== 'advisory_board')
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName} ({u.email})
                  </option>
                ))}
            </select>
            <label className="inline-flex items-center gap-1.5 text-xs text-[#434655] dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={canSend}
                onChange={(e) => setCanSend(e.target.checked)}
                className="rounded"
              />
              Gönderim izni ver (varsayılan yalnızca okuma & taslak)
            </label>
            <button
              type="submit"
              className="h-8 px-3 rounded-lg bg-[#004AC6] text-white text-xs font-semibold cursor-pointer"
            >
              Yetki Devret
            </button>
          </form>

          {delegations.filter((d) => d.isActive).length > 0 && (
            <div className="space-y-1 text-xs">
              {delegations
                .filter((d) => d.isActive)
                .map((d) => (
                  <div key={d.id} className="flex items-center justify-between gap-2 py-1">
                    <span className="text-[#1A1C1C] dark:text-slate-200">
                      {d.mailboxEmail} → <span className="font-semibold">{d.delegateName}</span> (Okuma · Taslak
                      {d.canSend ? ' · Gönderim' : ''})
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleRevokeDelegation(d.mailboxEmail, d.delegateUserId)}
                      className="text-rose-600 dark:text-rose-400 font-semibold hover:underline cursor-pointer"
                    >
                      Yetkiyi Kaldır
                    </button>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
