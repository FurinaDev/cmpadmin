import React, { useState, useEffect, useCallback } from 'react';
import { Sparkles, Send, Check, X, ArrowRight, CheckCircle2, Clock } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { QuickCaptureAnalysis, QuickCaptureKind } from '../domain/quickCapture.ts';

interface QuickCaptureBarProps {
  actorRole: string;
  onCommitted?: (result: { createdType: string; routedTo: string }) => void;
  onNavigate?: (path: string) => void;
}

const KIND_LABELS: Record<QuickCaptureKind, string> = {
  directive: 'Genel Sekreterlik Talimatı',
  task: 'Görev',
  note: 'Not',
  idea: 'Fikir',
  reminder: 'Hatırlatma',
  event: 'Etkinlik Notu',
  meeting: 'Toplantı Talebi',
  decision_proposal: 'YK Karar Önerisi',
};

const ENTITY_LABELS: Record<string, string> = {
  cmp: 'CMP',
  parantez: 'Parantez Derneği',
  sanatsahnede: 'SanatSahnede',
  oyunekipman: 'OyuneKipman.com',
};

export function QuickCaptureBar({ actorRole, onCommitted, onNavigate }: QuickCaptureBarProps) {
  const [rawText, setRawText] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [analysis, setAnalysis] = useState<QuickCaptureAnalysis | null>(null);
  const [units, setUnits] = useState<{ id: number; slug: string; name: string }[]>([]);
  const [people, setPeople] = useState<{ id: number; fullName: string }[]>([]);
  const [recentItems, setRecentItems] = useState<any[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Editable confirmation state
  const [editKind, setEditKind] = useState<QuickCaptureKind>('task');
  const [editTitle, setEditTitle] = useState('');
  const [editEntity, setEditEntity] = useState('cmp');
  const [editUnitId, setEditUnitId] = useState<string>('');
  const [editAssigneeId, setEditAssigneeId] = useState<string>('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editPriority, setEditPriority] = useState<'low' | 'normal' | 'high' | 'critical'>('normal');
  const [routeToSg, setRouteToSg] = useState(false);

  const loadRecent = useCallback(async () => {
    try {
      const res = await apiRequest<{ items: any[] }>('/v4/quick-capture/items');
      setRecentItems((res.items || []).filter((i) => i.status === 'open').slice(0, 4));
    } catch {
      // Non-blocking
    }
  }, []);

  useEffect(() => {
    void loadRecent();
  }, [loadRecent]);

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawText.trim() || rawText.trim().length < 3) return;
    setAnalyzing(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        analysis: QuickCaptureAnalysis;
        units: { id: number; slug: string; name: string }[];
        people: { id: number; fullName: string }[];
      }>('/v4/quick-capture/analyze', {
        method: 'POST',
        body: JSON.stringify({ rawText: rawText.trim() }),
      });
      setAnalysis(res.analysis);
      setUnits(res.units || []);
      setPeople(res.people || []);
      setEditKind(res.analysis.detectedKind);
      setEditTitle(res.analysis.title);
      setEditEntity(res.analysis.entitySlug || 'cmp');
      setEditUnitId(res.analysis.suggestedUnitId ? String(res.analysis.suggestedUnitId) : '');
      setEditAssigneeId(res.analysis.suggestedAssigneeId ? String(res.analysis.suggestedAssigneeId) : '');
      setEditDueDate(res.analysis.dueDate || '');
      setEditPriority(res.analysis.priority || 'normal');
      setRouteToSg(Boolean(res.analysis.routeToSgDesk));
    } catch (err: any) {
      setError(err?.message || 'Metin ayrıştırılamadı.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleCommit = async () => {
    if (!editTitle.trim()) return;
    setCommitting(true);
    setError(null);
    try {
      const res = await apiRequest<{ createdType: string; id: number; routedTo: string }>('/v4/quick-capture/commit', {
        method: 'POST',
        body: JSON.stringify({
          rawText: rawText.trim(),
          detectedKind: editKind,
          title: editTitle.trim(),
          entitySlug: editEntity,
          unitId: editUnitId ? Number(editUnitId) : null,
          assigneeId: editAssigneeId ? Number(editAssigneeId) : null,
          relatedPersonName: analysis?.relatedPersonName || '',
          dueDate: editDueDate,
          priority: editPriority,
          expectedOutput: analysis?.expectedOutput || '',
          routeToSgDesk: routeToSg,
          aiSource: analysis?.source || 'deterministic',
          aiConfidence: analysis?.confidence || 0,
        }),
      });
      setRawText('');
      setAnalysis(null);
      setFeedback(
        res.routedTo === 'sg_desk'
          ? 'Genel Sekreterlik Operasyon Masasına iletildi.'
          : res.routedTo === 'tasks'
            ? 'Görev olarak oluşturuldu ve takibe alındı.'
            : 'Hızlı kayıt defterine eklendi.',
      );
      void loadRecent();
      onCommitted?.(res);
    } catch (err: any) {
      setError(err?.message || 'Kayıt oluşturulamadı.');
    } finally {
      setCommitting(false);
    }
  };

  const markItemDone = async (id: number) => {
    try {
      await apiRequest(`/v4/quick-capture/items/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'done' }),
      });
      void loadRecent();
    } catch {
      // ignore
    }
  };

  return (
    <section
      aria-label="Hızlı Yakalama ve Direktif Çubuğu"
      className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 space-y-3"
    >
      <form onSubmit={handleAnalyze} className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <label htmlFor="quick-capture-input" className="sr-only">
            Bir görev, not, fikir veya talimat yaz
          </label>
          <Sparkles className="w-4 h-4 text-[#004AC6] dark:text-blue-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            id="quick-capture-input"
            type="text"
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={
              actorRole === 'general_artistic_director'
                ? 'Bir görev, not, fikir veya Genel Sekreterliğe talimat yaz...'
                : 'Bir görev, not, fikir veya hatırlatma yaz...'
            }
            className="w-full h-10 pl-10 pr-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] text-sm text-[#1A1C1C] dark:text-slate-100 placeholder:text-[#6B7280] focus:outline-none focus:ring-2 focus:ring-[#004AC6]/30 focus:border-[#004AC6]"
          />
        </div>
        <button
          type="submit"
          disabled={analyzing || rawText.trim().length < 3}
          className="h-10 px-4 rounded-lg bg-[#004AC6] hover:bg-[#003EA6] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-colors"
        >
          <Send className="w-3.5 h-3.5" />
          {analyzing ? 'Ayrıştırılıyor...' : 'Ayrıştır & Onayla'}
        </button>
      </form>

      {error && (
        <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
          {error}
        </p>
      )}
      {feedback && (
        <div className="flex items-center justify-between text-xs text-emerald-700 dark:text-emerald-400">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5" />
            {feedback}
          </span>
          {onNavigate && feedback.includes('Genel Sekreterlik') && (
            <button
              type="button"
              onClick={() => onNavigate('/sg-desk')}
              className="text-[#004AC6] dark:text-blue-400 font-semibold inline-flex items-center gap-1 hover:underline cursor-pointer"
            >
              Yönetim Masasını Aç <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>
      )}

      {analysis && (
        <div className="rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#1A1C1C] dark:text-white">
              Önerilen Sınıflandırma ·{' '}
              <span className="font-normal text-[#434655] dark:text-slate-400">
                {analysis.source === 'gemini' ? 'Gemini AI ayrıştırması' : 'Kural tabanlı ayrıştırıcı'} (onaylamadan kayıt açılmaz)
              </span>
            </span>
            <button
              type="button"
              onClick={() => setAnalysis(null)}
              aria-label="Önizlemeyi kapat"
              className="text-[#6B7280] hover:text-[#1A1C1C] dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {analysis.needsClarification && analysis.clarificationQuestion && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              Netleştirme: {analysis.clarificationQuestion}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-[#434655] dark:text-slate-400 mb-1">
                Başlık
              </label>
              <input
                type="text"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#161B22] text-xs text-[#1A1C1C] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#434655] dark:text-slate-400 mb-1">
                Kayıt Türü
              </label>
              <select
                value={editKind}
                onChange={(e) => {
                  const val = e.target.value as QuickCaptureKind;
                  setEditKind(val);
                  if (val === 'directive') setRouteToSg(true);
                }}
                className="w-full h-9 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#161B22] text-xs text-[#1A1C1C] dark:text-white"
              >
                {(Object.keys(KIND_LABELS) as QuickCaptureKind[]).map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#434655] dark:text-slate-400 mb-1">
                Kurum / Girişim
              </label>
              <select
                value={editEntity}
                onChange={(e) => setEditEntity(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#161B22] text-xs text-[#1A1C1C] dark:text-white"
              >
                {Object.entries(ENTITY_LABELS).map(([slug, label]) => (
                  <option key={slug} value={slug}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#434655] dark:text-slate-400 mb-1">
                İlgili Birim
              </label>
              <select
                value={editUnitId}
                onChange={(e) => setEditUnitId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#161B22] text-xs text-[#1A1C1C] dark:text-white"
              >
                <option value="">Seçilmedi</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#434655] dark:text-slate-400 mb-1">
                İlgili Kişi
              </label>
              <select
                value={editAssigneeId}
                onChange={(e) => setEditAssigneeId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#161B22] text-xs text-[#1A1C1C] dark:text-white"
              >
                <option value="">Atanmadı</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#434655] dark:text-slate-400 mb-1">
                Hedef Tarih
              </label>
              <input
                type="date"
                value={editDueDate}
                onChange={(e) => setEditDueDate(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#161B22] text-xs text-[#1A1C1C] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#434655] dark:text-slate-400 mb-1">
                Öncelik
              </label>
              <select
                value={editPriority}
                onChange={(e) => setEditPriority(e.target.value as any)}
                className="w-full h-9 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#161B22] text-xs text-[#1A1C1C] dark:text-white"
              >
                <option value="low">Düşük</option>
                <option value="normal">Normal</option>
                <option value="high">Yüksek</option>
                <option value="critical">Kritik</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-[#434655] dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={routeToSg}
                onChange={(e) => setRouteToSg(e.target.checked)}
                className="rounded border-slate-300"
              />
              Genel Sekreterlik Operasyon Masasına yönlendir
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAnalysis(null)}
                className="h-8 px-3 rounded-lg border border-[#E5E7EB] dark:border-slate-700 text-xs font-medium text-[#434655] dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
              >
                Vazgeç
              </button>
              <button
                type="button"
                disabled={committing || !editTitle.trim()}
                onClick={handleCommit}
                className="h-8 px-3.5 rounded-lg bg-[#004AC6] hover:bg-[#003EA6] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                {committing ? 'Kaydediliyor...' : 'Onayla ve Kaydet'}
              </button>
            </div>
          </div>
        </div>
      )}

      {recentItems.length > 0 && !analysis && (
        <div className="pt-1 border-t border-[#F0F1F3] dark:border-slate-800/80 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
            Son Hızlı Kayıtlar
          </span>
          {recentItems.map((item) => (
            <span key={item.id} className="inline-flex items-center gap-1.5 text-[#1A1C1C] dark:text-slate-200">
              <Clock className="w-3 h-3 text-[#6B7280]" />
              <span>{item.title}</span>
              <span className="text-[#6B7280]">· {KIND_LABELS[item.itemKind as QuickCaptureKind] || item.itemKind}</span>
              <button
                type="button"
                onClick={() => markItemDone(item.id)}
                aria-label={`Tamamlandı işaretle: ${item.title}`}
                className="text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                Tamamla
              </button>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
