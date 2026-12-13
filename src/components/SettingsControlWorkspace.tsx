import React, { useEffect, useState } from 'react';
import { api } from '../lib/api.ts';
import { GLOBAL_ROLE_LABELS, type UserSummary } from '../domain/types.ts';
import {
  PageHeader,
  PrimaryButton,
  RoleBadge,
  SecondaryButton,
  StatusBadge,
  SurfaceCard,
} from './ui/CmpUi.tsx';

interface SettingsControlWorkspaceProps {
  currentUser?: UserSummary;
  canManageUsers?: boolean;
  darkMode?: boolean;
  onToggleDarkMode?: () => void;
  reducedMotion?: boolean;
  onToggleReducedMotion?: () => void;
  onNavigatePath?: (path: string) => void;
}

type SettingsTab = 'appearance' | 'notifications' | 'access' | 'integrations' | 'system';

export function SettingsControlWorkspace({
  currentUser,
  canManageUsers = false,
  darkMode = false,
  onToggleDarkMode,
  reducedMotion = false,
  onToggleReducedMotion,
  onNavigatePath,
}: SettingsControlWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('appearance');
  const [data, setData] = useState<any>(null);
  const [googleStatus, setGoogleStatus] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [compactDensity, setCompactDensity] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('cmp_ui_density') === 'compact';
    } catch {
      return false;
    }
  });
  const [connectSound, setConnectSound] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('cmp_connect_sound') !== 'off';
    } catch {
      return true;
    }
  });

  // Token & Webhook forms
  const [tokenName, setTokenName] = useState('');
  const [serviceAccount, setServiceAccount] = useState('external-sync');
  const [createdToken, setCreatedToken] = useState<string | null>(null);

  const [webhookName, setWebhookName] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);

  async function loadOverview() {
    setLoading(true);
    setError('');
    try {
      const [res, gw] = await Promise.all([
        api.get<any>('/settings/overview'),
        api.get<any>('/google-workspace/status').catch(() => null),
      ]);
      setData(res);
      setGoogleStatus(gw);
    } catch (err: any) {
      setError(err?.message || 'Ayarlar yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadOverview();
  }, []);

  async function saveNotificationPrefs(next: Record<string, any>) {
    try {
      const res = await api.put<{ notificationPrefs: any }>('/settings/notification-prefs', next);
      setData({ ...data, notificationPrefs: res?.notificationPrefs || next });
      setNotice('Bildirim tercihleriniz kaydedildi.');
    } catch (err: any) {
      setError(err?.message || 'Tercihler güncellenemedi.');
    }
  }

  async function togglePref(key: string) {
    if (!data?.notificationPrefs) return;
    const next = { ...data.notificationPrefs, [key]: !data.notificationPrefs[key] };
    await saveNotificationPrefs(next);
  }

  async function toggleGooglePref(key: string) {
    if (!googleStatus?.preferences) return;
    const next = { ...googleStatus.preferences, [key]: !googleStatus.preferences[key] };
    try {
      await api.put('/google-workspace/preferences', next);
      setGoogleStatus({ ...googleStatus, preferences: next });
      setNotice('Google Workspace tercihleri güncellendi.');
    } catch (err: any) {
      setError(err?.message || 'Google Workspace tercihi kaydedilemedi.');
    }
  }

  async function handleGoogleConnect() {
    setError('');
    try {
      const res = await api.get<{ url: string }>('/google-workspace/oauth/url');
      if (!res?.url) {
        setError('Google Workspace bağlantı adresi oluşturulamadı.');
        return;
      }
      // Open OAuth consent popup on user click; fallback to top-level navigation if blocked
      const popup = window.open(res.url, 'cmp_google_workspace_oauth', 'width=560,height=680');
      if (!popup) {
        window.location.href = res.url;
        return;
      }
      const onMessage = (ev: MessageEvent) => {
        if (ev.origin !== window.location.origin) return;
        if (ev.data?.type === 'GOOGLE_WORKSPACE_CONNECTED') {
          window.removeEventListener('message', onMessage);
          setNotice('Google Workspace hesabınız güvenli biçimde bağlandı.');
          void loadOverview();
        } else if (ev.data?.type === 'GOOGLE_WORKSPACE_ERROR') {
          window.removeEventListener('message', onMessage);
          setError(ev.data?.message || 'Google Workspace bağlantısı tamamlanamadı.');
        }
      };
      window.addEventListener('message', onMessage);
    } catch (err: any) {
      setError(err?.message || 'Google Workspace OAuth sunucuda henüz yapılandırılmamıştır.');
    }
  }

  async function handleGoogleBidirectionalSync() {
    setError('');
    setNotice('');
    try {
      const res = await api.post<any>('/google-workspace/calendar/sync', { direction: 'bidirectional' });
      setNotice(
        res?.message ||
          `Takvim çift yönlü eşitlendi (gönderilen: ${res?.syncedCount ?? 0}).`,
      );
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'Google Takvim senkronizasyonu tamamlanamadı.');
    }
  }

  async function handleGoogleDisconnect() {
    try {
      await api.post('/google-workspace/disconnect', {});
      setNotice('Google Workspace bağlantısı sonlandırıldı.');
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'Bağlantı sonlandırılamadı.');
    }
  }

  async function handleCreateToken(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const res = await api.post<{ token: string }>('/integrations/tokens', {
        name: tokenName,
        serviceAccount,
        scopes: ['sync:write'],
      });
      setCreatedToken(res.token);
      setTokenName('');
      setNotice('Yeni harici API anahtarı oluşturuldu. Anahtarı şimdi kopyalayın; tekrar gösterilmeyecektir.');
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'API anahtarı oluşturulamadı.');
    }
  }

  async function handleRevokeToken(id: number) {
    try {
      await api.delete(`/integrations/tokens/${id}`);
      setNotice('API anahtarı iptal edildi.');
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'API anahtarı iptal edilemedi.');
    }
  }

  async function handleCreateWebhook(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const res = await api.post<{ signingSecret: string }>('/integrations/webhooks', {
        name: webhookName,
        targetUrl: webhookUrl,
        events: ['task.created', 'event.created'],
      });
      setCreatedSecret(res.signingSecret);
      setWebhookName('');
      setWebhookUrl('');
      setNotice('HTTPS webhook ucu kaydedildi.');
      await loadOverview();
    } catch (err: any) {
      setError(err?.message || 'Webhook eklenemedi.');
    }
  }

  if (loading || !data) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-24 rounded-2xl bg-[#E8E8E8]/80 dark:bg-slate-800/60" />
        <div className="h-80 rounded-2xl bg-[#E8E8E8]/80 dark:bg-slate-800/60" />
      </div>
    );
  }

  const tabs: { id: SettingsTab; label: string; icon: string }[] = [
    { id: 'appearance', label: 'Görünüm & Erişilebilirlik', icon: 'palette' },
    { id: 'notifications', label: 'Bildirim & Oturumlar', icon: 'notifications_active' },
    { id: 'access', label: 'Hesap & Yetki Kapsamı', icon: 'admin_panel_settings' },
    { id: 'integrations', label: 'Entegrasyonlar & API', icon: 'hub' },
    ...(data.isExecutive ? [{ id: 'system' as SettingsTab, label: 'Sistem Sağlığı & Altyapı', icon: 'dns' }] : []),
  ];

  const PREF_LABELS: Record<string, { title: string; desc: string }> = {
    tasks: {
      title: 'Görev Atamaları ve Teslim Hatırlatmaları',
      desc: 'Size atanan görevler, durum değişiklikleri ve yaklaşan bitiş tarihleri.',
    },
    mentions: {
      title: 'ÇMP Connect @bahsetme ve Yanıtlar',
      desc: 'Kanallarda @tümü veya doğrudan adınızla bahsedildiğinde bildirim alın.',
    },
    announcements: {
      title: 'Resmi Kurumsal Duyurular',
      desc: 'Genel Sanat Yönetmeni, Genel Sekreterlik ve bağlı birim duyuruları.',
    },
    approvals: {
      title: 'Yürütme Kurulu ve Onay Talepleri',
      desc: 'İnceleme bekleyen bütçe, etkinlik veya görev onay akışları.',
    },
    automations: {
      title: 'Otomasyon Merkezi Uyarıları',
      desc: 'Zamanlanmış kurallar, onay kuyruğu ve hatırlatma özetleri.',
    },
  };

  const GOOGLE_PREF_LABELS: Record<string, string> = {
    calendarSync: 'Google Takvim (Calendar) çift yönlü eşzamanlama',
    meetLinks: 'Toplantılarda Google Meet bağlantısı oluşturma',
    drivePicker: 'Belge Kütüphanesi için Google Drive bağlantıları',
    docsMinutes: 'Toplantı tutanakları için Google Docs bağlantısı',
    gmailOptional: 'Opsiyonel Gmail senkronizasyonu (Hostinger kurumsal e-postasından ayrı)',
  };

  return (
    <div className="space-y-6 cmp-page-enter">
      <PageHeader
        eyebrow="ÇMP CORE · KİŞİSEL TERCİHLER VE KURUMSAL KONTROL MERKEZİ"
        title="Ayarlar & Sistem Kontrol Merkezi"
        subtitle="Görünüm, erişilebilirlik, bildirim tercihleri, hesap yetkileri, Google Workspace / Hostinger entegrasyonları ve altyapı sağlığı."
        actions={
          <div className="flex items-center gap-2">
            <StatusBadge tone="blue" label={`ÇMP Core v${data.appVersion || '2.6.0'}`} />
            <StatusBadge
              tone={data.database?.ready ? 'emerald' : 'rose'}
              label={`${data.database?.dialect === 'mysql' ? 'MySQL' : 'SQLite'} · ${data.database?.latencyMs ?? 0}ms`}
            />
          </div>
        }
      />

      {/* Modern Pill-Free Tab Strip */}
      <div className="flex flex-wrap gap-2 p-1.5 rounded-2xl bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 shadow-2xs">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer cmp-interactive ${
                active
                  ? 'bg-[#004AC6] text-white shadow-xs'
                  : 'text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800'
              }`}
            >
              <span className="material-symbols-outlined text-[17px]">{tab.icon}</span>
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="cursor-pointer opacity-70 hover:opacity-100">
            ✕
          </button>
        </div>
      )}
      {notice && (
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="cursor-pointer opacity-70 hover:opacity-100">
            ✕
          </button>
        </div>
      )}

      {/* TAB 1: APPEARANCE & ACCESSIBILITY */}
      {activeTab === 'appearance' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 cmp-stagger">
          <SurfaceCard className="lg:col-span-7 p-6 space-y-5">
            <div className="pb-3 border-b border-[#E8E8E8] dark:border-slate-800">
              <h3 className="text-base font-bold text-[#1A1C1C] dark:text-white">Arayüz & Görünüm Tercihleri</h3>
              <p className="text-xs text-[#434655] dark:text-slate-400 mt-0.5">
                Tema, hareket yoğunluğu ve ekran düzeni tercihleri bu tarayıcıda anlık uygulanır.
              </p>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-[#F9F9F9] dark:bg-slate-900/70 border border-[#E8E8E8] dark:border-slate-800">
                <div>
                  <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white">Koyu Tema (Dark Mode)</p>
                  <p className="text-xs text-[#434655] dark:text-slate-400 mt-0.5">
                    Düşük ışıkta göz yorgunluğunu azaltan yüksek kontrastlı koyu arayüz.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onToggleDarkMode?.()}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                    darkMode
                      ? 'bg-[#004AC6] text-white'
                      : 'bg-white dark:bg-slate-800 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-white'
                  }`}
                >
                  <span className="material-symbols-outlined text-[16px]">
                    {darkMode ? 'dark_mode' : 'light_mode'}
                  </span>
                  <span>{darkMode ? 'Koyu Aktif' : 'Açık Aktif'}</span>
                </button>
              </div>

              <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-[#F9F9F9] dark:bg-slate-900/70 border border-[#E8E8E8] dark:border-slate-800">
                <div>
                  <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white">
                    Azaltılmış Hareket (Erişilebilirlik)
                  </p>
                  <p className="text-xs text-[#434655] dark:text-slate-400 mt-0.5">
                    Sayfa geçişlerini ve kart mikro-animasyonlarını kapatarak sade görünüm sağlar.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onToggleReducedMotion?.()}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    reducedMotion
                      ? 'bg-[#004AC6] text-white'
                      : 'bg-white dark:bg-slate-800 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-white'
                  }`}
                >
                  {reducedMotion ? 'Azaltılmış' : 'Standart Animasyon'}
                </button>
              </div>

              <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-[#F9F9F9] dark:bg-slate-900/70 border border-[#E8E8E8] dark:border-slate-800">
                <div>
                  <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white">Yoğun Tablo & Liste Modu</p>
                  <p className="text-xs text-[#434655] dark:text-slate-400 mt-0.5">
                    Geniş veri listelerinde ekrana daha fazla kayıt sığdırır.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = !compactDensity;
                    setCompactDensity(next);
                    try {
                      window.localStorage.setItem('cmp_ui_density', next ? 'compact' : 'comfortable');
                    } catch {
                      // ignore
                    }
                    setNotice(next ? 'Yoğun görünüm tercihi kaydedildi.' : 'Ferah görünüm tercihi kaydedildi.');
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    compactDensity
                      ? 'bg-[#004AC6] text-white'
                      : 'bg-white dark:bg-slate-800 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-white'
                  }`}
                >
                  {compactDensity ? 'Yoğun' : 'Ferah'}
                </button>
              </div>
            </div>
          </SurfaceCard>

          <SurfaceCard className="lg:col-span-5 p-6 space-y-4">
            <div className="pb-3 border-b border-[#E8E8E8] dark:border-slate-800">
              <h3 className="text-base font-bold text-[#1A1C1C] dark:text-white">Hızlı Klavye Kısayolları</h3>
              <p className="text-xs text-[#434655] dark:text-slate-400 mt-0.5">
                Platform içi hızlı gezinme ve erişilebilirlik kısayolları.
              </p>
            </div>
            <div className="space-y-2.5 text-xs">
              {[
                { keys: '⌘K / Ctrl+K', label: 'Küresel arama ve hızlı geçiş paleti' },
                { keys: 'Esc', label: 'Açık bildirim paneli veya diyaloğu kapat' },
                { keys: 'Tab / Shift+Tab', label: 'Klavye odak halkasıyla erişilebilir gezinme' },
                { keys: 'Enter', label: 'Görev kontrol maddesi veya mesaj gönderimi' },
              ].map((s) => (
                <div
                  key={s.keys}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#F9F9F9] dark:bg-slate-900/70 border border-[#E8E8E8] dark:border-slate-800"
                >
                  <span className="text-[#434655] dark:text-slate-300">{s.label}</span>
                  <kbd className="font-mono text-[11px] px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-slate-200 shrink-0">
                    {s.keys}
                  </kbd>
                </div>
              ))}
            </div>
            {onNavigatePath && (
              <SecondaryButton onClick={() => onNavigatePath('/accessibility')} className="w-full justify-center">
                Erişilebilirlik & Braille Merkezini Aç →
              </SecondaryButton>
            )}
          </SurfaceCard>
        </div>
      )}

      {/* TAB 2: NOTIFICATIONS & ACTIVE SESSIONS */}
      {activeTab === 'notifications' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 cmp-stagger">
          <SurfaceCard className="lg:col-span-7 p-6 space-y-4">
            <div className="pb-3 border-b border-[#E8E8E8] dark:border-slate-800">
              <h3 className="text-base font-bold text-[#1A1C1C] dark:text-white">Kurumsal Bildirim Tercihleri</h3>
              <p className="text-xs text-[#434655] dark:text-slate-400 mt-0.5">
                Hangi kurumsal olaylarda anlık bildirim alacağınızı belirleyin.
              </p>
            </div>
            <div className="space-y-2.5">
              {Object.entries(PREF_LABELS).map(([k, meta]) => (
                <label
                  key={k}
                  className="flex items-start justify-between gap-4 p-3.5 rounded-2xl bg-[#F9F9F9] dark:bg-slate-900/70 border border-[#E8E8E8] dark:border-slate-800 cursor-pointer hover:border-[#004AC6]/40 transition-colors"
                >
                  <div>
                    <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white">{meta.title}</p>
                    <p className="text-xs text-[#434655] dark:text-slate-400 mt-0.5">{meta.desc}</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(data.notificationPrefs?.[k])}
                    onChange={() => void togglePref(k)}
                    className="mt-1 w-4 h-4 rounded accent-[#004AC6]"
                  />
                </label>
              ))}

              <div className="p-3.5 rounded-2xl bg-[#F9F9F9] dark:bg-slate-900/70 border border-[#E8E8E8] dark:border-slate-800 space-y-3">
                <label className="flex items-start justify-between gap-4 cursor-pointer">
                  <div>
                    <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white">
                      Sessiz Saatler (Otomatik Hatırlatmalar · Türkiye Saati)
                    </p>
                    <p className="text-xs text-[#434655] dark:text-slate-400 mt-0.5">
                      Belirlenen saat aralığında acil olmayan otomatik hatırlatmalar susturulur.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(data.notificationPrefs?.quietHoursEnabled)}
                    onChange={() => void togglePref('quietHoursEnabled')}
                    className="mt-1 w-4 h-4 rounded accent-[#004AC6]"
                  />
                </label>
                {Boolean(data.notificationPrefs?.quietHoursEnabled) && (
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <label className="text-xs space-y-1">
                      <span className="text-[#434655] dark:text-slate-400 block">Başlangıç</span>
                      <input
                        type="time"
                        value={data.notificationPrefs?.quietHoursStart || '22:00'}
                        onChange={(e) =>
                          void saveNotificationPrefs({
                            ...data.notificationPrefs,
                            quietHoursStart: e.target.value,
                          })
                        }
                        className="w-full h-9 px-2.5 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-white dark:bg-slate-950 text-[#1A1C1C] dark:text-slate-100 font-mono"
                      />
                    </label>
                    <label className="text-xs space-y-1">
                      <span className="text-[#434655] dark:text-slate-400 block">Bitiş</span>
                      <input
                        type="time"
                        value={data.notificationPrefs?.quietHoursEnd || '08:00'}
                        onChange={(e) =>
                          void saveNotificationPrefs({
                            ...data.notificationPrefs,
                            quietHoursEnd: e.target.value,
                          })
                        }
                        className="w-full h-9 px-2.5 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-white dark:bg-slate-950 text-[#1A1C1C] dark:text-slate-100 font-mono"
                      />
                    </label>
                  </div>
                )}
              </div>

              <label className="flex items-start justify-between gap-4 p-3.5 rounded-2xl bg-[#F9F9F9] dark:bg-slate-900/70 border border-[#E8E8E8] dark:border-slate-800 cursor-pointer">
                <div>
                  <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white">
                    ÇMP Connect Mesaj Ses Uyarısı
                  </p>
                  <p className="text-xs text-[#434655] dark:text-slate-400 mt-0.5">
                    Yeni direkt mesaj veya kanal bahsetmelerinde hafif bildirim tonu.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={connectSound}
                  onChange={() => {
                    const next = !connectSound;
                    setConnectSound(next);
                    try {
                      window.localStorage.setItem('cmp_connect_sound', next ? 'on' : 'off');
                    } catch {
                      // ignore
                    }
                  }}
                  className="mt-1 w-4 h-4 rounded accent-[#004AC6]"
                />
              </label>
            </div>
          </SurfaceCard>

          <SurfaceCard className="lg:col-span-5 p-6 space-y-4">
            <div className="pb-3 border-b border-[#E8E8E8] dark:border-slate-800">
              <h3 className="text-base font-bold text-[#1A1C1C] dark:text-white">
                Aktif Oturumlarınız ({(data.activeSessions || []).length})
              </h3>
              <p className="text-xs text-[#434655] dark:text-slate-400 mt-0.5">
                HttpOnly & SameSite güvenlik bayraklı aktif oturum belirteçleri.
              </p>
            </div>
            <div className="space-y-2.5 text-xs">
              {(data.activeSessions || []).length === 0 ? (
                <p className="text-[#434655] dark:text-slate-400">Aktif oturum kaydı bulunamadı.</p>
              ) : (
                (data.activeSessions || []).map((s: any) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between p-3.5 rounded-xl bg-[#F9F9F9] dark:bg-slate-900/70 border border-[#E8E8E8] dark:border-slate-800"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="h-2 w-2 rounded-full bg-emerald-500" />
                      <span className="font-mono font-semibold text-[#1A1C1C] dark:text-white">
                        Oturum #{s.id}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-[#434655] dark:text-slate-400">
                      Bitiş: {String(s.expires_at || '').slice(0, 16)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </SurfaceCard>
        </div>
      )}

      {/* TAB 3: ACCOUNT, ROLE & USER MANAGEMENT ACCESS */}
      {activeTab === 'access' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 cmp-stagger">
          <SurfaceCard className="lg:col-span-6 p-6 space-y-4">
            <div className="pb-3 border-b border-[#E8E8E8] dark:border-slate-800">
              <h3 className="text-base font-bold text-[#1A1C1C] dark:text-white">Mevcut Oturum & Yetki Özeti</h3>
              <p className="text-xs text-[#434655] dark:text-slate-400 mt-0.5">
                ÇMP Core üzerinde aktif rolünüz ve kayıt düzeyi erişim yetkileriniz.
              </p>
            </div>
            {currentUser && (
              <div className="space-y-3 text-xs">
                <div className="p-4 rounded-2xl bg-[#F9F9F9] dark:bg-slate-900/70 border border-[#E8E8E8] dark:border-slate-800 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-[#1A1C1C] dark:text-white">{currentUser.fullName}</p>
                    <p className="font-mono text-[#434655] dark:text-slate-400 mt-0.5">{currentUser.email}</p>
                  </div>
                  <RoleBadge globalRole={currentUser.globalRole} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-xl bg-[#F9F9F9] dark:bg-slate-900/70 border border-[#E8E8E8] dark:border-slate-800">
                    <p className="text-[#434655] dark:text-slate-400">Kurumsal Rol</p>
                    <p className="font-semibold text-[#1A1C1C] dark:text-white mt-1">
                      {GLOBAL_ROLE_LABELS[currentUser.globalRole]}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#F9F9F9] dark:bg-slate-900/70 border border-[#E8E8E8] dark:border-slate-800">
                    <p className="text-[#434655] dark:text-slate-400">Kullanıcı Yönetimi</p>
                    <p className="font-semibold mt-1 text-[#004AC6] dark:text-blue-400">
                      {canManageUsers || data.isExecutive ? 'Açma & Silme Yetkili' : 'Standart Erişim'}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </SurfaceCard>

          <SurfaceCard className="lg:col-span-6 p-6 space-y-4">
            <div className="pb-3 border-b border-[#E8E8E8] dark:border-slate-800">
              <h3 className="text-base font-bold text-[#1A1C1C] dark:text-white">
                Kullanıcı Yaşam Döngüsü & Denetim Merkezi
              </h3>
              <p className="text-xs text-[#434655] dark:text-slate-400 mt-0.5">
                Genel Sanat Yönetmeni, Genel Sekreter ve İnsan Kaynakları Birim Koordinatörü / Sorumlusu kullanıcı oluşturabilir ve kaldırabilir.
              </p>
            </div>
            <div className="space-y-3 text-xs text-[#434655] dark:text-slate-300">
              <p className="leading-relaxed">
                Her kullanıcı ekleme (<code className="font-mono">user_created</code>), rol güncelleme (
                <code className="font-mono">user_global_role_updated</code>) ve silme (
                <code className="font-mono">user_deleted</code>) işlemi geri alınamaz biçimde zaman damgalı Denetim Kayıtlarına yazılır.
              </p>
              <div className="flex flex-wrap gap-2.5 pt-2">
                {(canManageUsers || data.isExecutive) && onNavigatePath && (
                  <>
                    <PrimaryButton onClick={() => onNavigatePath('/governance')}>
                      Kullanıcıları & Birimleri Yönet →
                    </PrimaryButton>
                    <SecondaryButton onClick={() => onNavigatePath('/audit')}>
                      Denetim Kayıtlarını İncele
                    </SecondaryButton>
                  </>
                )}
                {!canManageUsers && !data.isExecutive && onNavigatePath && (
                  <SecondaryButton onClick={() => onNavigatePath(`/members/${currentUser?.id || ''}`)}>
                    Profil Sayfamı Görüntüle →
                  </SecondaryButton>
                )}
              </div>
            </div>
          </SurfaceCard>
        </div>
      )}

      {/* TAB 4: INTEGRATIONS & EXTERNAL API */}
      {activeTab === 'integrations' && (
        <div className="space-y-5 cmp-stagger">
          {/* Google Workspace Panel */}
          <SurfaceCard className="p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#E8E8E8] dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-[#1A1C1C] dark:text-white">
                  Google Workspace Entegrasyonu (Takvim, Meet, Drive, Docs)
                </h3>
                <p className="text-xs text-[#434655] dark:text-slate-400 mt-0.5">
                  Hostinger Kurumsal E-posta (<span className="font-mono">@cagdasmuzik.com</span>) sisteminden bağımsızdır. OAuth kimlik bilgileri yalnızca sunucu ortam değişkenleriyle yönetilir.
                </p>
              </div>
              <StatusBadge
                tone={googleStatus?.connected ? 'emerald' : 'neutral'}
                label={
                  googleStatus?.connected
                    ? `Bağlı (${googleStatus.accountEmail || 'Google Hesabı'})`
                    : googleStatus?.oauthConfigured
                      ? 'OAuth Hazır · Kullanıcı Bağlantısı Bekliyor'
                      : 'Sunucu OAuth Değişkenleri Bekleniyor'
                }
              />
            </div>

            {!googleStatus?.oauthConfigured && (
              <div className="p-3.5 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-800 text-xs text-[#434655] dark:text-slate-300 leading-relaxed">
                Canlı Google Workspace bağlantısı için sunucuda{' '}
                <code className="font-mono font-semibold">GOOGLE_CLIENT_ID</code>,{' '}
                <code className="font-mono font-semibold">GOOGLE_CLIENT_SECRET</code> ve{' '}
                <code className="font-mono font-semibold">GOOGLE_WORKSPACE_REDIRECT_URI</code> tanımlanmalıdır. Bu aşamaya kadar toplantı ve belgelerde doğrulanmış Google Meet / Docs / Drive HTTPS bağlantıları kullanılabilir.
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {Object.entries(GOOGLE_PREF_LABELS).map(([k, label]) => (
                <label
                  key={k}
                  className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-800 cursor-pointer"
                >
                  <span className="text-xs text-[#1A1C1C] dark:text-slate-200">{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(googleStatus?.preferences?.[k])}
                    onChange={() => void toggleGooglePref(k)}
                    className="w-4 h-4 rounded accent-[#004AC6]"
                  />
                </label>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-[11px] text-[#434655] dark:text-slate-400">
                Google ile Giriş ve Google Workspace bağlantısı birbirinden ayrıdır; Hostinger Kurumsal E-posta etkilenmez.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {googleStatus?.connected ? (
                  <>
                    <PrimaryButton type="button" onClick={() => void handleGoogleBidirectionalSync()}>
                      Takvimi Çift Yönlü Eşitle
                    </PrimaryButton>
                    <SecondaryButton onClick={() => void handleGoogleDisconnect()}>
                      Google Bağlantısını Kes
                    </SecondaryButton>
                  </>
                ) : (
                  <PrimaryButton
                    type="button"
                    disabled={!googleStatus?.oauthConfigured}
                    onClick={() => void handleGoogleConnect()}
                  >
                    {googleStatus?.oauthConfigured ? 'Google Workspace Bağla' : 'OAuth Yapılandırması Bekleniyor'}
                  </PrimaryButton>
                )}
              </div>
            </div>
          </SurfaceCard>

          {/* Executive API Tokens & Webhooks */}
          {data.isExecutive && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <SurfaceCard className="p-6 space-y-4">
                <div>
                  <h3 className="text-base font-bold text-[#1A1C1C] dark:text-white">
                    Harici CMP API Anahtarları (<code className="font-mono text-xs">/api/external/v1/sync</code>)
                  </h3>
                  <p className="text-xs text-[#434655] dark:text-slate-400 mt-0.5">
                    Bearer token, HMAC-SHA256 imza (X-CMP-Signature) ve Idempotency-Key ile güvenli senkronizasyon.
                  </p>
                </div>

                {createdToken && (
                  <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs">
                    <div className="font-bold text-amber-900 dark:text-amber-200 mb-1">
                      Yeni API Anahtarı (yalnızca bu kez gösterilir):
                    </div>
                    <code className="block font-mono text-[#1A1C1C] dark:text-white break-all select-all">
                      {createdToken}
                    </code>
                  </div>
                )}

                <form onSubmit={handleCreateToken} className="space-y-2.5 text-xs">
                  <input
                    required
                    value={tokenName}
                    onChange={(e) => setTokenName(e.target.value)}
                    placeholder="Anahtar adı (örn. Web Sitesi Etkinlik Senkronizasyonu)"
                    className="w-full h-10 px-3 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-[#1A1C1C] dark:text-slate-100"
                  />
                  <div className="flex gap-2">
                    <input
                      value={serviceAccount}
                      onChange={(e) => setServiceAccount(e.target.value)}
                      placeholder="Servis hesabı"
                      className="flex-1 h-10 px-3 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 font-mono text-[#1A1C1C] dark:text-slate-100"
                    />
                    <PrimaryButton type="submit">Anahtar Üret</PrimaryButton>
                  </div>
                </form>

                {(data.apiTokens || []).length > 0 && (
                  <div className="divide-y divide-[#E8E8E8] dark:divide-slate-800 text-xs">
                    {data.apiTokens.map((t: any) => (
                      <div key={t.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <p className="font-semibold text-[#1A1C1C] dark:text-white">{t.name}</p>
                          <p className="font-mono text-[11px] text-[#434655] dark:text-slate-400">
                            {t.tokenPrefix}… · {t.serviceAccount}
                          </p>
                        </div>
                        {t.isRevoked ? (
                          <StatusBadge tone="rose" label="İptal" />
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleRevokeToken(t.id)}
                            className="text-rose-600 hover:underline font-semibold cursor-pointer"
                          >
                            İptal Et
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </SurfaceCard>

              <SurfaceCard className="p-6 space-y-4">
                <div>
                  <h3 className="text-base font-bold text-[#1A1C1C] dark:text-white">Giden HTTPS Webhook Uçları</h3>
                  <p className="text-xs text-[#434655] dark:text-slate-400 mt-0.5">
                    SSRF korumalı, yalnızca genel HTTPS uçlarına HMAC imzalı olay bildirimi gönderir.
                  </p>
                </div>

                {createdSecret && (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 text-xs font-mono break-all">
                    İmza Anahtarı: {createdSecret}
                  </div>
                )}

                <form onSubmit={handleCreateWebhook} className="space-y-2.5 text-xs">
                  <input
                    required
                    value={webhookName}
                    onChange={(e) => setWebhookName(e.target.value)}
                    placeholder="Webhook adı"
                    className="w-full h-10 px-3 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-[#1A1C1C] dark:text-slate-100"
                  />
                  <div className="flex gap-2">
                    <input
                      required
                      type="url"
                      value={webhookUrl}
                      onChange={(e) => setWebhookUrl(e.target.value)}
                      placeholder="https://servis.cagdasmuzik.com/webhook"
                      className="flex-1 h-10 px-3 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 font-mono text-[#1A1C1C] dark:text-slate-100"
                    />
                    <PrimaryButton type="submit">Ekle</PrimaryButton>
                  </div>
                </form>

                {(data.webhooks || []).length > 0 && (
                  <div className="space-y-2 text-xs">
                    {data.webhooks.map((w: any) => (
                      <div
                        key={w.id}
                        className="flex items-center justify-between p-3 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-800"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-[#1A1C1C] dark:text-white truncate">{w.name}</p>
                          <p className="font-mono text-[11px] text-[#434655] truncate">{w.targetUrl}</p>
                        </div>
                        <StatusBadge tone="emerald" label="HTTPS" />
                      </div>
                    ))}
                  </div>
                )}
              </SurfaceCard>
            </div>
          )}
        </div>
      )}

      {/* TAB 5: SYSTEM HEALTH & INFRASTRUCTURE (Executive only) */}
      {activeTab === 'system' && data.isExecutive && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 cmp-stagger">
          <SurfaceCard className="p-6 space-y-4">
            <h3 className="text-base font-bold text-[#1A1C1C] dark:text-white">Veritabanı & Migrasyon Durumu</h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-800">
                <div className="text-[#434655] dark:text-slate-400">Aktif Motor</div>
                <div className="font-bold text-sm text-[#1A1C1C] dark:text-white mt-0.5">
                  {data.database?.dialect === 'mysql' ? 'Hostinger MySQL' : 'Yerel SQLite (Dev)'}
                </div>
                {data.database?.serverVersion && (
                  <div className="text-[11px] font-mono text-[#434655] mt-0.5 truncate">
                    {data.database.serverVersion}
                  </div>
                )}
              </div>
              <div className="p-3.5 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-800">
                <div className="text-[#434655] dark:text-slate-400">Bağlantı & Gecikme</div>
                <div
                  className={`font-bold text-sm mt-0.5 ${
                    data.database?.ready ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {data.database?.ready ? `Sağlıklı (${data.database.latencyMs ?? 0}ms)` : 'Bağlantı Hatası'}
                </div>
                <div className="text-[11px] font-mono text-[#434655] mt-0.5">
                  Üretim Hedefi: MySQL (InnoDB)
                </div>
              </div>
            </div>

            <div className="text-xs text-[#434655] dark:text-slate-400 space-y-1.5 pt-2 border-t border-[#E8E8E8] dark:border-slate-800">
              <div className="font-semibold text-[#1A1C1C] dark:text-white">
                Uygulanan Şema Migrasyonları ({(data.migrations || []).length})
              </div>
              {(data.migrations || []).map((m: any) => (
                <div
                  key={m.version}
                  className="font-mono text-[11px] flex justify-between px-2.5 py-1.5 rounded-lg bg-[#F9F9F9] dark:bg-slate-900"
                >
                  <span className="font-semibold text-[#1A1C1C] dark:text-slate-200">{m.version}</span>
                  <span>{m.applied_at}</span>
                </div>
              ))}
            </div>
          </SurfaceCard>

          <SurfaceCard className="p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-[#1A1C1C] dark:text-white">
                Üretim Ortamı &amp; Güvenlik Kontrol Matrisi
              </h3>
              {data.envAudit && (
                <StatusBadge
                  tone={data.envAudit.readyForProduction ? 'emerald' : 'amber'}
                  label={
                    data.envAudit.readyForProduction
                      ? 'Üretime Hazır'
                      : `Geliştirme / ${data.envAudit.requiredMissingCount} Zorunlu Eksik`
                  }
                />
              )}
            </div>
            <div className="space-y-2 text-xs">
              {(data.envAudit?.items || []).map((item: any) => (
                <div
                  key={item.key}
                  className="flex items-start justify-between gap-3 p-3 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-800"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[#1A1C1C] dark:text-slate-200 font-semibold">{item.label}</span>
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {item.category === 'required_prod'
                          ? 'Üretimde Zorunlu'
                          : item.category === 'recommended'
                            ? 'Cron İçin Önerilen'
                            : 'İsteğe Bağlı'}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#434655] dark:text-slate-400 mt-1">{item.detail}</p>
                  </div>
                  <StatusBadge
                    tone={item.status === 'ok' ? 'emerald' : item.status === 'missing' ? 'rose' : 'amber'}
                    label={item.defined ? 'Tanımlı' : 'Tanımlı Değil'}
                  />
                </div>
              ))}
              <div className="flex items-center justify-between p-3 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-800">
                <span className="text-[#1A1C1C] dark:text-slate-200 font-medium">
                  Mesaj &amp; Veri Şifreleme ({data.encryption?.algorithm || 'AES-256-GCM'})
                </span>
                <StatusBadge
                  tone={data.encryption?.active ? 'emerald' : 'neutral'}
                  label={data.encryption?.usingEnvKey ? 'Aktif (ENCRYPTION_KEY)' : 'Aktif (Geliştirme Anahtarı)'}
                />
              </div>
            </div>
            {data.envAudit?.googleRedirectUris && (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/80 border border-[#E8E8E8] dark:border-slate-800 text-[11px] space-y-1">
                <p className="font-semibold text-[#1A1C1C] dark:text-slate-200">
                  Google Cloud Console Üretim Yönlendirme Adresleri:
                </p>
                <p className="font-mono text-[#434655] dark:text-slate-400 break-all">
                  Oturum: {data.envAudit.googleRedirectUris.productionSignIn}
                </p>
                <p className="font-mono text-[#434655] dark:text-slate-400 break-all">
                  Workspace: {data.envAudit.googleRedirectUris.productionWorkspace}
                </p>
              </div>
            )}
            <div className="p-3.5 rounded-xl bg-[#0C1527] text-slate-200 text-[11px] font-mono space-y-1">
              <p className="text-blue-300 font-semibold">Hostinger Yedekleme, Migrasyon &amp; Cron Komutları:</p>
              <p>npx tsx scripts/db-backup.ts --print-mysql-plan</p>
              <p>npm run db:migrate &amp;&amp; npm run db:verify-mysql</p>
              <p>*/15 * * * * npm run cron:run</p>
            </div>
          </SurfaceCard>
        </div>
      )}
    </div>
  );
}
