import { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api.ts';

interface SearchResultItem {
  type: 'task' | 'unit' | 'project' | 'event' | 'document' | 'announcement' | 'knowledge' | 'relation';
  id: number;
  title: string;
  path: string;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigatePath: (path: string, extra?: { taskId?: number; unitId?: number }) => void;
}

const TYPE_META: Record<SearchResultItem['type'], { label: string; icon: string }> = {
  task: { label: 'Görev', icon: 'task_alt' },
  unit: { label: 'Koordinatörlük', icon: 'account_tree' },
  project: { label: 'Proje', icon: 'work' },
  event: { label: 'Etkinlik', icon: 'event' },
  document: { label: 'Belge', icon: 'folder_open' },
  announcement: { label: 'Duyuru', icon: 'campaign' },
  knowledge: { label: 'Bilgi Bankası', icon: 'menu_book' },
  relation: { label: 'Paydaş (CRM)', icon: 'handshake' },
};

const QUICK_JUMPS = [
  { label: 'Kurumsal İlerleme Zaman Çizelgesi', path: '/timeline', icon: 'timeline' },
  { label: 'Görevler & İş Akışı', path: '/tasks', icon: 'task_alt' },
  { label: 'Kurumsal Takvim', path: '/calendar', icon: 'calendar_month' },
  { label: 'Üye Dizini & Profil', path: '/members', icon: 'groups' },
  { label: 'Bilgi Bankası & Rehberler', path: '/knowledge', icon: 'menu_book' },
  { label: 'Otomasyon Merkezi', path: '/automation', icon: 'bolt' },
  { label: 'Ayarlar & Sistem Kontrolü', path: '/settings', icon: 'tune' },
];

export function CommandPalette({ open, onClose, onNavigatePath }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setResults([]);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || query.trim().length < 2) {
      setResults([]);
      return;
    }
    const timer = setTimeout(() => {
      setLoading(true);
      apiRequest<{ results: SearchResultItem[] }>(`/search?q=${encodeURIComponent(query.trim())}`)
        .then((res) => setResults(res.results ?? []))
        .catch(() => setResults([]))
        .finally(() => setLoading(false));
    }, 180);
    return () => clearTimeout(timer);
  }, [query, open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-slate-950/55 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Küresel kurumsal arama"
    >
      <div
        className="w-full max-w-xl bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-100 dark:border-slate-800">
          <span className="material-symbols-outlined text-[20px] text-slate-400">search</span>
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Görev, bilgi bankası, paydaş, koordinatörlük, proje veya belge ara..."
            className="flex-1 bg-transparent text-sm focus:outline-none text-slate-900 dark:text-white placeholder:text-slate-400"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            aria-label="Kapat"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-3 space-y-1">
          {query.trim().length < 2 && (
            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 px-3 py-1">
                Hızlı Geçiş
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
                    <span className="material-symbols-outlined text-[18px] text-[#2563EB]">{jump.icon}</span>
                    {jump.label}
                  </span>
                  <span className="material-symbols-outlined text-[16px] text-slate-400">arrow_forward</span>
                </button>
              ))}
            </div>
          )}

          {loading && <p className="text-xs text-slate-500 px-2 py-4 text-center">Aranıyor...</p>}

          {!loading && query.trim().length >= 2 && results.length === 0 && (
            <p className="text-xs text-slate-500 px-2 py-6 text-center">
              “{query}” ile eşleşen yetkili kayıt bulunamadı.
            </p>
          )}

          {results.map((item) => {
            const meta = TYPE_META[item.type] || TYPE_META.task;
            return (
              <button
                key={`${item.type}-${item.id}`}
                type="button"
                onClick={() => {
                  onNavigatePath(item.path, item.type === 'task' ? { taskId: item.id } : undefined);
                  onClose();
                }}
                className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between gap-3 text-sm cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="material-symbols-outlined text-[18px] text-[#2563EB] shrink-0">{meta.icon}</span>
                  <span className="truncate text-slate-800 dark:text-slate-100">{item.title}</span>
                </div>
                <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500 shrink-0">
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
