import React, { useEffect, useState } from 'react';
import { api } from '../lib/api.ts';

const TRIGGER_LABELS: Record<string, string> = {
  schedule_hourly: 'Saatlik Zamanlama',
  schedule_daily: 'Günlük Zamanlama',
  schedule_weekly: 'Haftalık Zamanlama',
  event_resolution_adopted: 'Karar Kabulü Olayı',
  event_member_activated: 'Yeni Üye Aktivasyon Olayı',
  event_created_or_upcoming: 'Etkinlik Oluşturma / Yaklaşım Olayı',
  event_triggered: 'Olay Bazlı Tetikleyici',
  manual: 'Manuel Tetikleme',
};

const ACTION_LABELS: Record<string, string> = {
  generate_daily_digest: 'Günlük Kurum Özeti Bildirimi',
  send_task_reminders: 'Görev Hatırlatma ve Gecikme Uyarısı',
  check_resolution_actions: 'Karar Aksiyon Eşleştirme Kontrolü',
  initialize_member_onboarding: 'Yeni Üye Oryantasyon Kontrol Listesi',
  verify_event_readiness: 'Etkinlik Hazırlık & Erişilebilirlik Kontrolü',
  remind_unacknowledged_announcements: 'Zorunlu Duyuru Okunma Hatırlatması',
  audit_integration_syncs: 'Dış Entegrasyon Eşitleme Denetimi',
  remind_project_milestones: 'Proje Kilometre Taşı Hatırlatması',
  followup_meeting_actions: 'Toplantı Sonrası Aksiyon Takibi',
  generate_post_event_review_tasks: 'Etkinlik Sonrası Değerlendirme Görevi',
  custom_notification: 'Özel Kurumsal Bildirim Gönder',
};

export function AutomationCenterWorkspace() {
  const [rules, setRules] = useState<any[]>([]);
  const [runs, setRuns] = useState<any[]>([]);
  const [cronHealth, setCronHealth] = useState<any | null>(null);
  const [approvalQueue, setApprovalQueue] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dryRunResult, setDryRunResult] = useState<{ ruleName: string; result: any } | null>(null);
  const [runningId, setRunningId] = useState<number | null>(null);
  const [decidingId, setDecidingId] = useState<number | null>(null);

  // Visual Trigger -> Condition -> Action Builder
  const [showBuilder, setShowBuilder] = useState(false);
  const [builder, setBuilder] = useState({
    name: '',
    description: '',
    triggerType: 'schedule_daily',
    scheduleCron: '0 9 * * *',
    conditionNote: 'Tüm aktif kayıtlar taranır',
    actionType: 'custom_notification',
    actionTitle: '',
    actionMessage: '',
  });

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const [data, queueRes] = await Promise.all([
        api.get<{ rules: any[]; runs: any[]; cronHealth?: any }>('/automation/rules'),
        api.get<{ items?: any[]; queue?: any[] }>('/automation/approvals').catch(() => ({ items: [] as any[], queue: [] as any[] })),
      ]);
      setRules(data.rules || []);
      setRuns(data.runs || []);
      setCronHealth(data.cronHealth || null);
      setApprovalQueue(queueRes.items || queueRes.queue || []);
    } catch (err: any) {
      setError(err?.message || 'Otomasyon kuralları yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }

  async function handleApprovalDecision(id: number, decision: 'approved' | 'rejected') {
    setDecidingId(id);
    setError('');
    try {
      await api.post(`/automation/approvals/${id}/decide`, { decision });
      setNotice(
        decision === 'approved'
          ? 'Otomasyon önerisi onaylandı ve işleme alındı.'
          : 'Otomasyon önerisi reddedildi.',
      );
      await loadAll();
    } catch (err: any) {
      setError(err?.message || 'Onay işlemi başarısız.');
    } finally {
      setDecidingId(null);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleToggle(rule: any) {
    try {
      await api.patch(`/automation/rules/${rule.id}`, { isEnabled: !rule.isEnabled });
      setNotice(`"${rule.name}" kuralı ${!rule.isEnabled ? 'etkinleştirildi' : 'duraklatıldı'}.`);
      await loadAll();
    } catch (err: any) {
      setError(err?.message || 'Kural güncellenemedi.');
    }
  }

  async function handleRun(rule: any, dryRun: boolean, retry = false) {
    setRunningId(rule.id);
    setError('');
    setNotice('');
    try {
      const res = await api.post<{ result: any }>(`/automation/rules/${rule.id}/run`, { dryRun, retry });
      if (dryRun) {
        setDryRunResult({ ruleName: rule.name, result: res.result });
      } else {
        setDryRunResult(null);
        setNotice(`"${rule.name}" çalıştırıldı: ${res.result.summary}`);
      }
      await loadAll();
    } catch (err: any) {
      setError(err?.message || 'Otomasyon çalıştırılamadı.');
    } finally {
      setRunningId(null);
    }
  }

  async function handleCreateRule(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await api.post('/automation/rules', {
        name: builder.name,
        description: builder.description,
        triggerType: builder.triggerType,
        scheduleCron: builder.scheduleCron,
        conditionConfig: { note: builder.conditionNote },
        actionType: builder.actionType,
        actionConfig: {
          title: builder.actionTitle || builder.name,
          message: builder.actionMessage || builder.description,
        },
      });
      setShowBuilder(false);
      setBuilder({
        name: '',
        description: '',
        triggerType: 'schedule_daily',
        scheduleCron: '0 9 * * *',
        conditionNote: 'Tüm aktif kayıtlar taranır',
        actionType: 'custom_notification',
        actionTitle: '',
        actionMessage: '',
      });
      setNotice('Yeni otomasyon akışı kaydedildi.');
      await loadAll();
    } catch (err: any) {
      setError(err?.message || 'Otomasyon oluşturulamadı.');
    }
  }

  if (loading) {
    return <div className="h-48 rounded-2xl bg-slate-200/70 dark:bg-slate-800/60 animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      {cronHealth && (
        <div className="bg-white dark:bg-[#161B22] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#434655] dark:text-slate-400">
                ZAMANLAYICI &amp; HOSTINGER CRON DURUMU
              </p>
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white mt-0.5">
                {cronHealth.productionCronObserved
                  ? 'Zamanlayıcı Çalışma Kaydı Mevcut'
                  : 'Henüz Hostinger Cron Çalışması Gözlenmedi'}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                Önerilen sıklık: <span className="font-mono font-semibold">{cronHealth.recommendedSchedule}</span> ({cronHealth.timezone}) ·
                Son Cron: <span className="font-medium">{cronHealth.lastCronRunAt || 'Henüz tetiklenmedi'}</span> ·
                Son 24 saat: <span className="font-semibold">{cronHealth.totalRuns24h}</span> çalışma
                {cronHealth.failedRuns24h > 0 ? ` (${cronHealth.failedRuns24h} hata)` : ' (0 hata)'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className={`px-2.5 py-1 rounded-lg font-medium border ${
                  cronHealth.cronSecretConfigured
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-900'
                    : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/30 dark:text-amber-300 dark:border-amber-900'
                }`}
              >
                CRON_SECRET: {cronHealth.cronSecretConfigured ? 'Tanımlı' : 'Tanımlı Değil'}
              </span>
              <span className="px-2.5 py-1 rounded-lg font-medium bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700">
                Aktif Kilit: {cronHealth.activeLocks?.length || 0}
              </span>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-[#161B22] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">ÇMP Otomasyon Merkezi</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Tetikleyici → Koşul → Eylem tabanlı kurumsal iş akışları, Dry-Run test simülasyonu ve Hostinger Cron uyumlu çalışma geçmişi.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowBuilder((v) => !v)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold cursor-pointer shrink-0"
        >
          <span className="material-symbols-outlined text-[18px]">account_tree</span>
          <span>{showBuilder ? 'Akış Oluşturucuyu Kapat' : 'Yeni Otomasyon Akışı'}</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {/* Dry-Run Preview Drawer */}
      {dryRunResult && (
        <div className="rounded-2xl border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[#2563EB]">science</span>
              <h3 className="font-semibold text-slate-900 dark:text-white text-sm">
                Dry-Run Simülasyon Raporu — {dryRunResult.ruleName}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setDryRunResult(null)}
              className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Kapat
            </button>
          </div>
          <p className="text-sm text-slate-700 dark:text-slate-200">{dryRunResult.result.summary}</p>
          <div className="flex gap-4 text-xs font-mono text-slate-600 dark:text-slate-400">
            <span>Taranan: {dryRunResult.result.recordsScanned}</span>
            <span>Etkilenecek: {dryRunResult.result.recordsAffected}</span>
            <span>Durum: {dryRunResult.result.status}</span>
          </div>
          {dryRunResult.result.plannedActions?.length > 0 && (
            <ul className="list-disc pl-5 text-xs text-slate-700 dark:text-slate-300 space-y-1">
              {dryRunResult.result.plannedActions.map((act: string, i: number) => (
                <li key={i}>{act}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Visual Trigger -> Condition -> Action Builder */}
      {showBuilder && (
        <form
          onSubmit={handleCreateRule}
          className="bg-white dark:bg-[#161B22] rounded-2xl border border-blue-200 dark:border-blue-900/60 p-6 space-y-5"
        >
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Görsel İş Akışı Oluşturucu (Trigger → Condition → Action)
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <input
              required
              value={builder.name}
              onChange={(e) => setBuilder({ ...builder, name: e.target.value })}
              placeholder="Otomasyon adı (örn. Pazartesi Koordinatörlük Özeti)"
              className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
            />
            <input
              value={builder.description}
              onChange={(e) => setBuilder({ ...builder, description: e.target.value })}
              placeholder="Kısa kurumsal açıklama"
              className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Node 1: Trigger */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#2563EB]">
                <span className="material-symbols-outlined text-[18px]">bolt</span>
                <span>1. Tetikleyici (Trigger)</span>
              </div>
              <select
                value={builder.triggerType}
                onChange={(e) => setBuilder({ ...builder, triggerType: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              >
                {Object.entries(TRIGGER_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <input
                value={builder.scheduleCron}
                onChange={(e) => setBuilder({ ...builder, scheduleCron: e.target.value })}
                placeholder="Cron (Europe/Istanbul) örn: 0 9 * * *"
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
              />
            </div>

            {/* Node 2: Condition */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                <span className="material-symbols-outlined text-[18px]">filter_alt</span>
                <span>2. Koşul (Condition)</span>
              </div>
              <textarea
                rows={3}
                value={builder.conditionNote}
                onChange={(e) => setBuilder({ ...builder, conditionNote: e.target.value })}
                className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
            </div>

            {/* Node 3: Action */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                <span className="material-symbols-outlined text-[18px]">play_circle</span>
                <span>3. Eylem (Action)</span>
              </div>
              <select
                value={builder.actionType}
                onChange={(e) => setBuilder({ ...builder, actionType: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              >
                {Object.entries(ACTION_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              {builder.actionType === 'custom_notification' && (
                <input
                  value={builder.actionMessage}
                  onChange={(e) => setBuilder({ ...builder, actionMessage: e.target.value })}
                  placeholder="Gönderilecek bildirim metni..."
                  className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              )}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold cursor-pointer"
            >
              Otomasyon Kuralını Kaydet
            </button>
          </div>
        </form>
      )}

      {/* Human Approval Queue (Process-Oriented Automations) */}
      <section className="bg-white dark:bg-[#161B22] rounded-2xl border border-[#E8E8E8] dark:border-slate-800 p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#1A1C1C] dark:text-white">
              İnsan Onayı Bekleyen Süreç Otomasyonları ({approvalQueue.filter((q) => q.status === 'pending').length})
            </h3>
            <p className="text-xs text-[#434655] dark:text-slate-400 mt-0.5">
              Takvim tarih değişikliği, konser erteleme, yeni üye oryantasyonu veya fon fırsatı eşleşmelerinden doğan öneriler insan onayı olmadan kurumsal kayıtları değiştirmez.
            </p>
          </div>
        </div>
        {approvalQueue.length === 0 ? (
          <p className="text-xs text-[#434655] py-2">
            Şu anda onay bekleyen otomasyon önerisi bulunmuyor.
          </p>
        ) : (
          <div className="divide-y divide-[#E8E8E8] dark:divide-slate-800">
            {approvalQueue.map((item) => (
              <div
                key={item.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold text-[#1A1C1C] dark:text-white">
                      {item.title}
                    </span>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                        item.status === 'approved'
                          ? 'bg-emerald-50 text-emerald-700'
                          : item.status === 'rejected'
                            ? 'bg-rose-50 text-rose-700'
                            : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      {item.status === 'approved'
                        ? 'Onaylandı'
                        : item.status === 'rejected'
                          ? 'Reddedildi'
                          : 'Onay Bekliyor'}
                    </span>
                  </div>
                  <p className="text-xs text-[#434655] dark:text-slate-400">{item.summary}</p>
                </div>
                {item.status === 'pending' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={decidingId === item.id}
                      onClick={() => void handleApprovalDecision(item.id, 'approved')}
                      className="px-3 py-1.5 rounded-lg bg-[#004AC6] hover:bg-[#003DA5] text-white text-xs font-semibold"
                    >
                      Onayla
                    </button>
                    <button
                      type="button"
                      disabled={decidingId === item.id}
                      onClick={() => void handleApprovalDecision(item.id, 'rejected')}
                      className="px-3 py-1.5 rounded-lg border border-[#E8E8E8] text-[#434655] hover:bg-rose-50 hover:text-rose-700 text-xs font-semibold"
                    >
                      Reddet
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Rules Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {rules.map((r) => (
          <div
            key={r.id}
            className="bg-white dark:bg-[#161B22] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 flex flex-col justify-between gap-4"
          >
            <div>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="font-mono text-[11px] text-slate-500">
                    {TRIGGER_LABELS[r.triggerType] || r.triggerType} · {r.scheduleCron || 'Manuel'} ({r.timezone})
                  </span>
                  <h3 className="font-bold text-slate-900 dark:text-white mt-0.5">{r.name}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggle(r)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                    r.isEnabled
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  {r.isEnabled ? 'Aktif' : 'Duraklatıldı'}
                </button>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">{r.description}</p>
              <div className="mt-3 flex flex-wrap gap-2 text-[11px] font-mono text-slate-500">
                <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                  Eylem: {ACTION_LABELS[r.actionType] || r.actionType}
                </span>
                {r.nextRunAt && <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">Sonraki: {r.nextRunAt}</span>}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={runningId === r.id}
                onClick={() => handleRun(r, true)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Dry-Run Test
              </button>
              <button
                type="button"
                disabled={runningId === r.id}
                onClick={() => handleRun(r, false)}
                className="px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer"
              >
                {runningId === r.id ? 'Çalışıyor...' : 'Şimdi Çalıştır'}
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Hostinger Cron Info */}
      <div className="rounded-2xl bg-[#0C1527] text-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-white">Hostinger Cron Çalıştırıcı</h3>
          <p className="text-xs text-slate-400 mt-1">
            Zamanlanmış kuralların sunucuda otomatik işlemesi için Hostinger hPanel Cron Jobs bölümüne aşağıdaki komutu (5 dakikada bir) ekleyin:
          </p>
        </div>
        <code className="px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs font-mono text-blue-300 shrink-0">
          npm run cron:run
        </code>
      </div>

      {/* Run History Table */}
      <div className="bg-white dark:bg-[#161B22] rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Otomasyon Çalışma Geçmişi</h3>
        </div>
        {runs.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Henüz otomasyon çalıştırılmadı. Yukarıdan Dry-Run veya Şimdi Çalıştır ile test edebilirsiniz.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-100 dark:border-slate-800 text-slate-500 uppercase">
                <tr>
                  <th className="py-3 px-4">Kural</th>
                  <th className="py-3 px-4">Mod</th>
                  <th className="py-3 px-4">Durum</th>
                  <th className="py-3 px-4">Özet</th>
                  <th className="py-3 px-4">Zaman</th>
                  <th className="py-3 px-4 text-right">İşlem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {runs.map((run) => (
                  <tr key={run.id}>
                    <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">{run.ruleName}</td>
                    <td className="py-3 px-4 font-mono">
                      {run.isDryRun ? 'Dry-Run' : run.triggerSource}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2 py-0.5 rounded font-semibold ${
                          run.status === 'success'
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : run.status === 'failed'
                              ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                              : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {run.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300 max-w-md truncate">{run.summary}</td>
                    <td className="py-3 px-4 font-mono text-slate-500">{run.startedAt}</td>
                    <td className="py-3 px-4 text-right">
                      {run.status === 'failed' && (
                        <button
                          type="button"
                          onClick={() => handleRun({ id: run.ruleId, name: run.ruleName }, false, true)}
                          className="text-[#2563EB] font-semibold hover:underline cursor-pointer"
                        >
                          Yeniden Dene
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
