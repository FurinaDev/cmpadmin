import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, Eye, FolderOpen, Link2, Plus, Search, Trash2, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

export type DriveEntityType =
  | 'task'
  | 'project'
  | 'event'
  | 'production'
  | 'funding_opportunity'
  | 'open_call'
  | 'production_lifecycle';

interface DriveLinkRecord {
  id: number;
  entityType: string;
  entityId: number;
  title: string;
  mimeType: string;
  driveFileId: string;
  driveUrl: string;
  previewUrl: string;
  addedByName?: string;
  createdAt?: string;
}

interface DriveAttachmentsBlockProps {
  entityType: DriveEntityType;
  entityId: number;
  title?: string;
  compact?: boolean;
}

export function DriveAttachmentsBlock({
  entityType,
  entityId,
  title = 'Google Drive & Doküman Bağlantıları',
  compact = false,
}: DriveAttachmentsBlockProps) {
  const [links, setLinks] = useState<DriveLinkRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const [linkTitle, setLinkTitle] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [saving, setSaving] = useState(false);

  // Preview modal state
  const [previewLink, setPreviewLink] = useState<DriveLinkRecord | null>(null);

  // Live Google Drive picker modal state (when OAuth connected)
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerLoading, setPickerLoading] = useState(false);
  const [pickerFiles, setPickerFiles] = useState<
    { id: string; name: string; mimeType: string; webViewLink: string }[]
  >([]);
  const [pickerMessage, setPickerMessage] = useState<string | null>(null);

  const loadLinks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ links: DriveLinkRecord[] }>(
        `/drive-links?entityType=${encodeURIComponent(entityType)}&entityId=${entityId}`,
      );
      setLinks(res.links ?? []);
    } catch (err: any) {
      setError(err?.message || 'Drive bağlantıları yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [entityType, entityId]);

  useEffect(() => {
    void loadLinks();
  }, [loadLinks]);

  async function handleAddLink(e: FormEvent) {
    e.preventDefault();
    if (!linkTitle.trim() || !linkUrl.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await apiRequest('/drive-links', {
        method: 'POST',
        body: {
          entityType,
          entityId,
          title: linkTitle.trim(),
          driveUrl: linkUrl.trim(),
        },
      });
      setLinkTitle('');
      setLinkUrl('');
      setShowAdd(false);
      await loadLinks();
    } catch (err: any) {
      setError(err?.message || 'Drive bağlantısı eklenemedi.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteLink(id: number) {
    setError(null);
    try {
      await apiRequest(`/drive-links/${id}`, { method: 'DELETE' });
      setLinks((prev) => prev.filter((x) => x.id !== id));
    } catch (err: any) {
      setError(err?.message || 'Bağlantı kaldırılamadı.');
    }
  }

  async function searchDrivePicker(q: string) {
    setPickerLoading(true);
    setPickerMessage(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        unconfigured?: boolean;
        error?: string;
        files?: { id: string; name: string; mimeType: string; webViewLink: string }[];
      }>(`/google-workspace/drive/files?q=${encodeURIComponent(q)}`);
      if (!res.ok) {
        setPickerFiles([]);
        setPickerMessage(
          res.error || 'Google Drive OAuth bağlantısı aktif değil. HTTPS Drive bağlantısını doğrudan yapıştırabilirsiniz.',
        );
      } else {
        setPickerFiles(res.files ?? []);
        if ((res.files ?? []).length === 0) {
          setPickerMessage('Aramanızla eşleşen Drive dosyası bulunamadı.');
        }
      }
    } catch (err: any) {
      setPickerMessage(err?.message || 'Drive dosyaları sorgulanamadı.');
    } finally {
      setPickerLoading(false);
    }
  }

  async function handleAttachPickedFile(file: { id: string; name: string; mimeType: string; webViewLink: string }) {
    setSaving(true);
    setError(null);
    try {
      await apiRequest('/drive-links', {
        method: 'POST',
        body: {
          entityType,
          entityId,
          title: file.name,
          driveUrl: file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`,
          mimeType: file.mimeType,
        },
      });
      setPickerOpen(false);
      await loadLinks();
    } catch (err: any) {
      setError(err?.message || 'Seçilen dosya eklenemedi.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-3 pt-3 border-t border-[#E8E8E8] dark:border-slate-800'}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] font-mono uppercase tracking-wider text-[#434655] dark:text-slate-400 flex items-center gap-1.5">
          <FolderOpen className="w-3.5 h-3.5 text-[#004AC6] dark:text-blue-400" />
          <span>
            {title} ({links.length})
          </span>
        </p>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setPickerOpen(true);
              void searchDrivePicker(pickerQuery);
            }}
            className="px-2.5 py-1 rounded-lg border border-[#E8E8E8] dark:border-slate-700 text-[11px] font-medium text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 cursor-pointer"
          >
            Drive&apos;dan Seç
          </button>
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="px-2.5 py-1 rounded-lg bg-[#004AC6]/10 hover:bg-[#004AC6]/20 text-[11px] font-semibold text-[#004AC6] dark:text-blue-300 inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            <span>Bağlantı Ekle</span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="text-xs text-rose-600 dark:text-rose-400">
          {error}
        </div>
      )}

      {showAdd && (
        <form
          onSubmit={handleAddLink}
          className="p-3 rounded-xl bg-[#F7F5F0] dark:bg-slate-900 border border-[#E5E1D8] dark:border-slate-700 space-y-2 text-xs"
        >
          <input
            type="text"
            required
            value={linkTitle}
            onChange={(e) => setLinkTitle(e.target.value)}
            placeholder="Belge adı (Örn: Sahne Planı PDF veya Bütçe Tablosu)"
            className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-white"
          />
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="url"
              required
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://drive.google.com/... veya https://docs.google.com/..."
              className="flex-1 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-white font-mono text-[11px]"
            />
            <button
              type="submit"
              disabled={saving}
              className="px-3.5 py-1.5 rounded-lg bg-[#004AC6] hover:bg-[#003DA5] text-white font-semibold disabled:opacity-50 cursor-pointer shrink-0"
            >
              {saving ? 'Ekleniyor...' : 'Kaydet'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="text-[11px] text-[#434655] dark:text-slate-400">Bağlantılar yükleniyor...</p>
      ) : links.length === 0 ? (
        <p className="text-xs text-[#434655] dark:text-slate-400">
          Henüz eklenmiş Google Drive / Docs bağlantısı yok.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {links.map((link) => (
            <li
              key={link.id}
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F9F9F9] dark:bg-slate-900/70 border border-[#E8E8E8] dark:border-slate-800 text-xs"
            >
              <button
                type="button"
                onClick={() => setPreviewLink(link)}
                className="flex-1 min-w-0 flex items-center gap-2 text-left hover:text-[#004AC6] dark:hover:text-blue-400 cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5 text-[#004AC6] dark:text-blue-400 shrink-0" />
                <span className="font-medium text-[#1A1C1C] dark:text-slate-100 truncate">{link.title}</span>
              </button>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setPreviewLink(link)}
                  title="Önizle"
                  aria-label={`${link.title} önizle`}
                  className="p-1 rounded-lg text-slate-500 hover:text-[#004AC6] dark:hover:text-blue-300 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                </button>
                <a
                  href={link.driveUrl}
                  target="_blank"
                  rel="noreferrer"
                  title="Google Drive'da aç"
                  aria-label={`${link.title} yeni sekmede aç`}
                  className="p-1 rounded-lg text-slate-500 hover:text-[#004AC6] dark:hover:text-blue-300"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => void handleDeleteLink(link.id)}
                  title="Bağlantıyı kaldır"
                  aria-label={`${link.title} kaldır`}
                  className="p-1 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Inline Drive Preview Modal */}
      {previewLink &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={previewLink.title}
            onClick={() => setPreviewLink(null)}
            className="fixed inset-0 z-[70] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
          >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl h-[80vh] rounded-2xl bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden cmp-modal-enter"
          >
            <div className="px-4 py-3 border-b border-[#E8E8E8] dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#1A1C1C] dark:text-white truncate">{previewLink.title}</p>
                <p className="text-[11px] font-mono text-[#434655] dark:text-slate-400 truncate">
                  {previewLink.driveUrl}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={previewLink.driveUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-[#004AC6] hover:bg-[#003DA5] text-white text-xs font-semibold inline-flex items-center gap-1"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Yeni Sekmede Aç</span>
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewLink(null)}
                  aria-label="Önizlemeyi kapat"
                  className="p-1.5 rounded-lg text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <iframe
              src={previewLink.previewUrl || previewLink.driveUrl}
              title={previewLink.title}
              className="w-full flex-1 bg-[#F9F9F9] dark:bg-slate-950 border-0"
              sandbox="allow-scripts allow-same-origin allow-popups"
            />
          </div>
        </div>,
          document.body,
        )}

      {/* Live Drive Picker Modal */}
      {pickerOpen &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Google Drive Dosya Seçici"
            onClick={() => setPickerOpen(false)}
            className="fixed inset-0 z-[70] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-700 shadow-2xl p-5 space-y-4 cmp-modal-enter"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#1A1C1C] dark:text-white">Google Drive&apos;dan Dosya Seç</h3>
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Kapat"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void searchDrivePicker(pickerQuery);
              }}
              className="flex gap-2"
            >
              <div className="flex-1 relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={pickerQuery}
                  onChange={(e) => setPickerQuery(e.target.value)}
                  placeholder="Drive dosya adı ara..."
                  className="w-full pl-8 pr-3 py-2 text-xs rounded-xl bg-[#F7F5F0] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700"
                />
              </div>
              <button
                type="submit"
                className="px-3.5 py-2 rounded-xl bg-[#004AC6] text-white text-xs font-semibold cursor-pointer"
              >
                Ara
              </button>
            </form>

            {pickerLoading ? (
              <p className="text-xs text-[#434655] py-4 text-center">Drive dosyaları sorgulanıyor...</p>
            ) : pickerMessage ? (
              <div className="p-3.5 rounded-xl bg-[#F7F5F0] dark:bg-slate-900 border border-[#E5E1D8] dark:border-slate-700 text-xs text-[#434655] dark:text-slate-300">
                {pickerMessage}
              </div>
            ) : (
              <div className="max-h-64 overflow-y-auto divide-y divide-[#E8E8E8] dark:divide-slate-800">
                {pickerFiles.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    disabled={saving}
                    onClick={() => void handleAttachPickedFile(f)}
                    className="w-full text-left py-2.5 px-2 hover:bg-[#F7F5F0] dark:hover:bg-slate-800 rounded-lg flex items-center justify-between gap-2 text-xs cursor-pointer"
                  >
                    <span className="font-medium text-[#1A1C1C] dark:text-white truncate">{f.name}</span>
                    <span className="text-[11px] text-[#004AC6] dark:text-blue-400 font-semibold shrink-0">
                      Ekle →
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>,
          document.body,
        )}
    </div>
  );
}
