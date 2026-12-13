import React, { useEffect, useState, useCallback } from 'react';
import {
  Mail,
  Plus,
  CheckSquare,
  ShieldCheck,
  Send,
  Sparkles,
  Inbox,
  FileEdit,
  SendHorizontal,
  Info,
  Lock,
  Search,
  RefreshCw,
  Paperclip,
  Reply,
} from 'lucide-react';
import type { MailMessageRecord, UnitRecord } from '../domain/types.ts';
import { apiRequest, downloadAuthenticatedFile, formatFileSize, formatIstanbulDate } from '../lib/api.ts';
import { DelegatedMailboxPanel } from './DelegatedMailboxPanel.tsx';

interface MailCenterWorkspaceProps {
  units: UnitRecord[];
  users?: { id: number; fullName: string; email: string; globalRole: string }[];
  /** When embedded inside a Coordination Unit workspace, strictly scopes queries & compose to that unit */
  lockedUnitId?: number;
  lockedUnitName?: string;
  lockedMailboxEmail?: string;
  initialComposeTo?: string | null;
  initialComposeSubject?: string | null;
  onConsumeComposePreset?: () => void;
}

export function MailCenterWorkspace({
  units,
  users = [],
  lockedUnitId,
  lockedUnitName,
  lockedMailboxEmail,
  initialComposeTo,
  initialComposeSubject,
  onConsumeComposePreset,
}: MailCenterWorkspaceProps) {
  const [messages, setMessages] = useState<MailMessageRecord[]>([]);
  const [hostingerConnected, setHostingerConnected] = useState(false);
  const [mailConfig, setMailConfig] = useState<{
    imapConfigured?: boolean;
    smtpConfigured?: boolean;
    apiTokenPresent?: boolean;
  } | null>(null);
  const [activeMailboxLabel, setActiveMailboxLabel] = useState<string | null>(lockedMailboxEmail || null);
  const [activeMailboxModel, setActiveMailboxModel] = useState<string | null>(null);
  const [folder, setFolder] = useState<'all' | 'inbox' | 'drafts' | 'sent'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [showCompose, setShowCompose] = useState(false);

  const [mailboxEmail, setMailboxEmail] = useState(lockedMailboxEmail || 'sekreterya@cagdasmuzik.com');
  const [unitId, setUnitId] = useState<string>(lockedUnitId ? String(lockedUnitId) : '');
  const [toAddress, setToAddress] = useState('');
  const [subject, setSubject] = useState('');
  const [bodyText, setBodyText] = useState('');
  const [inReplyTo, setInReplyTo] = useState('');
  const [noteDraft, setNoteDraft] = useState('');

  const [syncingImap, setSyncingImap] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (lockedUnitId) {
      setUnitId(String(lockedUnitId));
    }
    if (lockedMailboxEmail) {
      setMailboxEmail(lockedMailboxEmail);
      setActiveMailboxLabel(lockedMailboxEmail);
    }
  }, [lockedUnitId, lockedMailboxEmail]);

  useEffect(() => {
    if (initialComposeTo) {
      setToAddress(initialComposeTo);
      if (initialComposeSubject) setSubject(initialComposeSubject);
      setShowCompose(true);
      onConsumeComposePreset?.();
    }
  }, [initialComposeTo, initialComposeSubject, onConsumeComposePreset]);

  const loadMail = useCallback(async () => {
    setError(null);
    try {
      const qs = new URLSearchParams({ folder });
      if (lockedUnitId) qs.set('unitId', String(lockedUnitId));
      if (searchQuery.trim()) qs.set('q', searchQuery.trim());
      const res = await apiRequest<{
        hostingerConnected: boolean;
        mailConfig?: {
          imapConfigured?: boolean;
          smtpConfigured?: boolean;
          apiTokenPresent?: boolean;
        };
        unitMailbox?:
          | string
          | { id: number; name: string; officialEmail: string; mailboxModel?: string }
          | null;
        messages: MailMessageRecord[];
      }>(`/mail/messages?${qs.toString()}`);
      setHostingerConnected(res.hostingerConnected);
      setMailConfig(res.mailConfig ?? null);
      if (res.unitMailbox) {
        const resolvedEmail =
          typeof res.unitMailbox === 'string'
            ? res.unitMailbox
            : res.unitMailbox.officialEmail || lockedMailboxEmail || null;
        const resolvedModel =
          typeof res.unitMailbox === 'object' && res.unitMailbox !== null
            ? res.unitMailbox.mailboxModel || null
            : null;
        if (resolvedEmail) {
          setActiveMailboxLabel(resolvedEmail);
          if (lockedUnitId) setMailboxEmail(resolvedEmail);
        }
        setActiveMailboxModel(resolvedModel);
      }
      setMessages(res.messages);
      setSelectedId((prev) => {
        if (prev && res.messages.some((m) => m.id === prev)) return prev;
        if (res.messages.length > 0) {
          setNoteDraft(res.messages[0].internalNotes || '');
          return res.messages[0].id;
        }
        return null;
      });
    } catch (err: any) {
      setError(err?.message || 'E-postalar yüklenemedi.');
      setMessages([]);
    }
  }, [folder, lockedUnitId, lockedMailboxEmail, searchQuery]);

  useEffect(() => {
    void loadMail();
  }, [loadMail]);

  const selected = messages.find((m) => m.id === selectedId) || null;

  async function handleImapSync() {
    setSyncingImap(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        unconfigured?: boolean;
        syncedCount?: number;
        message?: string;
        error?: string;
      }>('/mail/sync', {
        method: 'POST',
        body: {
          unitId: lockedUnitId || (unitId ? Number(unitId) : null),
          mailboxEmail: lockedMailboxEmail || activeMailboxLabel || mailboxEmail,
        },
      });
      if (!res.ok) {
        setError(
          res.error ||
            res.message ||
            'Hostinger IMAP sunucu bilgileri (.env: MAIL_IMAP_HOST, MAIL_USER, MAIL_PASS) tanımlı olmadığı için canlı kutu eşitlenemedi.',
        );
      } else {
        setNotice(`Hostinger IMAP eşitlemesi tamamlandı (${res.syncedCount ?? 0} yeni ileti alındı).`);
        await loadMail();
      }
    } catch (err: any) {
      setError(err?.message || 'Sunucudan e-posta eşitlenemedi.');
    } finally {
      setSyncingImap(false);
    }
  }

  async function handleSaveDraft(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/mail/messages', {
        method: 'POST',
        body: {
          mailboxEmail: lockedUnitId ? lockedMailboxEmail || activeMailboxLabel || mailboxEmail : mailboxEmail,
          unitId: lockedUnitId ? lockedUnitId : unitId ? Number(unitId) : null,
          direction: 'draft',
          toAddress,
          subject,
          bodyText,
          inReplyTo: inReplyTo.trim() || undefined,
        },
      });
      setShowCompose(false);
      setToAddress('');
      setSubject('');
      setBodyText('');
      setInReplyTo('');
      setNotice('Taslak oluşturuldu. Dış gönderim için yönetici onayı bekleniyor.');
      await loadMail();
    } catch (err: any) {
      setError(err?.message || 'Taslak kaydedilemedi.');
    }
  }

  async function handleSaveNote() {
    if (!selected) return;
    await apiRequest(`/mail/messages/${selected.id}`, {
      method: 'PATCH',
      body: { internalNotes: noteDraft },
    });
    setNotice('İç not güncellendi.');
    await loadMail();
  }

  async function handleApprovalAction(action: 'approve' | 'send') {
    if (!selected) return;
    setError(null);
    try {
      const res = await apiRequest<{ ok?: boolean; deliveryMode?: string }>(`/mail/messages/${selected.id}`, {
        method: 'PATCH',
        body: { action },
      });
      if (action === 'approve') {
        setNotice('E-posta insan onayı ile onaylandı. Artık gönderime hazır.');
      } else if (res.deliveryMode === 'smtp_delivered') {
        setNotice('E-posta Hostinger SMTP üzerinden alıcıya iletildi.');
      } else {
        setNotice(
          'E-posta onaylı gönderim kaydına alındı (SMTP ayarları tanımlı olmadığından dış sunucuya iletim yapılmadı).',
        );
      }
      await loadMail();
    } catch (err: any) {
      setError(err?.message || 'İşlem tamamlanamadı.');
    }
  }

  function handleReplySelected() {
    if (!selected) return;
    setShowCompose(true);
    setMailboxEmail(lockedMailboxEmail || selected.mailboxEmail);
    setUnitId(lockedUnitId ? String(lockedUnitId) : selected.unitId ? String(selected.unitId) : '');
    setToAddress(selected.fromAddress || selected.toAddress);
    setSubject(selected.subject.startsWith('Re:') ? selected.subject : `Re: ${selected.subject}`);
    setInReplyTo(selected.messageId || '');
    setBodyText(`\n\n--- Önceki İleti (${selected.fromAddress}) ---\n${selected.bodyText}`);
  }

  async function handleConvertToTask() {
    if (!selected) return;
    try {
      const res = await apiRequest<{ code: string }>(`/mail/messages/${selected.id}/to-task`, {
        method: 'POST',
      });
      setNotice(`E-posta göreve dönüştürüldü (${res.code}).`);
      await loadMail();
    } catch (err: any) {
      setError(err?.message || 'Göreve dönüştürülemedi.');
    }
  }

  async function handleAiReplyDraft() {
    if (!selected) return;
    setAiLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ output?: string; response?: string }>('/ai/assist', {
        method: 'POST',
        body: {
          persona: 'mail_reply_draft',
          prompt: `Aşağıdaki kurumsal e-postaya resmi, nazik ve net bir Türkçe yanıt taslağı hazırla.\nKonu: ${selected.subject}\nGönderen: ${selected.fromAddress}\nİçerik:\n${selected.bodyText}`,
        },
      });
      setShowCompose(true);
      setMailboxEmail(lockedMailboxEmail || selected.mailboxEmail);
      setUnitId(lockedUnitId ? String(lockedUnitId) : selected.unitId ? String(selected.unitId) : '');
      setToAddress(selected.fromAddress);
      setSubject(`Ynt: ${selected.subject}`);
      setBodyText(res.output || res.response || '');
    } catch (err: any) {
      setError(err?.message || 'Yapay zeka taslağı üretilemedi.');
    } finally {
      setAiLoading(false);
    }
  }

  const mailboxes = lockedUnitId
    ? [{ email: lockedMailboxEmail || activeMailboxLabel || mailboxEmail, unitId: String(lockedUnitId) }]
    : [
        { email: 'sekreterya@cagdasmuzik.com', unitId: '' },
        ...units
          .filter((u) => u.isActive && u.officialEmail)
          .map((u) => ({ email: u.officialEmail, unitId: String(u.id) })),
      ];

  const APPROVAL_LABELS: Record<string, string> = {
    pending_approval: 'Onay Bekliyor',
    approved: 'Onaylandı',
    sent: 'Gönderildi',
    not_required: 'Gelen / Kayıt',
  };

  return (
    <div className="space-y-5 cmp-enter">
      <header className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[#E8E8E8] dark:border-slate-800">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-wider text-[#434655] dark:text-slate-400">
            {lockedUnitName
              ? `${lockedUnitName.toUpperCase()} · RESMİ BİRİM POSTA KUTUSU`
              : 'BİRİM BAZLI RESMİ İLETİŞİM · HOSTINGER KURUMSAL E-POSTA'}
          </p>
          <div className="flex flex-wrap items-center gap-2.5 mt-1">
            <h1 className="font-bold text-2xl sm:text-3xl tracking-tight text-[#1A1C1C] dark:text-white">
              {lockedUnitName ? `${lockedUnitName} E-posta Kutusu` : 'Kurumsal E-posta Merkezi'}
            </h1>
            {lockedUnitId && activeMailboxLabel && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-900 text-xs font-mono font-semibold text-[#004AC6] dark:text-blue-300">
                <Lock className="w-3 h-3" />
                <span>{activeMailboxLabel}</span>
                {activeMailboxModel && (
                  <span className="text-[10px] font-sans font-medium opacity-75">
                    · {activeMailboxModel === 'independent' ? 'Bağımsız' : activeMailboxModel === 'alias' ? 'Takma Ad' : 'Yönlendirme'}
                  </span>
                )}
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={syncingImap}
            onClick={() => void handleImapSync()}
            className="px-3.5 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-white dark:bg-[#161B22] hover:bg-[#F3F3F3] dark:hover:bg-slate-800 text-[#1A1C1C] dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#004AC6] ${syncingImap ? 'animate-spin' : ''}`} />
            <span>{syncingImap ? 'Eşitleniyor...' : 'Sunucudan Eşitle (IMAP)'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setInReplyTo('');
              setShowCompose((v) => !v);
            }}
            className="px-4 py-2 rounded-xl bg-[#004AC6] hover:bg-[#003EA6] text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Yeni Resmi Taslak</span>
          </button>
        </div>
      </header>

      {!lockedUnitId && (
        <DelegatedMailboxPanel
          selectedMailbox={mailboxEmail}
          onSelectMailbox={(email) => {
            setMailboxEmail(email);
            setActiveMailboxLabel(email);
          }}
          users={users}
        />
      )}

      {/* Honest Hostinger Mail status banner */}
      <div className="p-3.5 rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-[#F9F9F9] dark:bg-[#111622] text-xs flex items-start gap-2.5 text-[#434655] dark:text-slate-300">
        <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#004AC6] dark:text-blue-400" />
        <p>
          {hostingerConnected
            ? `Hostinger kurumsal e-posta bağlantısı aktif (${mailConfig?.imapConfigured ? 'IMAP ✓' : 'IMAP —'} · ${mailConfig?.smtpConfigured ? 'SMTP ✓' : 'SMTP —'}). Tüm dış gönderimler insan onay kapısından geçer.`
            : 'Hostinger IMAP/SMTP sunucu bilgileri (.env) henüz tanımlı değil; Kurumsal E-posta Merkezi şu anda birim içi yazışma kaydı, göreve dönüştürme ve onaylı taslak modunda çalışmaktadır.'}
        </p>
      </div>

      {notice && (
        <div className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-800 dark:text-emerald-300">
          {notice}
        </div>
      )}
      {error && (
        <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-300">
          {error}
        </div>
      )}

      {showCompose && (
        <form
          onSubmit={handleSaveDraft}
          className="p-5 rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] space-y-3"
        >
          <h2 className="font-bold text-base text-[#1A1C1C] dark:text-white">
            Resmi E-posta Taslağı (Onay Kapılı)
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {lockedUnitId ? (
              <div className="px-3 py-2 text-xs font-mono bg-[#F3F3F3] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-200 flex items-center gap-2">
                <Lock className="w-3.5 h-3.5 text-[#004AC6]" />
                <span>{lockedMailboxEmail || activeMailboxLabel || mailboxEmail}</span>
              </div>
            ) : (
              <select
                value={mailboxEmail}
                onChange={(e) => {
                  const chosen = mailboxes.find((m) => m.email === e.target.value);
                  setMailboxEmail(e.target.value);
                  setUnitId(chosen?.unitId || '');
                }}
                className="px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
              >
                {mailboxes.map((m) => (
                  <option key={m.email} value={m.email}>
                    {m.email}
                  </option>
                ))}
              </select>
            )}
            <input
              type="email"
              required
              value={toAddress}
              onChange={(e) => setToAddress(e.target.value)}
              placeholder="Alıcı e-posta"
              className="px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
            />
          </div>
          <input
            type="text"
            required
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Konu"
            className="w-full px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
          />
          <textarea
            rows={5}
            required
            value={bodyText}
            onChange={(e) => setBodyText(e.target.value)}
            placeholder="Resmi yazışma metni..."
            className="w-full px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCompose(false)}
              className="px-3 py-1.5 rounded-xl border border-[#E8E8E8] dark:border-slate-700 text-xs text-[#434655] dark:text-slate-300 cursor-pointer"
            >
              İptal
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-xl bg-[#004AC6] hover:bg-[#003EA6] text-white text-xs font-semibold cursor-pointer"
            >
              Onay Bekleyen Taslak Olarak Kaydet
            </button>
          </div>
        </form>
      )}

      {/* Folder Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'all', label: 'Tümü', icon: Mail },
            { id: 'inbox', label: 'Gelen Kutusu', icon: Inbox },
            { id: 'drafts', label: 'Taslaklar', icon: FileEdit },
            { id: 'sent', label: 'Gönderilenler', icon: SendHorizontal },
          ].map((f) => {
            const Icon = f.icon;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setFolder(f.id as any)}
                className={`px-3 py-1.5 rounded-xl border flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  folder === f.id
                    ? 'bg-[#004AC6] text-white border-[#004AC6] font-semibold'
                    : 'border-[#E8E8E8] dark:border-slate-700 bg-white dark:bg-[#161B22] text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{f.label}</span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            aria-label="E-postalarda ara"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Konu, gönderen veya içerikte ara..."
            className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-white dark:bg-[#161B22] text-xs text-[#1A1C1C] dark:text-white focus:outline-none focus:border-[#004AC6]"
          />
        </div>
      </div>

      {/* Master-Detail Mail Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 border border-[#E8E8E8] dark:border-slate-800 rounded-2xl bg-white dark:bg-[#161B22] divide-y divide-[#E8E8E8] dark:divide-slate-800 overflow-hidden">
          {messages.length === 0 ? (
            <p className="p-8 text-center text-xs text-[#434655] dark:text-slate-400">
              {lockedUnitName
                ? `${lockedUnitName} posta kutusunda bu klasörde kayıtlı e-posta bulunmuyor.`
                : 'Bu klasörde e-posta kaydı bulunmuyor.'}
            </p>
          ) : (
            messages.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setSelectedId(m.id);
                  setNoteDraft(m.internalNotes || '');
                }}
                className={`w-full text-left p-3.5 transition-colors cursor-pointer ${
                  selectedId === m.id
                    ? 'bg-blue-50/60 dark:bg-blue-950/30'
                    : 'hover:bg-[#F9F9F9] dark:hover:bg-slate-800/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[#434655] dark:text-slate-400">
                  <span className="truncate">{m.mailboxEmail}</span>
                  <span className="shrink-0">{formatIstanbulDate(m.createdAt)}</span>
                </div>
                <p className="text-xs font-semibold text-[#1A1C1C] dark:text-white mt-1 truncate">
                  {m.subject}
                </p>
                <p className="text-[11px] text-[#434655] dark:text-slate-400 truncate mt-0.5">
                  {m.direction === 'inbound' ? `Gönderen: ${m.fromAddress}` : `Alıcı: ${m.toAddress}`}
                </p>
              </button>
            ))
          )}
        </div>

        <div className="lg:col-span-7 border border-[#E8E8E8] dark:border-slate-800 rounded-2xl bg-white dark:bg-[#161B22] p-5">
          {!selected ? (
            <p className="text-xs text-[#434655] dark:text-slate-400 py-12 text-center">
              İncelemek için soldan bir e-posta seçin.
            </p>
          ) : (
            <div className="space-y-4">
              <div className="pb-3 border-b border-[#E8E8E8] dark:border-slate-800">
                <p className="font-mono text-[11px] text-[#434655] dark:text-slate-400">
                  Posta Kutusu: {selected.mailboxEmail} · Durum:{' '}
                  {APPROVAL_LABELS[selected.approvalStatus] || selected.approvalStatus}
                </p>
                <h2 className="font-bold text-xl tracking-tight text-[#1A1C1C] dark:text-white mt-1">
                  {selected.subject}
                </h2>
                <p className="text-xs text-[#434655] dark:text-slate-400 mt-1">
                  Kimden: <span className="font-mono">{selected.fromAddress}</span> → Kime:{' '}
                  <span className="font-mono">{selected.toAddress}</span>
                </p>
              </div>

              <div className="text-sm whitespace-pre-wrap leading-relaxed text-[#1A1C1C] dark:text-slate-200">
                {selected.bodyText}
              </div>

              {(selected.attachments ?? []).length > 0 && (
                <div className="pt-2 space-y-1.5">
                  <p className="text-[11px] font-mono uppercase text-[#434655] dark:text-slate-400">
                    Ek Dosyalar ({selected.attachments!.length})
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {selected.attachments!.map((att, idx) => (
                      <button
                        key={`${att.filename}-${idx}`}
                        type="button"
                        onClick={() =>
                          void downloadAuthenticatedFile(
                            `/mail/messages/${selected.id}/attachments/${idx}`,
                            att.filename || `ek-${idx + 1}`,
                          )
                        }
                        className="px-3 py-1.5 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-xs text-[#1A1C1C] dark:text-slate-200 hover:border-[#004AC6] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Paperclip className="w-3.5 h-3.5 text-[#004AC6]" />
                        <span>{att.filename}</span>
                        {att.size ? (
                          <span className="text-[10px] font-mono text-[#434655]">({formatFileSize(att.size)})</span>
                        ) : null}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-3 border-t border-[#E8E8E8] dark:border-slate-800">
                <button
                  type="button"
                  onClick={handleReplySelected}
                  className="px-3 py-1.5 rounded-xl border border-[#E8E8E8] dark:border-slate-700 text-xs text-[#1A1C1C] dark:text-slate-200 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
                >
                  <Reply className="w-3.5 h-3.5 text-[#004AC6]" />
                  <span>Yanıtla</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleConvertToTask()}
                  className="px-3 py-1.5 rounded-xl border border-[#E8E8E8] dark:border-slate-700 text-xs text-[#1A1C1C] dark:text-slate-200 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  <span>Göreve Dönüştür</span>
                </button>
                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={() => void handleAiReplyDraft()}
                  className="px-3 py-1.5 rounded-xl border border-[#E8E8E8] dark:border-slate-700 text-xs text-[#1A1C1C] dark:text-slate-200 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#004AC6] dark:text-blue-400" />
                  <span>{aiLoading ? 'Taslak hazırlanıyor...' : 'CMP Intelligence Yanıt Taslağı'}</span>
                </button>
                {selected.approvalStatus === 'pending_approval' && (
                  <button
                    type="button"
                    onClick={() => void handleApprovalAction('approve')}
                    className="px-3 py-1.5 rounded-xl bg-[#004AC6] hover:bg-[#003EA6] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Gönderimi Onayla</span>
                  </button>
                )}
                {selected.approvalStatus === 'approved' && (
                  <button
                    type="button"
                    onClick={() => void handleApprovalAction('send')}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{hostingerConnected && mailConfig?.smtpConfigured ? 'SMTP ile Gönder' : 'Gönderildi Olarak İşaretle'}</span>
                  </button>
                )}
              </div>

              <div className="pt-3 border-t border-[#E8E8E8] dark:border-slate-800 space-y-2">
                <label className="block text-[11px] font-mono uppercase text-[#434655] dark:text-slate-400">
                  Ekip İçi Değerlendirme Notu
                </label>
                <textarea
                  rows={2}
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => void handleSaveNote()}
                  className="px-3 py-1.5 rounded-xl border border-[#E8E8E8] dark:border-slate-700 text-xs font-semibold text-[#1A1C1C] dark:text-slate-200 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 cursor-pointer"
                >
                  Notu Kaydet
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
