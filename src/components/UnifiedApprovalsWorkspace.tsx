import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  RotateCcw,
  ShieldCheck,
  Clock,
  ExternalLink,
  Filter,
  Settings2,
} from 'lucide-react';
import { apiRequest, formatIstanbulDate } from '../lib/api.ts';

interface UnifiedApprovalsWorkspaceProps {
  onNavigatePath?: (path: string) => void;
}

const STATUS_META: Record<string, { label: string; cls: string }> = {
  pending: {
    label: 'Onay Bekliyor',
    cls: 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-900/60',
  },
  revision_requested: {
    label: 'Revizyon İstendi',
    cls: 'bg-blue-50 dark:bg-blue-950/40 text-[#004AC6] dark:text-blue-300 border-blue-200 dark:border-blue-900/60',
  },
  approved: {
    label: 'Onaylandı',
    cls: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/60',
  },
  rejected: {
    label: 'Reddedildi',
    cls: 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-900/60',
  },
};

export function UnifiedApprovalsWorkspace({ onNavigatePath }: UnifiedApprovalsWorkspaceProps) {
  const [items, setItems] = useState<any[]>([]);
  const [counts, setCounts] = useState({
    total: 0,
    pending: 0,
    actionableByMe: 0,
    approved: 0,
    rejected: 0,
    revisionRequested: 0,
  });
  const [policies, setPolicies] = useState<any[]>([]);
  const [canEditPolicies, setCanEditPolicies] = useState(false);
  const [showPolicies, setShowPolicies] = useState(false);

  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [mineOnly, setMineOnly] = useState<boolean>(false);

  const [notesByUid, setNotesByUid] = useState<Record<string, string>>({});
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadData() {
    setError(null);
    const params = new URLSearchParams();
    if (statusFilter !== 'all') params.set('status', statusFilter);
    if (sourceFilter !== 'all') params.set('sourceType', sourceFilter);
    if (mineOnly) params.set('mine', 'true');

    const [unifiedRes, polRes] = await Promise.all([
      apiRequest<{ counts: typeof counts; items: any[] }>(`/approvals/unified?${params.toString()}`).catch((err) => {
        setError(err?.message || 'Onay kayıtları yüklenemedi.');
        return { counts, items: [] };
      }),
      apiRequest<{ canEditPolicies: boolean; policies: any[] }>('/approvals/policies').catch(() => ({
        canEditPolicies: false,
        policies: [],
      })),
    ]);
    setCounts(unifiedRes.counts);
    setItems(unifiedRes.items || []);
    setPolicies(polRes.policies || []);
    setCanEditPolicies(Boolean(polRes.canEditPolicies));
  }

  useEffect(() => {
    void loadData();
  }, [statusFilter, sourceFilter, mineOnly]);

  async function handleDecide(item: any, decision: 'approved' | 'rejected' | 'revision_requested') {
    setBusyUid(item.uid);
    setError(null);
    setMessage(null);
    try {
      await apiRequest(`/approvals/unified/${item.sourceType}/${item.sourceId}/decide`, {
        method: 'POST',
        body: { decision, note: notesByUid[item.uid] || '' },
      });
      setMessage(
        decision === 'approved'
          ? `"${item.title}" onaylandı.`
          : decision === 'revision_requested'
            ? `"${item.title}" için revizyon talebi kaydedildi.`
            : `"${item.title}" reddedildi.`,
      );
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Onay işlemi gerçekleştirilemedi.');
    } finally {
      setBusyUid(null);
    }
  }

  async function handleUpdatePolicy(policyKey: string, approverRoleRule: string) {
    setError(null);
    try {
      await apiRequest(`/approvals/policies/${policyKey}`, {
        method: 'PUT',
        body: { approverRoleRule },
      });
      setMessage('Onay yönlendirme kuralı güncellendi.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Kural güncellenemedi.');
    }
  }

  return (
    <div className="space-y-5 cmp-enter">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-[#E8E8E8] dark:border-slate-800">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#434655] dark:text-slate-400">
            BİRLEŞİK ONAY MERKEZİ · YETKİ BAZLI YÖNLENDİRME
          </p>
          <h1 className="font-bold text-2xl sm:text-3xl tracking-tight text-[#1A1C1C] dark:text-white mt-1">
            Onay Merkezi
          </h1>
          <p className="text-xs sm:text-sm text-[#434655] dark:text-slate-400 mt-1">
            Birim onayları, iletişim yayınları, resmî e-posta gönderimleri, iş akışları ve kritik otomasyon onayları tek merkezde
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-xs font-semibold text-amber-800 dark:text-amber-300 tabular-nums">
            Kararımı Bekleyen: {counts.actionableByMe}
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 text-xs font-semibold text-[#434655] dark:text-slate-300 tabular-nums">
            Toplam Bekleyen: {counts.pending}
          </div>
          {policies.length > 0 && (
            <button
              type="button"
              onClick={() => setShowPolicies((v) => !v)}
              className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-700 text-xs font-semibold text-[#1A1C1C] dark:text-slate-200 hover:border-[#004AC6] flex items-center gap-1.5 cursor-pointer"
            >
              <Settings2 className="w-3.5 h-3.5" />
              Onay Kuralları
            </button>
          )}
        </div>
      </div>

      {message && (
        <div className="p-3.5 text-xs border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 rounded-xl">
          {message}
        </div>
      )}
      {error && (
        <div role="alert" className="p-3.5 text-xs border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 rounded-xl">
          {error}
        </div>
      )}

      {/* Configurable Approval Routing Policies */}
      {showPolicies && (
        <div className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-bold text-sm text-[#1A1C1C] dark:text-white flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#004AC6]" />
              Kurumsal Onay Yönlendirme Politikaları
            </h2>
            <span className="text-[11px] text-[#434655] dark:text-slate-400">
              GSY her işlemin varsayılan onay makamı değildir; onaylar yetki alanına göre yönlendirilir.
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {policies.map((p) => (
              <div
                key={p.policyKey}
                className="p-3 rounded-xl border border-[#E8E8E8] dark:border-slate-800 bg-[#F9F9F9] dark:bg-slate-900/60 space-y-2"
              >
                <p className="font-semibold text-[#1A1C1C] dark:text-white">{p.displayName}</p>
                <p className="font-mono text-[10px] text-[#434655] dark:text-slate-400">Kaynak: {p.sourceTable}</p>
                {canEditPolicies ? (
                  <select
                    aria-label={`${p.displayName} onay makamı`}
                    value={p.approverRoleRule}
                    onChange={(e) => void handleUpdatePolicy(p.policyKey, e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-[#E8E8E8] dark:border-slate-700 text-xs"
                  >
                    <option value="unit_coordinator">Birim Koordinatörü</option>
                    <option value="comms_coordinator">İletişim Koordinatörü</option>
                    <option value="secretary_general">Genel Sekreter</option>
                    <option value="unit_or_sg">Birim Koordinatörü / Genel Sekreter</option>
                    <option value="executive_any">Yürütme (GSY / Genel Sekreter)</option>
                  </select>
                ) : (
                  <p className="text-[11px] font-medium text-[#004AC6] dark:text-blue-400">{p.approverRoleRule}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 rounded-2xl p-3 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <Filter className="w-3.5 h-3.5 text-[#434655] dark:text-slate-400 mr-1" />
          {[
            { id: 'all', label: `Tümü (${counts.total})` },
            { id: 'pending', label: `Bekleyen (${counts.pending})` },
            { id: 'revision_requested', label: `Revizyon (${counts.revisionRequested})` },
            { id: 'approved', label: `Onaylanan (${counts.approved})` },
            { id: 'rejected', label: `Reddedilen (${counts.rejected})` },
          ].map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStatusFilter(s.id)}
              className={`px-2.5 py-1.5 rounded-lg font-semibold cursor-pointer transition-colors ${
                statusFilter === s.id
                  ? 'bg-[#004AC6] text-white'
                  : 'text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Onay kaynağı filtresi"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700"
          >
            <option value="all">Tüm Kaynaklar</option>
            <option value="approval">Kurumsal / Birim Onayları</option>
            <option value="comms_content">İletişim Yayın Onayları</option>
            <option value="outbound_mail">Resmî E-posta Onayları</option>
            <option value="workflow">İş Akışı Onayları</option>
            <option value="automation_critical">Kritik Otomasyonlar</option>
          </select>

          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E8E8E8] dark:border-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={mineOnly}
              onChange={(e) => setMineOnly(e.target.checked)}
              className="rounded text-[#004AC6]"
            />
            <span className="font-semibold">Yalnızca Onaylayabileceklerim</span>
          </label>
        </div>
      </div>

      {/* Unified Queue List */}
      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161B22] p-12 text-center space-y-2">
          <ShieldCheck className="w-8 h-8 text-emerald-600 mx-auto" />
          <p className="text-sm font-bold text-[#1A1C1C] dark:text-white">Bu görünümde bekleyen onay kaydı bulunmuyor</p>
          <p className="text-xs text-[#434655] dark:text-slate-400">
            Yetkiniz kapsamındaki birim onayları, iletişim yayınları, e-postalar ve iş akışları burada toplanır.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const st = STATUS_META[item.status] || STATUS_META.pending;
            const busy = busyUid === item.uid;
            return (
              <article
                key={item.uid}
                className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="font-mono font-semibold text-[#004AC6] dark:text-blue-400">
                        {item.sourceLabel}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="text-[#434655] dark:text-slate-400">{item.category}</span>
                      {item.unitName && (
                        <>
                          <span className="text-slate-400">·</span>
                          <span className="font-medium text-[#1A1C1C] dark:text-slate-200">{item.unitName}</span>
                        </>
                      )}
                    </div>
                    <h3 className="font-bold text-base text-[#1A1C1C] dark:text-white">{item.title}</h3>
                    {item.summary && <p className="text-xs text-[#434655] dark:text-slate-300">{item.summary}</p>}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${st.cls}`}>
                      {st.label}
                    </span>
                    {onNavigatePath && item.detailPath && (
                      <button
                        type="button"
                        onClick={() => onNavigatePath(item.detailPath)}
                        className="p-1.5 rounded-lg border border-[#E8E8E8] dark:border-slate-700 text-[#434655] dark:text-slate-300 hover:border-[#004AC6] cursor-pointer"
                        title="İlgili kaynağa git"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#434655] dark:text-slate-400 pt-2 border-t border-[#F3F3F3] dark:border-slate-800">
                  <span>
                    <strong className="text-[#1A1C1C] dark:text-slate-200">Talep Eden:</strong> {item.requesterName}
                  </span>
                  <span>
                    <strong className="text-[#1A1C1C] dark:text-slate-200">Onay Makamı:</strong> {item.approverScopeLabel}
                  </span>
                  {item.relatedEntity && (
                    <span>
                      <strong className="text-[#1A1C1C] dark:text-slate-200">İlgili Kayıt:</strong>{' '}
                      {item.relatedEntity.label}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 font-mono">
                    <Clock className="w-3 h-3" /> {formatIstanbulDate(item.createdAt, true)}
                  </span>
                  {item.dueDate && (
                    <span className="font-mono text-amber-700 dark:text-amber-400">
                      Termin: {formatIstanbulDate(item.dueDate)}
                    </span>
                  )}
                </div>

                {item.reviewNote && (
                  <p className="text-xs text-[#434655] dark:text-slate-300 bg-[#F9F9F9] dark:bg-slate-900/70 rounded-xl p-2.5">
                    <strong>Not ({item.deciderName || 'Yetkili'}):</strong> {item.reviewNote}
                  </p>
                )}

                {item.canDecide ? (
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={notesByUid[item.uid] || ''}
                      onChange={(e) => setNotesByUid((prev) => ({ ...prev, [item.uid]: e.target.value }))}
                      placeholder="Karar veya revizyon notu (opsiyonel)..."
                      className="flex-1 px-3 py-1.5 text-xs rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700"
                    />
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDecide(item, 'approved')}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Onayla
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDecide(item, 'revision_requested')}
                        className="px-3 py-1.5 rounded-xl border border-[#004AC6]/30 text-[#004AC6] dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Revizyon İste
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDecide(item, 'rejected')}
                        className="px-3 py-1.5 rounded-xl border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Reddet
                      </button>
                    </div>
                  </div>
                ) : (
                  item.status === 'pending' &&
                  item.decisionBlockReason && (
                    <p className="text-[11px] text-[#434655] dark:text-slate-400 italic">
                      Salt görüntüleme: {item.decisionBlockReason}
                    </p>
                  )
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
