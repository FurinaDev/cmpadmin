import { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api.ts';

type SearchResultType =
  | 'task'
  | 'unit'
  | 'project'
  | 'event'
  | 'meeting'
  | 'resolution'
  | 'document'
  | 'announcement'
  | 'communication'
  | 'production'
  | 'journey'
  | 'knowledge'
  | 'relation';

interface SearchResultItem {
  type: SearchResultType;
  id: number;
  title: string;
  subtitle?: string;
  path: string;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigatePath: (path: string, extra?: { taskId?: number; unitId?: number }) => void;
}

const TYPE_META: Record<SearchResultType, { label: string; icon: string }> = {
  task: { label: 'Görev', icon: 'task_alt' },
  project: { label: 'Proje', icon: 'work' },
  event: { label: 'Etkinlik', icon: 'event' },
  meeting: { label: 'Toplantı', icon: 'groups' },
  resolution: { label: 'YK Kararı', icon: 'gavel' },
  document: { label: 'Belge', icon: 'folder_open' },
  announcement: { label: 'Duyuru', icon: 'campaign' },
  communication: { label: 'İletişim', icon: 'forum' },
  production: { label: 'Sanatsal Üretim', icon: 'music_note' },
  journey: { label: 'Kurumsal Tarih', icon: 'history_edu' },
  knowledge: { label: 'Bilgi Bankası', icon: 'menu_book' },
  unit: { label: 'Koordinatörlük', icon: 'account_tree' },
  relation: { label: 'Paydaş (CRM)', icon: 'handshake' },
};

const FILTER_OPTIONS: { id: 'all' | SearchResultType; label: string }[] = [
  { id: 'all', label: 'Tümü' },
  { id: 'task', label: 'Görevler' },
  { id: 'project', label: 'Projeler' },
  { id: 'event', label: 'Etkinlikler' },
  { id: 'meeting', label: 'Toplantılar' },
  { id: 'resolution', label: 'Kararlar' },
  { id: 'document', label: 'Belgeler' },
  { id: 'knowledge', label: 'Bilgi Bankası' },
  { id: 'communication', label: 'İletişim' },
  { id: 'production', label: 'Sanat & Üretim' },
  { id: 'journey', label: 'Tarihçe' },
];

const QUICK_JUMPS = [
  { label: 'Ana Sayfa', path: '/dashboard', icon: 'dashboard' },
  { label: 'İşler (Görevler & Çalışmalar)', path: '/tasks', icon: 'task_alt' },
  { label: 'Takvim', path: '/calendar', icon: 'calendar_month' },
  { label: 'Onay Merkezi', path: '/approvals', icon: 'fact_check' },
  { label: 'Bilgi Bankası & Kurumsal Hafıza', path: '/knowledge', icon: 'menu_book' },
  { label: 'CMP Intelligence Asistanı', path: '/intelligence', icon: 'auto_awesome' },
  { label: 'Ekip', path: '/governance', icon: 'groups' },
  { label: "CMP'nin Yolculuğu", path: '/journey', icon: 'history_edu' },
  { label: 'Ayarlar & Yönetim', path: '/settings', icon: 'tune' },
];

export function CommandPalette({ open, onClose, onNavigatePath }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<'all' | SearchResultType>('all');
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setActiveFilter('all');
      setResults([]);
      setSelectedIndex(0);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => prev + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || query.trim().length < 2) {
      setResults([]);
      setSelectedIndex(0);
      return;
    }
    const timer = setTimeout(() => {
      setLoading(true);
      const typesParam = activeFilter === 'all' ? '' : `&types=${encodeURIComponent(activeFilter)}`;
      apiRequest<{ results: SearchResultItem[] }>(`/search?q=${encodeURIComponent(query.trim())}${typesParam}`)
        .then((res) => {
          setResults(res.results ?? []);
          setSelectedIndex(0);
        })
        .catch(() => setResults([]))
        .finally(() => setLoading(false));
    }, 180);
    return () => clearTimeout(timer);
  }, [query, activeFilter, open]);

  if (!open) return null;

  const normalizedIndex = results.length > 0 ? Math.min(selectedIndex, results.length - 1) : 0;

  function handleKeyDownInput(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' && results.length > 0) {
      e.preventDefault();
      const chosen = results[normalizedIndex];
      if (chosen) {
        onNavigatePath(chosen.path, chosen.type === 'task' ? { taskId: chosen.id } : undefined);
        onClose();
      }
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[8vh] sm:pt-[11vh] px-3 sm:px-4 bg-slate-950/55 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Evrensel kurumsal arama"
    >
      <div
        className="w-full max-w-2xl bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-100 dark:border-slate-800">
          <span className="material-symbols-outlined text-[20px] text-[#004AC6]">search</span>
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDownInput}
            aria-label="Kurumsal arama sorgusu"
            placeholder="Görev, proje, etkinlik, toplantı, karar, belge, duyuru, sanat veya tarihçe ara..."
            className="flex-1 bg-transparent text-sm focus:outline-none text-slate-900 dark:text-white placeholder:text-slate-400"
          />
          <span className="hidden sm:inline font-mono text-[10px] px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-slate-400">
            ESC
          </span>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            aria-label="Aramayı kapat"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* Category Filter Strip */}
        <div className="flex items-center gap-1.5 px-3 py-2 border-b border-slate-100 dark:border-slate-800 overflow-x-auto bg-slate-50/70 dark:bg-slate-900/50">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setActiveFilter(opt.id)}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                activeFilter === opt.id
                  ? 'bg-[#004AC6] text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="max-h-[58vh] overflow-y-auto p-3 space-y-1">
          {query.trim().length < 2 && (
            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 px-3 py-1">
                Hızlı Geçiş (Yetkiniz Kapsamında)
              </p>
              {QUICK_JUMPS.map((jump) => (
                <button
                  key={jump.path}
                  type="button"
                  onClick={() => {
                    onNavigatePath(jump.path);
                    onClose();
                  }}
                  className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between gap-3 text-sm cursor-pointer"
                >
                  <span className="flex items-center gap-2.5 text-slate-700 dark:text-slate-200 font-medium">
                    <span className="material-symbols-outlined text-[18px] text-[#004AC6]">{jump.icon}</span>
                    {jump.label}
                  </span>
                  <span className="material-symbols-outlined text-[16px] text-slate-400">arrow_forward</span>
                </button>
              ))}
            </div>
          )}

          {loading && <p className="text-xs text-slate-500 px-2 py-4 text-center">Yetkili kayıtlar taranıyor...</p>}

          {!loading && query.trim().length >= 2 && results.length === 0 && (
            <p className="text-xs text-slate-500 px-2 py-6 text-center">
              “{query}” ile eşleşen yetkili kayıt bulunamadı.
            </p>
          )}

          {results.map((item, idx) => {
            const meta = TYPE_META[item.type] || TYPE_META.task;
            const isSelected = idx === normalizedIndex;
            return (
              <button
                key={`${item.type}-${item.id}`}
                type="button"
                onClick={() => {
                  onNavigatePath(item.path, item.type === 'task' ? { taskId: item.id } : undefined);
                  onClose();
                }}
                onMouseEnter={() => setSelectedIndex(idx)}
                className={`w-full text-left px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 text-sm cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-blue-50 dark:bg-blue-950/40 ring-1 ring-[#004AC6]/30'
                    : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="material-symbols-outlined text-[18px] text-[#004AC6] shrink-0">{meta.icon}</span>
                  <div className="min-w-0">
                    <div className="truncate font-medium text-slate-800 dark:text-slate-100">{item.title}</div>
                    {item.subtitle && (
                      <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">{item.subtitle}</div>
                    )}
                  </div>
                </div>
                <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500 shrink-0 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                  {meta.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
