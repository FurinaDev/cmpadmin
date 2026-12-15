import React, { useState, useRef } from 'react';
import { apiRequest } from '../lib/api.ts';
import type { UnitRecord } from '../domain/types.ts';

interface InstantQuickCommandBarProps {
  actorRole: string;
  units: UnitRecord[];
  onNavigatePath: (path: string) => void;
  onSaved?: () => void;
}

type ActionMode = 'sg' | 'task' | 'idea' | 'note';

interface PendingAiRecord {
  recordType: 'directive' | 'capture';
  id: number;
  title: string;
  aiStatus: string;
  suggestions?: {
    suggestedTitle?: string;
    suggestedUnitId?: number | null;
    suggestedDueDate?: string;
    suggestedPriority?: string;
    summaryNote?: string;
  } | null;
}

export function InstantQuickCommandBar({
  actorRole,
  units,
  onNavigatePath,
  onSaved,
}: InstantQuickCommandBarProps) {
  const isFounder = actorRole === 'general_artistic_director';
  const [text, setText] = useState('');
  const [mode, setMode] = useState<ActionMode>(isFounder ? 'sg' : 'task');
  const [selectedUnitId, setSelectedUnitId] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [showAttach, setShowAttach] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [listening, setListening] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingAi, setPendingAi] = useState<PendingAiRecord | null>(null);
  const idemRef = useRef<string>('');

  function makeIdempotencyKey() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `qc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function handleVoiceToggle() {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setError('Bu tarayıcıda sesli giriş desteklenmiyor. Metin yazarak anında kaydedebilirsiniz.');
      return;
    }
    setError(null);
    const recognition = new SpeechRec();
    recognition.lang = 'tr-TR';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    setListening(true);
    recognition.onresult = (ev: any) => {
      const transcript = ev.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setText((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
      setListening(false);
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognition.start();
  }

  async function submitWithMode(chosenMode: ActionMode) {
    const clean = text.trim();
    if (clean.length < 3) {
      setError('Lütfen en az birkaç kelime yazın.');
      return;
    }
    if (submitting) return;
    setError(null);
    setToast(null);
    setSubmitting(true);

    if (!idemRef.current) {
      idemRef.current = makeIdempotencyKey();
    }

    try {
      const res = await apiRequest<{
        recordType: 'directive' | 'task' | 'capture';
        id: number;
        title: string;
        aiStatus?: string;
        message?: string;
      }>('/v41/quick-capture/instant', {
        method: 'POST',
        body: {
          rawText: clean,
          actionMode: chosenMode,
          unitId: selectedUnitId ? Number(selectedUnitId) : null,
          attachmentUrl: attachmentUrl.trim(),
          idempotencyKey: idemRef.current,
        },
      });

      setText('');
      setAttachmentUrl('');
      setShowAttach(false);
      idemRef.current = '';
      setToast(res.message || 'Anında kaydedildi.');
      onSaved?.();

      // Non-blocking background polling if Gemini enrichment is running
      if (res.aiStatus === 'pending' && (res.recordType === 'directive' || res.recordType === 'capture')) {
        const recType = res.recordType;
        const recId = res.id;
        setTimeout(() => {
          void apiRequest<PendingAiRecord>(`/v41/quick-capture/${recType}/${recId}`)
            .then((poll) => {
              if (poll.aiStatus === 'ready' && poll.suggestions) {
                setPendingAi(poll);
              }
            })
            .catch(() => {});
        }, 2800);
      }
    } catch (err: any) {
      setError(err?.message || 'Kayıt gönderilemedi.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApplySuggestion() {
    if (!pendingAi || !pendingAi.suggestions) return;
    try {
      await apiRequest(`/v41/quick-capture/${pendingAi.recordType}/${pendingAi.id}/apply-suggestion`, {
        method: 'POST',
        body: pendingAi.suggestions,
      });
      setToast('Önerilen düzenleme uygulandı.');
      setPendingAi(null);
      onSaved?.();
    } catch {
      setPendingAi(null);
    }
  }

  const activeUnits = units.filter((u) => u.isActive);

  return (
    <section
      aria-label="Hızlı Komut ve Kayıt Çubuğu"
      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 sm:p-5 space-y-3"
    >
      <div className="flex flex-col sm:flex-row gap-2.5">
        <div className="flex-1 flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900 focus-within:border-[#004AC6] focus-within:bg-white dark:focus-within:bg-slate-950 transition-colors">
          <span className="material-symbols-outlined text-[20px] text-[#004AC6] shrink-0">bolt</span>
          <input
            type="text"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              idemRef.current = '';
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void submitWithMode(mode);
              }
            }}
            placeholder={
              isFounder
                ? "Ne yapmak istiyorsun? Pınar Hanım'a ilet, görev ver, fikir veya not kaydet..."
                : 'Hızlı görev ver, fikir kaydet veya operasyonel not bırak...'
            }
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={handleVoiceToggle}
            title="Sesli giriş"
            aria-label="Sesli giriş"
            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
              listening
                ? 'bg-rose-100 text-rose-600'
                : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">
              {listening ? 'graphic_eq' : 'mic'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setShowAttach((v) => !v)}
            title="Bağlantı / dosya ekle"
            aria-label="Bağlantı ekle"
            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
              showAttach
                ? 'bg-blue-50 text-[#004AC6]'
                : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
            }`}
          >
            <span className="material-symbols-outlined text-[18px]">attach_file</span>
          </button>
        </div>

        <button
          type="button"
          disabled={submitting || text.trim().length < 3}
          onClick={() => void submitWithMode(mode)}
          className="h-11 px-5 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50 cursor-pointer shrink-0"
        >
          <span className="material-symbols-outlined text-[17px]">send</span>
          <span>
            {submitting
              ? 'Kaydediliyor...'
              : mode === 'sg'
                ? "Pınar Hanım'a İlet"
                : mode === 'task'
                  ? 'Görev Ver'
                  : mode === 'idea'
                    ? 'Fikri Kaydet'
                    : 'Not Bırak'}
          </span>
        </button>
      </div>

      {/* Mode Chips + Unit Optional Picker + 1-Click Nav Chips */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {isFounder && (
            <button
              type="button"
              onClick={() => setMode('sg')}
              className={`h-7 px-2.5 rounded-lg font-semibold cursor-pointer transition-colors ${
                mode === 'sg'
                  ? 'bg-[#004AC6] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              Pınar Hanım&apos;a İlet
            </button>
          )}
          <button
            type="button"
            onClick={() => setMode('task')}
            className={`h-7 px-2.5 rounded-lg font-semibold cursor-pointer transition-colors ${
              mode === 'task'
                ? 'bg-[#004AC6] text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            Doğrudan Görev Ver
          </button>
          <button
            type="button"
            onClick={() => setMode('idea')}
            className={`h-7 px-2.5 rounded-lg font-semibold cursor-pointer transition-colors ${
              mode === 'idea'
                ? 'bg-[#004AC6] text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            Fikir
          </button>
          <button
            type="button"
            onClick={() => setMode('note')}
            className={`h-7 px-2.5 rounded-lg font-semibold cursor-pointer transition-colors ${
              mode === 'note'
                ? 'bg-[#004AC6] text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            Not
          </button>

          {activeUnits.length > 0 && (
            <select
              aria-label="İsteğe bağlı birim seçimi"
              value={selectedUnitId}
              onChange={(e) => setSelectedUnitId(e.target.value)}
              className="h-7 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 text-xs"
            >
              <option value="">Birim: Otomatik</option>
              {activeUnits.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name.replace(' Koordinatörlüğü', '')}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onNavigatePath('/projects')}
            className="h-7 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            + Proje
          </button>
          <button
            type="button"
            onClick={() => onNavigatePath('/events')}
            className="h-7 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            + Etkinlik
          </button>
          <button
            type="button"
            onClick={() => onNavigatePath('/secretariat')}
            className="h-7 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            + Toplantı
          </button>
          <button
            type="button"
            onClick={() => onNavigatePath('/announcements')}
            className="h-7 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            + Duyuru
          </button>
        </div>
      </div>

      {showAttach && (
        <div className="flex items-center gap-2">
          <input
            type="url"
            value={attachmentUrl}
            onChange={(e) => setAttachmentUrl(e.target.value)}
            placeholder="Belge veya Drive bağlantısı (https://...)"
            className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
          />
        </div>
      )}

      {error && (
        <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {toast && (
        <div className="px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between">
          <span>{toast}</span>
          <button type="button" onClick={() => setToast(null)} className="font-bold cursor-pointer">
            ×
          </button>
        </div>
      )}

      {pendingAi && pendingAi.suggestions && (
        <div className="px-3.5 py-2.5 rounded-xl bg-blue-50/80 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="text-slate-700 dark:text-slate-200">
            <span className="font-semibold text-[#004AC6] dark:text-blue-300">Akıllı Öneri Hazır: </span>
            {pendingAi.suggestions.summaryNote || pendingAi.suggestions.suggestedTitle}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleApplySuggestion()}
              className="px-2.5 py-1 rounded-lg bg-[#004AC6] text-white font-semibold cursor-pointer"
            >
              Öneriyi Uygula
            </button>
            <button
              type="button"
              onClick={() => setPendingAi(null)}
              className="px-2 py-1 rounded-lg text-slate-500 hover:bg-slate-200/70 cursor-pointer"
            >
              Kapat
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
