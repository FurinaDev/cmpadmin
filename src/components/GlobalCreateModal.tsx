import React, { useState } from 'react';
import { apiRequest } from '../lib/api.ts';
import type { UnitRecord, UserSummary } from '../domain/types.ts';

type CreateTab = 'task' | 'project' | 'event' | 'announcement' | 'idea';

interface GlobalCreateModalProps {
  open: boolean;
  onClose: () => void;
  currentUser: UserSummary;
  units: UnitRecord[];
  users: UserSummary[];
  canCreateOperational: boolean;
  canPublishAnnouncement: boolean;
  onCreated: (navigatePath?: string) => void;
}

export function GlobalCreateModal({
  open,
  onClose,
  currentUser,
  units,
  users,
  canCreateOperational,
  canPublishAnnouncement,
  onCreated,
}: GlobalCreateModalProps) {
  const [tab, setTab] = useState<CreateTab>(canCreateOperational ? 'task' : 'idea');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [unitId, setUnitId] = useState<string>(units[0]?.id ? String(units[0].id) : '');
  const [assigneeId, setAssigneeId] = useState<string>('');
  const [dueDate, setDueDate] = useState('');
  const [priority, setPriority] = useState<'low' | 'normal' | 'high' | 'critical'>('normal');
  const [venue, setVenue] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const activeUnits = units.filter((u) => u.isActive);
  const internalUsers = users.filter((u) => u.isActive && u.globalRole !== 'external_collaborator');

  const tabs: { id: CreateTab; label: string; icon: string; visible: boolean }[] = [
    { id: 'task', label: 'Görev', icon: 'task_alt', visible: canCreateOperational },
    { id: 'project', label: 'Proje', icon: 'folder_open', visible: canCreateOperational },
    { id: 'event', label: 'Etkinlik', icon: 'event', visible: canCreateOperational },
    { id: 'announcement', label: 'Duyuru', icon: 'campaign', visible: canPublishAnnouncement },
    { id: 'idea', label: 'Fikir / Not', icon: 'lightbulb', visible: true },
  ];

  function resetAndClose(path?: string) {
    setTitle('');
    setDescription('');
    setDueDate('');
    setVenue('');
    setError(null);
    onCreated(path);
    onClose();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const cleanTitle = title.trim();
    if (cleanTitle.length < 2) {
      setError('Başlık en az 2 karakter olmalıdır.');
      return;
    }

    setSaving(true);
    try {
      const targetUnit = unitId ? Number(unitId) : activeUnits[0]?.id ?? null;
      if (tab === 'task') {
        await apiRequest('/tasks', {
          method: 'POST',
          body: {
            title: cleanTitle,
            description: description.trim(),
            unitId: targetUnit,
            assigneeId: assigneeId ? Number(assigneeId) : null,
            dueDate: dueDate || null,
            priority,
          },
        });
        resetAndClose('/tasks');
      } else if (tab === 'project') {
        await apiRequest('/projects', {
          method: 'POST',
          body: {
            title: cleanTitle,
            summary: description.trim(),
            unitId: targetUnit,
            startDate: new Date().toISOString().slice(0, 10),
            endDate: dueDate || '',
          },
        });
        resetAndClose('/projects');
      } else if (tab === 'event') {
        if (!dueDate) {
          setError('Etkinlik tarihi zorunludur.');
          setSaving(false);
          return;
        }
        await apiRequest('/events', {
          method: 'POST',
          body: {
            title: cleanTitle,
            eventDate: dueDate,
            venue: venue.trim(),
            unitId: targetUnit,
            accessibilitySummary: description.trim(),
          },
        });
        resetAndClose('/events');
      } else if (tab === 'announcement') {
        await apiRequest('/announcements', {
          method: 'POST',
          body: {
            title: cleanTitle,
            body: description.trim() || cleanTitle,
            scope: 'organization',
          },
        });
        resetAndClose('/announcements');
      } else {
        await apiRequest('/v41/quick-capture/instant', {
          method: 'POST',
          body: {
            rawText: description.trim() ? `${cleanTitle} — ${description.trim()}` : cleanTitle,
            actionMode: 'idea',
            unitId: targetUnit,
            dueDate: dueDate || '',
            priority,
            idempotencyKey: `modal-${currentUser.id}-${Date.now()}`,
          },
        });
        resetAndClose();
      }
    } catch (err: any) {
      setError(err?.message || 'Kayıt oluşturulamadı.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Hızlı kayıt oluştur"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden cmp-modal-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Yeni Kayıt Oluştur</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">Tek adımda ilgili alana eklenir.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div className="px-5 pt-3 flex items-center gap-1.5 overflow-x-auto border-b border-slate-100 dark:border-slate-800 pb-3">
          {tabs
            .filter((t) => t.visible)
            .map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  setError(null);
                }}
                className={`h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  tab === t.id
                    ? 'bg-[#004AC6] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <span className="material-symbols-outlined text-[15px]">{t.icon}</span>
                {t.label}
              </button>
            ))}
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3.5 text-xs">
          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-300"
            >
              {error}
            </div>
          )}

          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Başlık</label>
            <input
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                tab === 'task'
                  ? 'Örn. Bahar Konseri afiş onayını tamamla'
                  : tab === 'project'
                    ? 'Örn. Genç Besteciler Atölye Serisi'
                    : tab === 'event'
                      ? 'Örn. Ensemble Consensus Bahar Konseri'
                      : tab === 'announcement'
                        ? 'Örn. Mayıs ayı genel toplantı tarihi'
                        : 'Fikir veya kısa notunuzu yazın'
              }
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {tab !== 'announcement' && activeUnits.length > 0 && (
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Birim</label>
                <select
                  value={unitId}
                  onChange={(e) => setUnitId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                >
                  <option value="">Birim seçin</option>
                  {activeUnits.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {tab === 'task' && (
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Sorumlu Kişi</label>
                <select
                  value={assigneeId}
                  onChange={(e) => setAssigneeId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                >
                  <option value="">Atama bekliyor</option>
                  {internalUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {(tab === 'task' || tab === 'project' || tab === 'event' || tab === 'idea') && (
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  {tab === 'event' ? 'Etkinlik Tarihi' : 'Hedef Tarih'}
                </label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </div>
            )}

            {tab === 'event' && (
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Mekân / Salon</label>
                <input
                  type="text"
                  value={venue}
                  onChange={(e) => setVenue(e.target.value)}
                  placeholder="Örn. CRR Konser Salonu"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </div>
            )}

            {(tab === 'task' || tab === 'idea') && (
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Öncelik</label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                >
                  <option value="low">Düşük</option>
                  <option value="normal">Normal</option>
                  <option value="high">Yüksek</option>
                  <option value="critical">Kritik</option>
                </select>
              </div>
            )}
          </div>

          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">Kısa Açıklama</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="İsteğe bağlı ayrıntı veya not..."
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-9 px-4 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white font-semibold disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Kaydediliyor...' : 'Kaydet'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
