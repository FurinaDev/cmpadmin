import React, { useEffect, useState } from 'react';
import {
  FileSignature,
  Wallet,
  Award,
  Clapperboard,
  Film,
  HeartHandshake,
  Target,
  ShieldAlert,
  LifeBuoy,
  LayoutTemplate,
  Plus,
  Download,
  RefreshCw,
  CheckCircle2,
  SlidersHorizontal,
  Bookmark,
  Trash2,
  Pencil,
  X,
} from 'lucide-react';
import { apiFetch, getStoredToken } from '../lib/api.ts';
import type { UserSummary } from '../domain/types.ts';

export type EnterpriseSection =
  | 'contracts'
  | 'budget'
  | 'open_calls'
  | 'production_lifecycle'
  | 'media_archive'
  | 'volunteers'
  | 'strategy'
  | 'risks'
  | 'helpdesk'
  | 'templates';

const PRODUCTION_STAGES = [
  '1. Kavram & Sanatsal Öneri',
  '2. Repertuvar & Eser Seçimi',
  '3. Bütçe & Fon Onayı',
  '4. Telif & Besteci Sözleşmeleri',
  '5. Nota, Parti & Braille Hazırlığı',
  '6. Sanatçı & Topluluk Planlaması',
  '7. Mekan & Teknik Keşif',
  '8. Prova Takvimi & Akış',
  '9. Erişilebilirlik Kontrolü',
  '10. İletişim & Davetiye Yayını',
  '11. Genel Prova & Ses/Işık',
  '12. Konser / Etkinlik İcrası',
  '13. Arşiv, Değerlendirme & Raporlama',
];

const SECTION_META: Record<
  EnterpriseSection,
  { eyebrow: string; title: string; subtitle: string; icon: React.ComponentType<{ className?: string }> }
> = {
  contracts: {
    eyebrow: 'Sözleşme & Hukuk',
    title: 'Sözleşme ve Protokol Yönetimi',
    subtitle: 'Sanatçı, mekan, kurum içi protokol ve telif sözleşmelerinin yaşam döngüsü ve yenileme takibi.',
    icon: FileSignature,
  },
  budget: {
    eyebrow: 'Finansal Yönetişim',
    title: 'Bütçe, Ödenek ve Harcama Takibi',
    subtitle: 'Proje ve birim bazlı planlanan/gerçekleşen bütçe kalemleri ve onay süreçleri.',
    icon: Wallet,
  },
  open_calls: {
    eyebrow: 'Açık Çağrı & Jüri',
    title: 'Açık Çağrılar ve Kör Jüri Değerlendirmesi',
    subtitle: 'Besteci/sanatçı başvurularının anonim değerlendirme kodlarıyla şeffaf puanlanması.',
    icon: Award,
  },
  production_lifecycle: {
    eyebrow: '13 Aşamalı Sanatsal Üretim',
    title: 'Konser ve Prodüksiyon Yaşam Döngüsü',
    subtitle: 'Kavramdan arşive kadar 13 kurumsal aşamada uçtan uca üretim takibi.',
    icon: Clapperboard,
  },
  media_archive: {
    eyebrow: 'Kurumsal Bellek',
    title: 'Medya, Kayıt ve Program Arşivi',
    subtitle: 'Konser ses/video kayıtları, fotoğraf setleri, program kitapçıkları ve kullanım hakları.',
    icon: Film,
  },
  volunteers: {
    eyebrow: 'Topluluk & Saha',
    title: 'Gönüllü ve Saha Görevlendirme',
    subtitle: 'Etkinlik vardiyaları, görev tanımları ve katılım onay kayıtları.',
    icon: HeartHandshake,
  },
  strategy: {
    eyebrow: 'Stratejik Planlama',
    title: 'Stratejik Hedefler & Dönem Takibi',
    subtitle: 'Kurumsal amaçlar, ölçülebilir anahtar sonuçlar ve ilerleme yüzdeleri.',
    icon: Target,
  },
  risks: {
    eyebrow: 'Kurumsal Risk Yönetimi',
    title: 'Risk Kayıt Defteri ve Önlem Planları',
    subtitle: 'Operasyonel, finansal, hukuki ve mekan risklerinin etki/olasılık analizi.',
    icon: ShieldAlert,
  },
  helpdesk: {
    eyebrow: 'İç Destek',
    title: 'Kurumsal Destek Masası (Helpdesk)',
    subtitle: 'BT, teknik ekipman, erişilebilirlik, nota baskı ve idari talep kayıtları.',
    icon: LifeBuoy,
  },
  templates: {
    eyebrow: 'Ortak Altyapı',
    title: 'Şablonlar, Özel Alanlar, Kayıtlı Görünümler & Dışa Aktarım',
    subtitle: 'Kurumsal şablon kütüphanesi, özel veri alanları ve denetimli CSV/JSON dışa aktarım merkezi.',
    icon: LayoutTemplate,
  },
};

const ENDPOINT_MAP: Record<EnterpriseSection, string> = {
  contracts: '/enterprise/contracts',
  budget: '/enterprise/budget',
  open_calls: '/enterprise/open-calls',
  production_lifecycle: '/enterprise/productions',
  media_archive: '/enterprise/media-archive',
  volunteers: '/enterprise/volunteers',
  strategy: '/enterprise/strategy',
  risks: '/enterprise/risks',
  helpdesk: '/enterprise/helpdesk',
  templates: '/common/templates',
};

const STATUS_TR: Record<string, string> = {
  draft: 'Taslak',
  active: 'Aktif',
  in_review: 'İncelemede',
  signed: 'İmzalandı',
  expired: 'Süresi Doldu',
  planned: 'Planlandı',
  approved: 'Onaylandı',
  paid: 'Ödendi',
  open: 'Açık',
  in_progress: 'İşlemde',
  resolved: 'Çözüldü',
  closed: 'Kapatıldı',
  mitigated: 'Azaltıldı',
  submitted: 'Gönderildi',
  blind_review: 'Kör İnceleme',
  shortlisted: 'Ön Eleme',
  selected: 'Seçildi',
  declined: 'Uygun Görülmedi',
  assigned: 'Atandı',
  confirmed: 'Onaylandı',
  completed: 'Tamamlandı',
  low: 'Düşük',
  medium: 'Orta',
  high: 'Yüksek',
  critical: 'Kritik',
  normal: 'Normal',
};

export function EnterpriseModulesWorkspace({
  section,
  users = [],
}: {
  section: EnterpriseSection;
  users?: UserSummary[];
}) {
  const meta = SECTION_META[section];
  const Icon = meta.icon;

  const [items, setItems] = useState<any[]>([]);
  const [openCallsList, setOpenCallsList] = useState<any[]>([]);
  const [customFields, setCustomFields] = useState<any[]>([]);
  const [savedViews, setSavedViews] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Domain creation state
  const [title, setTitle] = useState('');
  const [secondary, setSecondary] = useState('');
  const [tertiary, setTertiary] = useState('');
  const [amount, setAmount] = useState('');
  const [actualAmount, setActualAmount] = useState('');
  const [entryType, setEntryType] = useState<'expense' | 'income'>('expense');
  const [status, setStatus] = useState('active');
  const [dateField, setDateField] = useState('');
  const [stageIndex, setStageIndex] = useState(1);
  const [saving, setSaving] = useState(false);

  // Inline edit state
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editStatus, setEditStatus] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editAssignedTo, setEditAssignedTo] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);

  // Common infrastructure extras (templates section)
  const [cfEntity, setCfEntity] = useState('task');
  const [cfLabel, setCfLabel] = useState('');
  const [cfType, setCfType] = useState('text');
  const [svName, setSvName] = useState('');
  const [svModule, setSvModule] = useState('tasks');
  const [exportEntity, setExportEntity] = useState('tasks');
  const [exportFormat, setExportFormat] = useState<'csv' | 'json'>('csv');

  const loadData = async (): Promise<any[]> => {
    setLoading(true);
    setError(null);
    try {
      if (section === 'templates') {
        const [tpl, cf, sv] = await Promise.all([
          apiFetch<{ templates: any[] }>('/common/templates'),
          apiFetch<{ fields: any[] }>('/common/custom-fields'),
          apiFetch<{ views: any[] }>('/common/saved-views'),
        ]);
        const list = tpl.templates || [];
        setItems(list);
        setCustomFields(cf.fields || []);
        setSavedViews(sv.views || []);
        return list;
      }
      const res = await apiFetch<any>(ENDPOINT_MAP[section]);
      if (section === 'open_calls') {
        setOpenCallsList(Array.isArray(res.openCalls) ? res.openCalls : Array.isArray(res.calls) ? res.calls : []);
      } else {
        setOpenCallsList([]);
      }
      const list =
        res.items ||
        res.contracts ||
        res.entries ||
        res.submissions ||
        res.productions ||
        res.volunteers ||
        res.goals ||
        res.risks ||
        res.tickets ||
        [];
      const normalized = Array.isArray(list) ? list : [];
      setItems(normalized);
      return normalized;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Modül verileri yüklenemedi.');
      return [];
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setTitle('');
    setSecondary('');
    setTertiary('');
    setAmount('');
    setActualAmount('');
    setDateField('');
    setEditingId(null);
    setNotice(null);
    setError(null);
    setStatus(section === 'contracts' ? 'draft' : section === 'risks' ? 'medium' : 'active');
    void loadData();
  }, [section]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      let payload: Record<string, unknown> = { title: title.trim() };
      if (section === 'contracts') {
        payload = {
          title: title.trim(),
          counterparty: secondary.trim() || 'Belirtilmedi',
          contractType: tertiary.trim() || 'sanatci_sozlesmesi',
          status: status || 'draft',
          valueTry: amount ? Number(amount) : null,
          endDate: dateField || null,
        };
      } else if (section === 'budget') {
        payload = {
          title: title.trim(),
          category: secondary.trim() || 'prodüksiyon',
          entryType,
          plannedAmount: Number(amount) || 0,
          actualAmount: Number(actualAmount) || 0,
          currency: 'TRY',
          fiscalYear: new Date().getFullYear(),
          notes: tertiary.trim() || '',
        };
      } else if (section === 'open_calls') {
        payload = {
          title: title.trim(),
          summary: secondary.trim(),
          category: 'composer_call',
          deadline: dateField || '',
          status: 'open',
        };
      } else if (section === 'production_lifecycle') {
        payload = {
          title: title.trim(),
          season: secondary.trim() || '2026-2027',
          stageIndex,
          stageName: PRODUCTION_STAGES[stageIndex - 1] || PRODUCTION_STAGES[0],
          targetDate: dateField || null,
          notes: tertiary.trim() || '',
        };
      } else if (section === 'media_archive') {
        payload = {
          title: title.trim(),
          mediaType: secondary.trim() || 'audio',
          rightsStatus: tertiary.trim() || 'kurum_ici',
          eventDate: dateField || null,
          archiveUrl: amount.trim() || '',
        };
      } else if (section === 'volunteers') {
        payload = {
          shiftTitle: title.trim(),
          volunteerName: secondary.trim() || 'Atanmadı',
          roleName: tertiary.trim() || 'Sahne / Karşılama',
          shiftDate: dateField || null,
        };
      } else if (section === 'strategy') {
        payload = {
          title: title.trim(),
          period: secondary.trim() || '2026',
          targetMetric: tertiary.trim() || '',
          progressPercent: Math.max(0, Math.min(100, Number(amount) || 0)),
        };
      } else if (section === 'risks') {
        payload = {
          title: title.trim(),
          category: secondary.trim() || 'operasyonel',
          mitigationPlan: tertiary.trim() || '',
          severity: ['low', 'medium', 'high', 'critical'].includes(status) ? status : 'medium',
        };
      } else if (section === 'helpdesk') {
        payload = {
          subject: title.trim(),
          category: secondary.trim() || 'teknik',
          description: tertiary.trim() || '',
          priority: ['low', 'normal', 'high', 'critical'].includes(status) ? status : 'normal',
        };
      } else if (section === 'templates') {
        payload = {
          name: title.trim(),
          category: secondary.trim() || 'kurumsal',
          contentJson: JSON.stringify({ description: tertiary.trim() }),
        };
      }

      const created = await apiFetch<any>(ENDPOINT_MAP[section], {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (!created || (created.error && !created.id && !created.item && !created.template)) {
        throw new Error(created?.error || 'Sunucu kayıt doğrulaması başarısız.');
      }

      // Reload & verify from backend before displaying success notice
      await loadData();
      setTitle('');
      setSecondary('');
      setTertiary('');
      setAmount('');
      setActualAmount('');
      setDateField('');
      setNotice('Kayıt veritabanına işlendi ve doğrulandı.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kayıt oluşturulamadı.');
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (item: any) => {
    setEditingId(item.id);
    setEditTitle(
      item.title ||
        item.subject ||
        item.work_title ||
        item.call_title ||
        item.callTitle ||
        item.shift_title ||
        item.shiftTitle ||
        item.name ||
        '',
    );
    setEditStatus(item.status || item.severity || (section === 'open_calls' ? 'submitted' : 'active'));
    setEditAssignedTo(item.assigned_to ? String(item.assigned_to) : '');
    setEditAmount(
      String(
        item.value_try ??
          item.valueTry ??
          item.planned_amount ??
          item.plannedAmount ??
          item.progress_percent ??
          item.progressPercent ??
          '',
      ),
    );
    setEditNotes(item.decision_notes || item.notes || item.mitigation_plan || item.description || item.rights_status || '');
  };

  const handleSaveEdit = async (item: any) => {
    setBusyId(item.id);
    setError(null);
    setNotice(null);
    try {
      if (section === 'open_calls') {
        await apiFetch(`/artist-portal/open-calls/${item.open_call_id}/submissions/${item.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: editStatus,
            assignedTo: editAssignedTo ? Number(editAssignedTo) : null,
            decisionNotes: editNotes,
          }),
        });
        await loadData();
        setEditingId(null);
        setNotice('Başvuru değerlendirme ataması ve karar notu kaydedildi.');
        return;
      }

      const body: Record<string, unknown> = {};
      if (section === 'contracts') {
        body.title = editTitle.trim();
        body.status = editStatus;
        if (editAmount !== '') body.valueTry = Number(editAmount);
        body.notes = editNotes;
      } else if (section === 'budget') {
        body.title = editTitle.trim();
        body.status = editStatus;
        if (editAmount !== '') body.plannedAmount = Number(editAmount);
        body.notes = editNotes;
      } else if (section === 'strategy') {
        body.title = editTitle.trim();
        body.status = editStatus;
        if (editAmount !== '') body.progressPercent = Math.max(0, Math.min(100, Number(editAmount)));
      } else if (section === 'risks') {
        body.title = editTitle.trim();
        body.status = editStatus;
        body.mitigationPlan = editNotes;
      } else if (section === 'helpdesk') {
        body.subject = editTitle.trim();
        body.status = editStatus;
        body.description = editNotes;
      } else if (section === 'media_archive') {
        body.title = editTitle.trim();
        body.rightsStatus = editNotes || item.rights_status;
      } else if (section === 'volunteers') {
        body.shiftTitle = editTitle.trim();
        body.status = editStatus;
      } else if (section === 'production_lifecycle') {
        body.title = editTitle.trim();
        body.status = editStatus;
        body.notes = editNotes;
      } else if (section === 'templates') {
        body.name = editTitle.trim();
        body.contentJson = JSON.stringify({ description: editNotes });
      }

      await apiFetch(`${ENDPOINT_MAP[section]}/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      await loadData();
      setEditingId(null);
      setNotice('Kayıt güncellendi ve doğrulandı.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kayıt güncellenemedi.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: number) => {
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`${ENDPOINT_MAP[section]}/${id}`, { method: 'DELETE' });
      await loadData();
      setNotice('Kayıt kalıcı olarak silindi.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kayıt silinemedi.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAdvanceProduction = async (item: any) => {
    const nextStage = Math.min(13, (Number(item.stageIndex || item.stage_index) || 1) + 1);
    setBusyId(item.id);
    try {
      await apiFetch(`/enterprise/productions/${item.id}/stage`, {
        method: 'PATCH',
        body: JSON.stringify({
          stageIndex: nextStage,
          stageName: PRODUCTION_STAGES[nextStage - 1],
        }),
      });
      await loadData();
      setNotice(`Prodüksiyon ${nextStage}. aşamaya ilerletildi.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Aşama güncellenemedi.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateCustomField = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cfLabel.trim()) return;
    setError(null);
    try {
      await apiFetch('/common/custom-fields', {
        method: 'POST',
        body: JSON.stringify({
          entityType: cfEntity,
          fieldKey: cfLabel
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_'),
          label: cfLabel.trim(),
          fieldType: cfType,
        }),
      });
      setCfLabel('');
      await loadData();
      setNotice('Özel alan eklendi ve doğrulandı.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Özel alan eklenemedi.');
    }
  };

  const handleDeleteCustomField = async (id: number) => {
    try {
      await apiFetch(`/common/custom-fields/${id}`, { method: 'DELETE' });
      await loadData();
      setNotice('Özel alan silindi.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Özel alan silinemedi.');
    }
  };

  const handleCreateSavedView = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!svName.trim()) return;
    setError(null);
    try {
      await apiFetch('/common/saved-views', {
        method: 'POST',
        body: JSON.stringify({
          moduleKey: svModule,
          name: svName.trim(),
          filterConfigJson: JSON.stringify({ sortBy: 'updated_at' }),
        }),
      });
      setSvName('');
      await loadData();
      setNotice('Kayıtlı görünüm eklendi ve doğrulandı.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kayıtlı görünüm eklenemedi.');
    }
  };

  const handleDeleteSavedView = async (id: number) => {
    try {
      await apiFetch(`/common/saved-views/${id}`, { method: 'DELETE' });
      await loadData();
      setNotice('Kayıtlı görünüm silindi.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kayıtlı görünüm silinemedi.');
    }
  };

  const handleAuditedExport = async () => {
    setError(null);
    setNotice(null);
    try {
      const headers: Record<string, string> = { 'X-Requested-With': 'XMLHttpRequest' };
      const token = getStoredToken();
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(
        `/api/common/export?entity=${encodeURIComponent(exportEntity)}&format=${exportFormat}`,
        { credentials: 'include', headers },
      );
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || 'Dışa aktarım başarısız.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cmp-${exportEntity}.${exportFormat}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice(`Denetimli ${exportFormat.toUpperCase()} dışa aktarımı indirildi ve denetim kaydına işlendi.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dışa aktarım sırasında hata oluştu.');
    }
  };

  const inputClass =
    'text-xs bg-[#F8FAFC] dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-xl px-3 py-2.5 text-[#1A1C1C] dark:text-slate-100 focus:outline-none focus:border-[#004AC6]';

  return (
    <div className="space-y-6 cmp-enter">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-[#E2E8F0] dark:border-slate-800">
        <div>
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#004AC6] dark:text-blue-400">
            {meta.eyebrow}
          </p>
          <h1 className="text-2xl font-bold text-[#1A1C1C] dark:text-white mt-1 flex items-center gap-2.5">
            <Icon className="w-6 h-6 text-[#004AC6] dark:text-blue-400 shrink-0" />
            <span>{meta.title}</span>
          </h1>
          <p className="text-sm text-[#434655] dark:text-slate-400 mt-1">{meta.subtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          className="self-start inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-200 hover:bg-[#F1F5F9] dark:hover:bg-slate-800 cursor-pointer shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Yenile
        </button>
      </div>

      {error && (
        <div role="alert" className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300 text-sm px-4 py-3 rounded-xl">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300 text-sm px-4 py-3 rounded-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Domain-Specific Inline Creation Form */}
      <form
        onSubmit={handleCreate}
        className="bg-white dark:bg-[#161B22] border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3"
      >
        <h2 className="text-sm font-bold text-[#1A1C1C] dark:text-white">
          {section === 'open_calls' ? 'Yeni Açık Çağrı Oluştur' : 'Yeni Kayıt Ekle'}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={
              section === 'helpdesk'
                ? 'Talep konusu...'
                : section === 'volunteers'
                  ? 'Vardiya / Etkinlik adı...'
                  : section === 'templates'
                    ? 'Şablon adı...'
                    : section === 'open_calls'
                      ? 'Açık çağrı başlığı...'
                      : 'Kayıt başlığı...'
            }
            className={inputClass}
          />

          <input
            type="text"
            value={secondary}
            onChange={(e) => setSecondary(e.target.value)}
            placeholder={
              section === 'contracts'
                ? 'Karşı taraf / Kurum...'
                : section === 'budget'
                  ? 'Bütçe kalemi kategorisi...'
                  : section === 'production_lifecycle'
                    ? 'Sezon (örn. 2026-2027)...'
                    : section === 'volunteers'
                      ? 'Gönüllü adı...'
                      : section === 'strategy'
                        ? 'Dönem (örn. 2026 Q3)...'
                        : section === 'media_archive'
                          ? 'Tür (audio / video / photo / booklet)...'
                          : section === 'open_calls'
                            ? 'Çağrı kapsamı / özeti...'
                            : 'Kategori / Detay...'
            }
            className={inputClass}
          />

          {section === 'production_lifecycle' ? (
            <select
              value={stageIndex}
              onChange={(e) => setStageIndex(Number(e.target.value))}
              className={inputClass}
            >
              {PRODUCTION_STAGES.map((st, idx) => (
                <option key={st} value={idx + 1}>
                  {st}
                </option>
              ))}
            </select>
          ) : section === 'budget' ? (
            <div className="grid grid-cols-2 gap-2">
              <select
                value={entryType}
                onChange={(e) => setEntryType(e.target.value as 'expense' | 'income')}
                className={inputClass}
              >
                <option value="expense">Gider</option>
                <option value="income">Gelir</option>
              </select>
              <input
                type="number"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="Planlanan (TRY)"
                className={inputClass}
              />
            </div>
          ) : section === 'contracts' || section === 'strategy' ? (
            <input
              type="number"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder={section === 'strategy' ? 'İlerleme (%)' : 'Tutar (TRY)'}
              className={inputClass}
            />
          ) : section === 'media_archive' ? (
            <input
              type="url"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Arşiv bağlantısı (https://...)"
              className={inputClass}
            />
          ) : (
            <input
              type="text"
              value={tertiary}
              onChange={(e) => setTertiary(e.target.value)}
              placeholder={
                section === 'risks'
                  ? 'Önlem / azaltma planı...'
                  : section === 'helpdesk'
                    ? 'Talep açıklaması...'
                    : 'Not / Alt kategori...'
              }
              className={inputClass}
            />
          )}

          <div className="flex items-center gap-2">
            {(section === 'risks' || section === 'helpdesk' || section === 'contracts') && (
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className={inputClass}
              >
                {section === 'contracts' ? (
                  <>
                    <option value="draft">Taslak</option>
                    <option value="in_review">İncelemede</option>
                    <option value="active">Aktif</option>
                    <option value="signed">İmzalandı</option>
                  </>
                ) : (
                  <>
                    <option value="low">Düşük</option>
                    <option value={section === 'risks' ? 'medium' : 'normal'}>
                      {section === 'risks' ? 'Orta' : 'Normal'}
                    </option>
                    <option value="high">Yüksek</option>
                    <option value="critical">Kritik</option>
                  </>
                )}
              </select>
            )}
            {(section === 'volunteers' ||
              section === 'production_lifecycle' ||
              section === 'media_archive' ||
              section === 'open_calls') && (
              <input
                type="date"
                aria-label="Tarih / Son Başvuru"
                value={dateField}
                onChange={(e) => setDateField(e.target.value)}
                className={`${inputClass} font-mono w-36`}
              />
            )}
            <button
              type="submit"
              disabled={saving || !title.trim()}
              className="flex-1 inline-flex items-center justify-center gap-1.5 text-xs font-semibold bg-[#004AC6] text-white px-4 py-2.5 rounded-xl hover:bg-[#003DA5] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {saving ? 'Kaydediliyor...' : 'Kaydet'}
            </button>
          </div>
        </div>
      </form>

      {section === 'open_calls' && openCallsList.length > 0 && (
        <div className="bg-white dark:bg-[#161B22] border border-[#E2E8F0] dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-5 py-3 border-b border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-900/60 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#434655] dark:text-slate-400">
              Yayındaki Açık Çağrılar ({openCallsList.length})
            </span>
          </div>
          <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
            {openCallsList.map((call) => (
              <div key={call.id} className="p-4 sm:px-5 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white">{call.title}</p>
                  <p className="text-xs text-[#434655] dark:text-slate-400 mt-0.5">
                    {call.category} · {call.deadline ? `Son tarih: ${call.deadline}` : 'Tarih belirtilmedi'} ·{' '}
                    {call.submission_count ?? 0} başvuru
                  </p>
                  {call.summary && <p className="text-xs text-[#434655] dark:text-slate-400 mt-1">{call.summary}</p>}
                </div>
                <button
                  type="button"
                  disabled={busyId === call.id}
                  aria-label={`${call.title} açık çağrısını sil`}
                  onClick={() => void handleDelete(call.id)}
                  className="p-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Records List with Edit & Delete */}
      <div className="bg-white dark:bg-[#161B22] border border-[#E2E8F0] dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between bg-[#F8FAFC] dark:bg-slate-900/60">
          <span className="text-xs font-semibold uppercase tracking-wider text-[#434655] dark:text-slate-400">
            {section === 'open_calls' ? `Kör Jüri Başvuruları (${items.length})` : `Kayıtlı Öğeler (${items.length})`}
          </span>
        </div>
        {loading ? (
          <div className="p-8 text-center text-sm text-[#434655] dark:text-slate-400">Veriler yükleniyor...</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#434655] dark:text-slate-400">
            {section === 'open_calls'
              ? 'Açık çağrılara henüz başvuru gönderilmemiş.'
              : 'Bu modülde henüz kayıt bulunmuyor. Yukarıdaki formdan gerçek kurumsal kayıt oluşturabilirsiniz.'}
          </div>
        ) : (
          <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
            {items.map((item) => {
              const displayTitle =
                item.title ||
                item.subject ||
                item.work_title ||
                item.call_title ||
                item.callTitle ||
                item.shift_title ||
                item.shiftTitle ||
                item.name ||
                `#${item.id}`;
              const displaySub =
                item.counterparty ||
                item.category ||
                item.season ||
                item.volunteer_name ||
                item.volunteerName ||
                item.period ||
                item.instrumentation ||
                item.media_type ||
                '';
              const stageNum = Number(item.stageIndex || item.stage_index || 0);
              const isEditing = editingId === item.id;

              return (
                <div
                  key={item.id}
                  className="p-4 sm:px-5 flex flex-col gap-3 hover:bg-[#F8FAFC] dark:hover:bg-slate-900/40 transition-colors"
                >
                  {isEditing ? (
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-center">
                      {section === 'open_calls' ? (
                        <select
                          aria-label="Değerlendirici ataması"
                          value={editAssignedTo}
                          onChange={(e) => setEditAssignedTo(e.target.value)}
                          className={inputClass}
                        >
                          <option value="">Değerlendirici Atanmadı</option>
                          {users.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.fullName}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className={inputClass}
                        />
                      )}
                      <select
                        value={editStatus}
                        onChange={(e) => setEditStatus(e.target.value)}
                        className={inputClass}
                      >
                        {section === 'open_calls' ? (
                          <>
                            <option value="submitted">Gönderildi</option>
                            <option value="blind_review">Kör İnceleme</option>
                            <option value="shortlisted">Ön Eleme</option>
                            <option value="selected">Seçildi</option>
                            <option value="declined">Uygun Görülmedi</option>
                          </>
                        ) : (
                          <>
                            <option value="draft">Taslak</option>
                            <option value="active">Aktif</option>
                            <option value="in_progress">İşlemde</option>
                            <option value="approved">Onaylandı</option>
                            <option value="completed">Tamamlandı</option>
                            <option value="resolved">Çözüldü</option>
                            <option value="closed">Kapatıldı</option>
                          </>
                        )}
                      </select>
                      <input
                        type="text"
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value)}
                        placeholder={section === 'open_calls' ? 'Karar / Jüri notu...' : 'Not / açıklama...'}
                        className={inputClass}
                      />
                      <div className="flex items-center gap-2 justify-end">
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => void handleSaveEdit(item)}
                          className="px-3 py-2 rounded-xl bg-[#004AC6] text-white text-xs font-semibold cursor-pointer"
                        >
                          Kaydet
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="p-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 text-[#434655] cursor-pointer"
                          aria-label="Düzenlemeyi iptal et"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-[#1A1C1C] dark:text-white">{displayTitle}</span>
                          {item.status && (
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#F1F5F9] dark:bg-slate-800 text-[#434655] dark:text-slate-300">
                              {STATUS_TR[item.status] || item.status}
                            </span>
                          )}
                          {item.severity && (
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                              {STATUS_TR[item.severity] || item.severity}
                            </span>
                          )}
                          {(item.blind_code || item.anonymous_code) && (
                            <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/50 text-[#004AC6] dark:text-blue-300">
                              Kör Kod: {item.blind_code || item.anonymous_code}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#434655] dark:text-slate-400 tabular-nums">
                          {displaySub}
                          {item.assigned_name ? ` · Sorumlu: ${item.assigned_name}` : ''}
                          {item.avg_score ? ` · Ort. Puan: ${item.avg_score} (${item.eval_count ?? 0} jüri)` : ''}
                          {item.planned_amount !== undefined && item.planned_amount !== null
                            ? ` · Planlanan: ${Number(item.planned_amount).toLocaleString('tr-TR')} TRY`
                            : ''}
                          {item.value_try !== undefined && item.value_try !== null
                            ? ` · Tutar: ${Number(item.value_try).toLocaleString('tr-TR')} TRY`
                            : ''}
                          {item.progress_percent !== undefined && item.progress_percent !== null
                            ? ` · İlerleme: %${item.progress_percent}`
                            : ''}
                          {item.rights_status ? ` · Haklar: ${item.rights_status}` : ''}
                        </p>
                        {item.decision_notes && (
                          <p className="text-xs text-[#1A1C1C] dark:text-slate-300">
                            Karar Notu: {item.decision_notes}
                          </p>
                        )}
                        {section === 'production_lifecycle' && stageNum > 0 && (
                          <div className="pt-1.5 space-y-1">
                            <div className="flex items-center justify-between text-[11px] text-[#434655] dark:text-slate-400">
                              <span className="font-medium text-[#004AC6] dark:text-blue-400">
                                {item.stage_name || item.stageName || PRODUCTION_STAGES[stageNum - 1]}
                              </span>
                              <span className="font-mono tabular-nums">{stageNum} / 13</span>
                            </div>
                            <div className="w-64 max-w-full h-1.5 bg-[#F1F5F9] dark:bg-slate-800 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-[#004AC6] rounded-full transition-all"
                                style={{ width: `${Math.round((stageNum / 13) * 100)}%` }}
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
                        {section === 'production_lifecycle' && stageNum < 13 && (
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => void handleAdvanceProduction(item)}
                            className="text-xs font-semibold bg-[#1A1C1C] dark:bg-[#004AC6] text-white px-3 py-1.5 rounded-xl hover:bg-[#004AC6] transition-colors whitespace-nowrap cursor-pointer"
                          >
                            Sonraki Aşama →
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={`${displayTitle} düzenle`}
                          onClick={() => startEdit(item)}
                          className="p-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 text-[#434655] dark:text-slate-300 hover:bg-[#F1F5F9] dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {section !== 'open_calls' && (
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            aria-label={`${displayTitle} sil`}
                            onClick={() => void handleDelete(item.id)}
                            className="p-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Common Infrastructure Panels (Custom Fields, Saved Views, Audited Export) */}
      {section === 'templates' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[#004AC6]" />
              <h3 className="text-sm font-semibold text-[#1A1C1C] dark:text-white">
                Özel Alanlar ({customFields.length})
              </h3>
            </div>
            <form onSubmit={handleCreateCustomField} className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <select value={cfEntity} onChange={(e) => setCfEntity(e.target.value)} className={inputClass}>
                  <option value="task">Görev</option>
                  <option value="project">Proje</option>
                  <option value="event">Etkinlik</option>
                  <option value="member">Üye</option>
                </select>
                <select value={cfType} onChange={(e) => setCfType(e.target.value)} className={inputClass}>
                  <option value="text">Metin</option>
                  <option value="number">Sayı</option>
                  <option value="date">Tarih</option>
                  <option value="select">Seçim</option>
                </select>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={cfLabel}
                  onChange={(e) => setCfLabel(e.target.value)}
                  placeholder="Alan etiketi..."
                  className={`flex-1 ${inputClass}`}
                />
                <button
                  type="submit"
                  className="text-xs font-semibold bg-[#004AC6] text-white px-3.5 py-2 rounded-xl cursor-pointer"
                >
                  Ekle
                </button>
              </div>
            </form>
            <ul className="divide-y divide-[#E8E8E8] dark:divide-slate-800 text-xs">
              {customFields.map((f) => (
                <li key={f.id} className="py-2 flex items-center justify-between gap-2">
                  <span className="font-medium text-[#1A1C1C] dark:text-white truncate">{f.label}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[#434655] dark:text-slate-400">
                      {f.entity_type} · {f.field_type}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteCustomField(f.id)}
                      className="text-rose-600 hover:underline cursor-pointer"
                      aria-label={`${f.label} sil`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Bookmark className="w-4 h-4 text-[#004AC6]" />
              <h3 className="text-sm font-semibold text-[#1A1C1C] dark:text-white">
                Kayıtlı Görünümler ({savedViews.length})
              </h3>
            </div>
            <form onSubmit={handleCreateSavedView} className="space-y-2">
              <select value={svModule} onChange={(e) => setSvModule(e.target.value)} className={`w-full ${inputClass}`}>
                <option value="tasks">Görevler</option>
                <option value="calendar">Takvim</option>
                <option value="projects">Projeler</option>
                <option value="funding">Fonlar & Hibeler</option>
              </select>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={svName}
                  onChange={(e) => setSvName(e.target.value)}
                  placeholder="Görünüm adı..."
                  className={`flex-1 ${inputClass}`}
                />
                <button
                  type="submit"
                  className="text-xs font-semibold bg-[#004AC6] text-white px-3.5 py-2 rounded-xl cursor-pointer"
                >
                  Kaydet
                </button>
              </div>
            </form>
            <ul className="divide-y divide-[#E8E8E8] dark:divide-slate-800 text-xs">
              {savedViews.map((v) => (
                <li key={v.id} className="py-2 flex items-center justify-between gap-2">
                  <span className="font-medium text-[#1A1C1C] dark:text-white truncate">{v.name}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[#434655] dark:text-slate-400">{v.module_key}</span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSavedView(v.id)}
                      className="text-rose-600 hover:underline cursor-pointer"
                      aria-label={`${v.name} sil`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <div className="bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Download className="w-4 h-4 text-[#004AC6]" />
              <h3 className="text-sm font-semibold text-[#1A1C1C] dark:text-white">Denetimli Dışa Aktarım</h3>
            </div>
            <p className="text-xs text-[#434655] dark:text-slate-400">
              Yalnızca yetkiniz kapsamındaki kayıtlar dışa aktarılır ve her işlem kurumsal denetim kaydına yazılır.
            </p>
            <div className="space-y-2">
              <select
                value={exportEntity}
                onChange={(e) => setExportEntity(e.target.value)}
                className={`w-full ${inputClass}`}
              >
                <option value="tasks">Görevler</option>
                <option value="projects">Projeler</option>
                <option value="events">Etkinlikler</option>
                <option value="funding">Fon ve Hibe Fırsatları</option>
                <option value="contracts">Sözleşmeler</option>
                <option value="budget">Bütçe Kalemleri</option>
              </select>
              <div className="flex gap-2">
                <select
                  value={exportFormat}
                  onChange={(e) => setExportFormat(e.target.value as 'csv' | 'json')}
                  className={inputClass}
                >
                  <option value="csv">CSV</option>
                  <option value="json">JSON</option>
                </select>
                <button
                  type="button"
                  onClick={() => void handleAuditedExport()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 text-xs font-semibold bg-[#004AC6] text-white px-3 py-2 rounded-xl hover:bg-[#003DA5] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Dışa Aktar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
