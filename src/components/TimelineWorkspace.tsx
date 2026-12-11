import { useCallback, useEffect, useState } from 'react';
import { apiRequest, formatIstanbulDate } from '../lib/api.ts';
import type { UnitRecord } from '../domain/types.ts';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  SecondaryButton,
  StatusBadge,
  SurfaceCard,
} from './ui/CmpUi.tsx';

type CanonicalTimelineStage = 'hazirlik' | 'basvuru' | 'degerlendirme' | 'yurutme' | 'raporlama';

interface TimelineStageMeta {
  key: CanonicalTimelineStage;
  label: string;
  description: string;
}

interface TimelineItem {
  id: string;
  entityId: number;
  category: 'project' | 'task' | 'event' | 'open_call';
  title: string;
  subtitle: string;
  stage: CanonicalTimelineStage;
  statusLabel: string;
  progressPct: number;
  unitId: number | null;
  unitName: string | null;
  ownerName: string | null;
  dueDate: string | null;
  linkPath: string;
}

interface TimelineResponse {
  stages: TimelineStageMeta[];
  stageSummary: Record<CanonicalTimelineStage, number>;
  items: TimelineItem[];
  totalCount: number;
  hrPipelineSummary: { total: number; stages: Record<string, number> } | null;
}

const CATEGORY_META: Record<
  TimelineItem['category'],
  { label: string; icon: string; tone: 'blue' | 'emerald' | 'amber' | 'neutral' }
> = {
  project: { label: 'Proje', icon: 'work', tone: 'blue' },
  task: { label: 'Görev', icon: 'task_alt', tone: 'neutral' },
  event: { label: 'Etkinlik', icon: 'event', tone: 'emerald' },
  open_call: { label: 'Açık Çağrı', icon: 'how_to_vote', tone: 'amber' },
};

const HR_STAGE_LABELS: Record<string, string> = {
  received: 'Alındı',
  screening: 'Ön Değerlendirme',
  interview: 'Görüşme',
  onboarding: 'Oryantasyon',
  accepted: 'Kabul Edildi',
  archived: 'Arşiv',
};

export function TimelineWorkspace({
  units,
  onNavigatePath,
}: {
  units: UnitRecord[];
  onNavigatePath: (path: string, extra?: { taskId?: number; unitId?: number }) => void;
}) {
  const [data, setData] = useState<TimelineResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedStage, setSelectedStage] = useState<string>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedUnitId, setSelectedUnitId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');

  const loadTimeline = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (selectedUnitId) params.set('unitId', selectedUnitId);
      if (selectedCategory !== 'all') params.set('category', selectedCategory);
      if (selectedStage !== 'all') params.set('stage', selectedStage);
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      const qs = params.toString();
      const res = await apiRequest<TimelineResponse>(`/timeline${qs ? `?${qs}` : ''}`);
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'Kurumsal ilerleme zaman çizelgesi yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [selectedUnitId, selectedCategory, selectedStage, searchQuery]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadTimeline();
    }, 120);
    return () => clearTimeout(timer);
  }, [loadTimeline]);

  const activeUnits = units.filter((u) => u.isActive);
  const stages = data?.stages ?? [
    { key: 'hazirlik', label: 'Hazırlık', description: 'Planlama, kapsam ve taslak çalışmaları' },
    { key: 'basvuru', label: 'Başvuru & Çağrı', description: 'Açık çağrı, hibe ve katılımcı başvuruları' },
    { key: 'degerlendirme', label: 'Değerlendirme', description: 'Jüri, inceleme, revizyon ve onay süreçleri' },
    { key: 'yurutme', label: 'Yürütme', description: 'Aktif prodüksiyon, görev ve etkinlik icrası' },
    { key: 'raporlama', label: 'Raporlama', description: 'Kapanış, sonuç ve etki dokümantasyonu' },
  ];

  const items = data?.items ?? [];
  const totalCount = data?.totalCount ?? 0;

  return (
    <div className="space-y-6 cmp-page-enter">
      <PageHeader
        eyebrow="KURUMSAL İLERLEME · BİRLEŞİK SÜREÇ AKIŞI"
        title="Kurumsal Süreç Zaman Çizelgesi"
        subtitle="Yetkiniz kapsamındaki projeler, görevler, etkinlikler ve açık çağrılar tek bir 5 aşamalı süreç hattında takip edilir."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SecondaryButton onClick={() => onNavigatePath('/tasks')}>
              <span className="material-symbols-outlined text-[16px]">task_alt</span>
              <span>Görev Panosu</span>
            </SecondaryButton>
            <SecondaryButton onClick={() => onNavigatePath('/calendar')}>
              <span className="material-symbols-outlined text-[16px]">calendar_month</span>
              <span>Kurumsal Takvim</span>
            </SecondaryButton>
          </div>
        }
      />

      {/* Horizontal 5-Stage Canonical Progress Rail */}
      <SurfaceCard className="p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-sm font-bold text-[#1A1C1C] dark:text-white">5 Aşamalı Kurumsal Süreç Hattı</h2>
            <p className="text-xs text-[#4A4E5A] dark:text-slate-400">
              Aşamalara tıklayarak süreç kayıtlarını filtreleyebilirsiniz ({totalCount} toplam kayıt).
            </p>
          </div>
          {selectedStage !== 'all' && (
            <button
              type="button"
              onClick={() => setSelectedStage('all')}
              className="text-xs font-semibold text-[#004AC6] dark:text-blue-400 hover:underline cursor-pointer"
            >
              Tüm Aşamaları Göster
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {stages.map((st, idx) => {
            const count = data?.stageSummary?.[st.key] ?? 0;
            const active = selectedStage === st.key;
            return (
              <button
                key={st.key}
                type="button"
                onClick={() => setSelectedStage((prev) => (prev === st.key ? 'all' : st.key))}
                className={`text-left p-3.5 rounded-2xl border transition-colors cursor-pointer ${
                  active
                    ? 'border-[#004AC6]/50 bg-[#004AC6]/[0.06] dark:bg-blue-500/15 ring-1 ring-[#004AC6]/25'
                    : 'border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC]/60 dark:bg-slate-900/50 hover:bg-[#F1F5F9]/60 dark:hover:bg-slate-800/70'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#004AC6] dark:text-blue-400">
                    0{idx + 1} · {st.label}
                  </span>
                  <span className="font-mono text-base font-bold tabular-nums text-[#1A1C1C] dark:text-white">
                    {count}
                  </span>
                </div>
                <p className="text-[11px] text-[#4A4E5A] dark:text-slate-400 mt-1.5 leading-snug line-clamp-2">
                  {st.description}
                </p>
              </button>
            );
          })}
        </div>
      </SurfaceCard>

      {/* Non-PII Aggregate HR Pipeline Summary (only visible when backend returns hrPipelineSummary) */}
      {data?.hrPipelineSummary && (
        <SurfaceCard className="p-4 sm:p-5 bg-[#F8FAFC]/50 dark:bg-[#161B22]">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[18px] text-[#004AC6] dark:text-blue-400">
                analytics
              </span>
              <h2 className="text-sm font-bold text-[#1A1C1C] dark:text-white">
                İK Başvuru Akışı (Anonim Aşama Özeti)
              </h2>
            </div>
            <span className="font-mono text-xs text-[#4A4E5A] dark:text-slate-400 tabular-nums">
              Toplam {data.hrPipelineSummary.total} kayıt
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {Object.entries(HR_STAGE_LABELS).map(([stageKey, label]) => (
              <div
                key={stageKey}
                className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 text-xs flex items-center gap-2"
              >
                <span className="text-[#4A4E5A] dark:text-slate-400">{label}</span>
                <span className="font-mono font-bold tabular-nums text-[#1A1C1C] dark:text-white">
                  {data.hrPipelineSummary?.stages[stageKey] ?? 0}
                </span>
              </div>
            ))}
          </div>
        </SurfaceCard>
      )}

      {/* Filter Bar */}
      <SurfaceCard className="p-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="inline-flex flex-wrap border border-[#E2E8F0] dark:border-slate-800 rounded-xl overflow-hidden bg-[#F8FAFC]/60 dark:bg-slate-900">
            {[
              { id: 'all', label: 'Tümü' },
              { id: 'project', label: 'Projeler' },
              { id: 'task', label: 'Görevler' },
              { id: 'event', label: 'Etkinlikler' },
              { id: 'open_call', label: 'Açık Çağrılar' },
            ].map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                  selectedCategory === cat.id
                    ? 'bg-[#004AC6] text-white'
                    : 'text-[#4A4E5A] dark:text-slate-300 hover:bg-[#F1F5F9]/70 dark:hover:bg-slate-800'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Koordinatörlük filtresi"
              value={selectedUnitId}
              onChange={(e) => setSelectedUnitId(e.target.value)}
              className="h-9 px-3 rounded-xl bg-[#F8FAFC] dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 text-xs text-[#1A1C1C] dark:text-white focus:outline-none focus:border-[#004AC6]"
            >
              <option value="">Tüm Yetkili Birimler</option>
              {activeUnits.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>

            <div className="relative flex-1 sm:flex-initial">
              <span className="material-symbols-outlined text-[16px] text-slate-400 absolute left-3 top-1/2 -translate-y-1/2">
                search
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Süreç, başlık veya sorumlu ara..."
                className="h-9 pl-9 pr-3 w-full sm:w-56 rounded-xl bg-[#F8FAFC] dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 text-xs text-[#1A1C1C] dark:text-white focus:outline-none focus:border-[#004AC6]"
              />
            </div>
          </div>
        </div>
      </SurfaceCard>

      {/* Content */}
      {error && <ErrorState message={error} onRetry={() => void loadTimeline()} />}

      {loading && !data ? (
        <LoadingState rows={4} />
      ) : items.length === 0 ? (
        <EmptyState
          icon="timeline"
          title="Eşleşen süreç kaydı bulunmuyor"
          description="Filtreleri genişletebilir veya ilgili modülden yeni bir kayıt oluşturabilirsiniz."
          action={
            (selectedStage !== 'all' || selectedCategory !== 'all' || selectedUnitId || searchQuery) && (
              <SecondaryButton
                onClick={() => {
                  setSelectedStage('all');
                  setSelectedCategory('all');
                  setSelectedUnitId('');
                  setSearchQuery('');
                }}
              >
                Filtreleri Temizle
              </SecondaryButton>
            )
          }
        />
      ) : (
        <SurfaceCard padded={false} className="overflow-hidden divide-y divide-[#E2E8F0] dark:divide-slate-800">
          {items.map((item) => {
            const catMeta = CATEGORY_META[item.category];
            const stageObj = stages.find((s) => s.key === item.stage);
            return (
              <div
                key={item.id}
                className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[#F8FAFC]/55 dark:hover:bg-slate-900/40 transition-colors"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge tone={catMeta.tone} label={catMeta.label} />
                    <span className="font-mono text-[11px] font-semibold text-[#004AC6] dark:text-blue-400">
                      {stageObj?.label || item.stage} · {item.statusLabel}
                    </span>
                    {item.unitName && (
                      <span className="text-[11px] text-[#4A4E5A] dark:text-slate-400">
                        · {item.unitName.replace(' Koordinatörlüğü', '')}
                      </span>
                    )}
                  </div>

                  <p className="text-sm font-bold text-[#1A1C1C] dark:text-white leading-snug">{item.title}</p>

                  <p className="text-xs text-[#4A4E5A] dark:text-slate-400">
                    {item.subtitle}
                    {item.ownerName ? ` · Sorumlu: ${item.ownerName}` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap sm:flex-nowrap items-center gap-4 shrink-0">
                  <div className="w-32 space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#4A4E5A] dark:text-slate-400">
                      <span>İlerleme</span>
                      <span className="font-semibold text-[#1A1C1C] dark:text-white">%{item.progressPct}</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#F1F5F9] dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#004AC6] transition-all"
                        style={{ width: `${Math.min(100, Math.max(4, item.progressPct))}%` }}
                      />
                    </div>
                  </div>

                  <div className="w-24 text-right font-mono text-xs tabular-nums text-[#4A4E5A] dark:text-slate-400">
                    {item.dueDate ? formatIstanbulDate(item.dueDate) : 'Tarihsiz'}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      onNavigatePath(
                        item.linkPath,
                        item.category === 'task' ? { taskId: item.entityId } : undefined,
                      )
                    }
                    className="h-8 px-3 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-[#F1F5F9]/70 dark:hover:bg-slate-800 text-xs font-semibold text-[#1A1C1C] dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>Aç</span>
                    <span className="material-symbols-outlined text-[15px]">arrow_forward</span>
                  </button>
                </div>
              </div>
            );
          })}
        </SurfaceCard>
      )}
    </div>
  );
}
