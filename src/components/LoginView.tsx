import React, { useState } from 'react';
import { api, setStoredToken } from '../lib/api.ts';
import { CmpBrandLogo } from './CmpBrandLogo.tsx';

interface AuthStatus {
  initialized: boolean;
  googleOAuthConfigured?: boolean;
  appleOAuthConfigured?: boolean;
  version?: string;
}

interface LoginViewProps {
  authStatus: AuthStatus;
  onAuthenticated: () => Promise<void>;
}

type PortalMode = 'login' | 'bootstrap' | 'invite' | 'forgot' | 'reset';
type RoleTab = 'staff' | 'musician';
type Lang = 'tr' | 'en';
type LegalDocKey = 'support' | 'privacy' | 'terms' | 'kvkk' | null;

const CONCERT_PHOTO_URL =
  'https://lh3.googleusercontent.com/aida-public/AB6AXuAaHk46mC4EXiEvEDYEuJF2P7JOyotZi1KQH5BUYiyrxAulFUfdcsNHufx809IPGyzpFsW9_tZm82HMI_N2zIMQdS16NVyEOto7HK7QtSt53fZhIVr93yDyAOW1OIASk7XoggWScywWEefdTOuQf4mJutm9-mj04ADS0-nqn7AYqZoLpdDApyyevHqPn_BOtlvJwUJjmjZ2yiopR8hn020QKJ2iVam7inrREkc3eifqHpuLv4zF5B8hdA';

const COPY: Record<
  Lang,
  {
    brand: string;
    support: string;
    liveBadge: string;
    quote: string;
    portalTag: string;
    welcome: string;
    subtitleStaff: string;
    subtitleMusician: string;
    tabStaff: string;
    tabMusician: string;
    emailLabel: string;
    emailPlaceholder: string;
    passwordLabel: string;
    passwordPlaceholder: string;
    forgot: string;
    rememberMe: string;
    loginCta: string;
    loggingIn: string;
    orDivider: string;
    googleCta: string;
    appleCta: string;
    invitePrompt: string;
    inviteCta: string;
    backToLogin: string;
    bootstrapTitle: string;
    bootstrapDesc: string;
    bootstrapCta: string;
    fullNameLabel: string;
    titleLabel: string;
    inviteTokenLabel: string;
    copyright: (year: number) => string;
    privacy: string;
    terms: string;
    kvkk: string;
    contactSupport: string;
  }
> = {
  tr: {
    brand: 'Çağdaş Müzik Platformu',
    support: 'Destek',
    liveBadge: 'Canlı İcra & Konser Kaydı',
    quote:
      '“Yarının sanatına atılacak her imza, yalnızca bugünün cesaretiyle mümkündür. Biz bu cesareti, müziğin tam kalbinden alıyoruz.”',
    portalTag: 'GİRİŞ PORTALI',
    welcome: 'Hoş Geldiniz',
    subtitleStaff: 'Çağdaş Müzik Platformu çalışma alanına erişim sağlayın.',
    subtitleMusician: 'Çağdaş Müzik Platformu çalışma alanına erişim sağlayın.',
    tabStaff: 'Yetkili Girişi',
    tabMusician: 'Müzisyen Girişi',
    emailLabel: 'E-posta veya Kullanıcı Kodu',
    emailPlaceholder: 'ornek@cagdasmuzik.com',
    passwordLabel: 'Şifre',
    passwordPlaceholder: 'Şifrenizi giriniz',
    forgot: 'Şifremi Unuttum?',
    rememberMe: 'Beni Hatırla',
    loginCta: 'Giriş Yap',
    loggingIn: 'Doğrulanıyor...',
    orDivider: 'veya',
    googleCta: 'Google ile Giriş',
    appleCta: 'Apple ile Giriş',
    invitePrompt: 'Kurumsal davet kodunuz mu var?',
    inviteCta: 'Davet ile Hesap Etkinleştir',
    backToLogin: 'Giriş ekranına dön',
    bootstrapTitle: 'Kurumsal İlk Kurulum',
    bootstrapDesc:
      'Sistemde henüz kayıtlı kullanıcı yok. İlk Genel Sanat Yönetmeni hesabını oluşturarak ÇMP Core çalışma alanını başlatın.',
    bootstrapCta: 'Çalışma Alanını Başlat',
    fullNameLabel: 'Ad Soyad',
    titleLabel: 'Kurumsal Unvan',
    inviteTokenLabel: 'Davet Kodu',
    copyright: (year) => `© ${year} Çağdaş Müzik Platformu (ÇMP). Tüm hakları saklıdır.`,
    privacy: 'Gizlilik Politikası',
    terms: 'Kullanım Şartları',
    kvkk: 'KVKK Bildirimi',
    contactSupport: 'İletişim & Destek',
  },
  en: {
    brand: 'Çağdaş Müzik Platformu',
    support: 'Support',
    liveBadge: 'Live Performance & Concert Recording',
    quote:
      '“Every signature on tomorrow’s art is only possible through today’s courage. We draw that courage straight from the heart of music.”',
    portalTag: 'ACCESS PORTAL',
    welcome: 'Welcome Back',
    subtitleStaff: 'Access the Contemporary Music Platform workspace.',
    subtitleMusician: 'Access the Contemporary Music Platform workspace.',
    tabStaff: 'Executive & Staff',
    tabMusician: 'Musician Portal',
    emailLabel: 'Email or Member ID',
    emailPlaceholder: 'name@cagdasmuzik.com',
    passwordLabel: 'Password',
    passwordPlaceholder: 'Enter your password',
    forgot: 'Forgot Password?',
    rememberMe: 'Remember Me',
    loginCta: 'Sign In',
    loggingIn: 'Verifying...',
    orDivider: 'or',
    googleCta: 'Sign in with Google',
    appleCta: 'Sign in with Apple',
    invitePrompt: 'Have an institutional invitation code?',
    inviteCta: 'Activate Account with Invite',
    backToLogin: 'Back to Sign In',
    bootstrapTitle: 'Initial Institutional Setup',
    bootstrapDesc:
      'No users exist yet. Create the founding General Artistic Director account to initialize ÇMP Core.',
    bootstrapCta: 'Initialize Workspace',
    fullNameLabel: 'Full Name',
    titleLabel: 'Institutional Title',
    inviteTokenLabel: 'Invitation Token',
    copyright: (year) => `© ${year} Çağdaş Müzik Platformu (ÇMP). All rights reserved.`,
    privacy: 'Privacy Policy',
    terms: 'Terms of Use',
    kvkk: 'KVKK Notice',
    contactSupport: 'Contact & Support',
  },
};

const LEGAL_TEXTS: Record<Exclude<LegalDocKey, null>, { title: string; body: string }> = {
  support: {
    title: 'İletişim & Teknik Destek',
    body: 'ÇMP Core yalnızca davetli Çağdaş Müzik Platformu üyelerine ve Ensemble Consensus müzisyenlerine açıktır. Hesap daveti, birim erişimi veya teknik destek için Genel Sekreterlik ile iletişime geçiniz.',
  },
  privacy: {
    title: 'Gizlilik Politikası',
    body: 'Tüm oturum çerezleri HttpOnly ve güvenlik bayraklarıyla korunur. Kurum içi belgeler, partisyonlar ve mesajlar yalnızca yetkili birim ve rollerle paylaşılır; üçüncü taraflara aktarılmaz.',
  },
  terms: {
    title: 'Kullanım Şartları',
    body: 'Bu çalışma alanı Çağdaş Müzik Platformu’nun idari, sanatsal ve organizasyonel süreçlerinin yürütülmesi içindir. Hesap bilgilerinizi başkalarıyla paylaşmayınız ve gizli belgeleri kurum dışına çıkarmayınız.',
  },
  kvkk: {
    title: 'KVKK Aydınlatma Bildirimi',
    body: '6698 sayılı Kişisel Verilerin Korunması Kanunu uyarınca ad-soyad, e-posta, iletişim ve görev kayıtlarınız yalnızca dernek içi organizasyon ve iletişim faaliyetlerinin yürütülmesi amacıyla işlenir.',
  },
};

export function LoginView({ authStatus, onAuthenticated }: LoginViewProps) {
  const [lang, setLang] = useState<Lang>('tr');
  const [roleTab, setRoleTab] = useState<RoleTab>('staff');
  const [mode, setMode] = useState<PortalMode>(authStatus.initialized ? 'login' : 'bootstrap');

  // Form states — intentionally EMPTY by default (never prefilled with demo credentials)
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [title, setTitle] = useState('Genel Sanat Yönetmeni');
  const [inviteToken, setInviteToken] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [photoFailed, setPhotoFailed] = useState(false);
  const [legalModal, setLegalModal] = useState<LegalDocKey>(null);

  const t = COPY[lang];
  const currentYear = new Date().getFullYear();

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setInfo('');
    setSubmitting(true);
    try {
      const res = await api.post<{ token?: string }>('/auth/login', {
        email: email.trim(),
        password,
        rememberMe,
        loginContext: roleTab,
      });
      if (res?.token) setStoredToken(res.token);
      await onAuthenticated();
    } catch (err: any) {
      setError(err?.message || 'Giriş yapılamadı. E-posta ve şifrenizi kontrol ediniz.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleBootstrap(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setInfo('');
    setSubmitting(true);
    try {
      const res = await api.post<{ token?: string }>('/auth/bootstrap', {
        fullName: fullName.trim(),
        email: email.trim(),
        password,
        title: title.trim() || 'Genel Sanat Yönetmeni',
      });
      if (res?.token) setStoredToken(res.token);
      await onAuthenticated();
    } catch (err: any) {
      setError(err?.message || 'İlk kurulum tamamlanamadı.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAcceptInvite(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setInfo('');
    setSubmitting(true);
    try {
      const res = await api.post<{ token?: string }>('/auth/accept-invite', {
        token: inviteToken.trim(),
        fullName: fullName.trim(),
        password,
      });
      if (res?.token) setStoredToken(res.token);
      await onAuthenticated();
    } catch (err: any) {
      setError(err?.message || 'Davet aktivasyonu başarısız oldu.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleForgot(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setInfo('');
    setSubmitting(true);
    try {
      const res = await api.post<{ message: string; devResetToken?: string }>('/auth/forgot-password', {
        email: email.trim(),
      });
      setInfo(
        res.devResetToken
          ? `${res.message} (Geliştirme sıfırlama kodu: ${res.devResetToken})`
          : res.message,
      );
      if (res.devResetToken) {
        setResetToken(res.devResetToken);
        setMode('reset');
      }
    } catch (err: any) {
      setError(err?.message || 'Şifre sıfırlama talebi gönderilemedi.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setInfo('');
    setSubmitting(true);
    try {
      await api.post('/auth/reset-password', {
        token: resetToken.trim(),
        newPassword: password,
      });
      setInfo('Şifreniz güncellendi. Yeni şifrenizle giriş yapabilirsiniz.');
      setPassword('');
      setMode('login');
    } catch (err: any) {
      setError(err?.message || 'Şifre güncellenemedi.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleOAuthClick(provider: 'google' | 'apple') {
    setError('');
    if (provider === 'google' && authStatus.googleOAuthConfigured) {
      window.location.href = '/api/auth/google';
      return;
    }
    if (provider === 'apple' && authStatus.appleOAuthConfigured) {
      window.location.href = '/api/auth/apple';
      return;
    }
    setInfo(
      provider === 'google'
        ? lang === 'tr'
          ? 'Google ile Giriş şu an sunucu ortamında yapılandırılmamış (GOOGLE_CLIENT_ID eksik). Kurumsal e-posta ve şifrenizle giriş yapabilirsiniz.'
          : 'Google Sign-In is not configured on this server yet. Please sign in with your institutional email and password.'
        : lang === 'tr'
          ? 'Apple ile Giriş şu an sunucu ortamında yapılandırılmamış (APPLE_CLIENT_ID eksik). Kurumsal e-posta ve şifrenizle giriş yapabilirsiniz.'
          : 'Apple Sign-In is not configured on this server yet. Please sign in with your institutional email and password.',
    );
  }

  return (
    <div className="font-login bg-slate-900 text-slate-800 antialiased min-h-[100dvh] lg:h-[100dvh] lg:overflow-hidden w-full flex flex-col justify-between overflow-x-hidden selection:bg-blue-600 selection:text-white">
      {/* Ana Bölünmüş Gövde (50/50 Split Layout — 100dvh sıfır dış kaydırma) */}
      <div className="w-full flex-1 flex flex-col lg:flex-row min-h-0 lg:overflow-hidden">
        {/* SOL PANEL: Koyu Lacivert / Gece Mavisi (#0c1527) (50% Genişlik) */}
        <section className="relative w-full lg:w-1/2 bg-[#0c1527] text-white flex flex-col justify-between p-5 sm:p-8 lg:px-11 lg:py-7 border-b lg:border-b-0 lg:border-r border-slate-800/80 overflow-hidden">
          {/* Arka Plan Zarafet Işıltıları & Nota Çizgileri */}
          <div className="absolute inset-0 pointer-events-none score-lines opacity-60" />
          <div className="absolute -right-20 -bottom-20 w-96 h-96 bg-blue-600/10 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute top-10 -left-20 w-80 h-80 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />

          {/* Sol Üst: Resmî Çağdaş Müzik Platformu Logosu & Destek Butonu */}
          <div className="relative z-10 flex items-center justify-between gap-4 shrink-0">
            <CmpBrandLogo variant="full" tone="on-dark" className="h-[52px] sm:h-[60px] w-auto shrink-0" />
            <button
              type="button"
              onClick={() => setLegalModal('support')}
              className="text-slate-300 hover:text-white transition-all text-[12px] flex items-center gap-1.5 font-medium bg-slate-800/60 hover:bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-700/60 shadow-sm shrink-0 cursor-pointer cmp-interactive"
            >
              <span className="material-symbols-outlined text-[16px] text-blue-400">help_outline</span>
              <span>{t.support}</span>
            </button>
          </div>

          {/* Sol Orta: Canlı Performans Konser Görseli ve Kurumsal Alıntı */}
          <div className="relative z-10 my-auto py-4 lg:py-3 flex flex-col items-center cmp-enter">
            {/* Canlı Konser Görseli Kartı */}
            <div className="w-full max-w-[460px] rounded-2xl overflow-hidden border border-white/10 shadow-2xl shadow-black/75 bg-slate-950/60 p-1.5 backdrop-blur-md group relative">
              <div className="overflow-hidden rounded-xl aspect-[16/9] max-h-[300px] relative bg-slate-900">
                {!photoFailed ? (
                  <img
                    alt="Çağdaş Müzik Platformu canlı orkestra konseri"
                    className="w-full h-full object-cover object-center transform transition-transform duration-700 group-hover:scale-105"
                    src={CONCERT_PHOTO_URL}
                    onError={() => setPhotoFailed(true)}
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-slate-900 via-[#101c38] to-slate-950">
                    <span className="material-symbols-outlined text-5xl text-blue-400/60">music_note</span>
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#0c1527]/75 via-transparent to-transparent" />
              </div>
            </div>

            {/* İtalik Kurumsal Alıntı */}
            <div className="mt-5 w-full max-w-[460px] text-center px-2">
              <div className="min-h-[82px] flex items-center justify-center">
                <p className="text-[13.5px] sm:text-[15px] font-light italic leading-relaxed text-slate-200 tracking-wide">
                  {t.quote}
                </p>
              </div>
              <div className="mt-2.5 flex items-center justify-center gap-2 text-[11.5px] text-blue-300/80 font-medium">
                <span className="h-px w-6 bg-blue-500/40" />
                <span>{t.brand}</span>
                <span className="h-px w-6 bg-blue-500/40" />
              </div>
            </div>
          </div>

          <div className="relative z-10 hidden lg:block h-1 shrink-0" />
        </section>

        {/* SAĞ PANEL: Açık, Ferah Beyaz/Yumuşak Gri Zemin (50% Genişlik) */}
        <main className="w-full lg:w-1/2 bg-[#F9FAFB] flex flex-col justify-center p-5 sm:p-8 lg:px-12 lg:py-6 lg:overflow-y-auto">
          <div className="w-full max-w-[420px] mx-auto cmp-enter">
            {/* Sağ Üst: Portal Etiketi ve Dil Seçimi */}
            <div className="flex items-center justify-between mb-4 select-none">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-600 shadow-sm shadow-blue-500/40" />
                <span className="text-[11.5px] font-semibold text-slate-600 uppercase tracking-widest">
                  {t.portalTag}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-slate-600 shrink-0">
                <button
                  type="button"
                  onClick={() => setLang('tr')}
                  className={`min-w-[34px] text-center px-2 py-0.5 rounded-md border transition-colors cursor-pointer ${
                    lang === 'tr'
                      ? 'text-blue-600 bg-white border-slate-200 shadow-2xs'
                      : 'border-transparent hover:text-blue-600'
                  }`}
                >
                  TR
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  className={`min-w-[34px] text-center px-2 py-0.5 rounded-md border transition-colors cursor-pointer ${
                    lang === 'en'
                      ? 'text-blue-600 bg-white border-slate-200 shadow-2xs'
                      : 'border-transparent hover:text-blue-600'
                  }`}
                >
                  EN
                </button>
              </div>
            </div>

            {/* Bildirim / Hata Alanı */}
            {error && (
              <div
                role="alert"
                className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[12.5px] text-rose-700 leading-relaxed"
              >
                {error}
              </div>
            )}
            {info && (
              <div
                role="status"
                className="mb-5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 text-[12.5px] text-blue-800 leading-relaxed"
              >
                {info}
              </div>
            )}

            {/* İLK KURULUM MODU (yalnızca DB'de hiç kullanıcı yoksa) */}
            {mode === 'bootstrap' && !authStatus.initialized ? (
              <div>
                <div className="mb-6">
                  <h1 className="text-[26px] font-bold text-slate-900 tracking-tight leading-tight">
                    {t.bootstrapTitle}
                  </h1>
                  <p className="text-[13px] text-slate-500 mt-1.5 leading-relaxed">{t.bootstrapDesc}</p>
                </div>

                <form className="space-y-4" onSubmit={handleBootstrap}>
                  <div>
                    <label className="block text-[12.5px] font-semibold text-slate-700 mb-1.5" htmlFor="boot-name">
                      {t.fullNameLabel}
                    </label>
                    <input
                      id="boot-name"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Ad Soyad"
                      className="w-full h-11 px-3.5 text-[13px] bg-white border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[12.5px] font-semibold text-slate-700 mb-1.5" htmlFor="boot-title">
                      {t.titleLabel}
                    </label>
                    <input
                      id="boot-title"
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full h-11 px-3.5 text-[13px] bg-white border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[12.5px] font-semibold text-slate-700 mb-1.5" htmlFor="boot-email">
                      {t.emailLabel}
                    </label>
                    <input
                      id="boot-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={t.emailPlaceholder}
                      className="w-full h-11 px-3.5 text-[13px] bg-white border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[12.5px] font-semibold text-slate-700 mb-1.5" htmlFor="boot-pass">
                      {t.passwordLabel} (min. 8)
                    </label>
                    <input
                      id="boot-pass"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={t.passwordPlaceholder}
                      className="w-full h-11 px-3.5 text-[13px] bg-white border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-11 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-semibold text-[13.5px] rounded-xl transition-all flex items-center justify-center gap-2 shadow-md shadow-blue-500/25 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[19px]">rocket_launch</span>
                    <span>{submitting ? t.loggingIn : t.bootstrapCta}</span>
                  </button>
                </form>
              </div>
            ) : mode === 'invite' ? (
              <div>
                <div className="mb-6">
                  <h1 className="text-[25px] font-bold text-slate-900 tracking-tight leading-tight">
                    {t.inviteCta}
                  </h1>
                  <p className="text-[13px] text-slate-500 mt-1.5">
                    Genel Sekreterlik tarafından iletilen davet koduyla hesabınızı etkinleştirin.
                  </p>
                </div>
                <form className="space-y-4" onSubmit={handleAcceptInvite}>
                  <div>
                    <label className="block text-[12.5px] font-semibold text-slate-700 mb-1.5" htmlFor="inv-token">
                      {t.inviteTokenLabel}
                    </label>
                    <input
                      id="inv-token"
                      type="text"
                      required
                      value={inviteToken}
                      onChange={(e) => setInviteToken(e.target.value)}
                      placeholder="Davet kodu"
                      className="w-full h-11 px-3.5 text-[13px] font-mono bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[12.5px] font-semibold text-slate-700 mb-1.5" htmlFor="inv-name">
                      {t.fullNameLabel}
                    </label>
                    <input
                      id="inv-name"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Ad Soyad"
                      className="w-full h-11 px-3.5 text-[13px] bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[12.5px] font-semibold text-slate-700 mb-1.5" htmlFor="inv-pass">
                      {t.passwordLabel} (min. 8)
                    </label>
                    <input
                      id="inv-pass"
                      type="password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={t.passwordPlaceholder}
                      className="w-full h-11 px-3.5 text-[13px] bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-11 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-[13.5px] rounded-xl transition-all flex items-center justify-center gap-2 shadow-md shadow-blue-500/25 cursor-pointer"
                  >
                    <span>{submitting ? t.loggingIn : t.inviteCta}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setInfo('');
                      setMode('login');
                    }}
                    className="w-full text-center text-[12.5px] text-blue-600 hover:text-blue-700 font-medium pt-1 cursor-pointer"
                  >
                    ← {t.backToLogin}
                  </button>
                </form>
              </div>
            ) : mode === 'forgot' ? (
              <div>
                <div className="mb-6">
                  <h1 className="text-[25px] font-bold text-slate-900 tracking-tight leading-tight">
                    Şifre Sıfırlama
                  </h1>
                  <p className="text-[13px] text-slate-500 mt-1.5">
                    Kayıtlı kurumsal e-posta adresinizi girin; sıfırlama talimatı hazırlanacaktır.
                  </p>
                </div>
                <form className="space-y-4" onSubmit={handleForgot}>
                  <div>
                    <label className="block text-[12.5px] font-semibold text-slate-700 mb-1.5" htmlFor="forgot-email">
                      {t.emailLabel}
                    </label>
                    <input
                      id="forgot-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={t.emailPlaceholder}
                      className="w-full h-11 px-3.5 text-[13px] bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-11 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-[13.5px] rounded-xl transition-all cursor-pointer"
                  >
                    Sıfırlama Talebi Oluştur
                  </button>
                  <div className="flex items-center justify-between text-[12px] pt-1">
                    <button
                      type="button"
                      onClick={() => setMode('login')}
                      className="text-blue-600 hover:text-blue-700 font-medium cursor-pointer"
                    >
                      ← {t.backToLogin}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('reset')}
                      className="text-slate-600 hover:text-slate-900 font-medium cursor-pointer"
                    >
                      Kodum var →
                    </button>
                  </div>
                </form>
              </div>
            ) : mode === 'reset' ? (
              <div>
                <div className="mb-6">
                  <h1 className="text-[25px] font-bold text-slate-900 tracking-tight leading-tight">
                    Yeni Şifre Belirle
                  </h1>
                  <p className="text-[13px] text-slate-500 mt-1.5">
                    Sıfırlama kodunuzu ve yeni şifrenizi girin.
                  </p>
                </div>
                <form className="space-y-4" onSubmit={handleResetPassword}>
                  <div>
                    <label className="block text-[12.5px] font-semibold text-slate-700 mb-1.5" htmlFor="reset-code">
                      Sıfırlama Kodu
                    </label>
                    <input
                      id="reset-code"
                      type="text"
                      required
                      value={resetToken}
                      onChange={(e) => setResetToken(e.target.value)}
                      className="w-full h-11 px-3.5 text-[13px] font-mono bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[12.5px] font-semibold text-slate-700 mb-1.5" htmlFor="reset-pass">
                      Yeni Şifre (min. 8)
                    </label>
                    <input
                      id="reset-pass"
                      type="password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full h-11 px-3.5 text-[13px] bg-white border border-slate-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-11 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-[13.5px] rounded-xl transition-all cursor-pointer"
                  >
                    Şifreyi Güncelle
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('login')}
                    className="w-full text-center text-[12.5px] text-blue-600 hover:text-blue-700 font-medium cursor-pointer"
                  >
                    ← {t.backToLogin}
                  </button>
                </form>
              </div>
            ) : (
              /* STANDART GİRİŞ FORMU (Referans HTML ile birebir tasarım) */
              <>
                {/* Başlık ve Karşılama */}
                <div className="mb-4">
                  <h1 className="text-[25px] font-bold text-slate-900 tracking-tight leading-tight">
                    {t.welcome}
                  </h1>
                  <p className="text-[13px] text-slate-500 mt-1 leading-5 min-h-[20px]">
                    {roleTab === 'staff' ? t.subtitleStaff : t.subtitleMusician}
                  </p>
                </div>

                {/* Rol Seçim Sekmeleri (Yetkili Girişi Solda, Müzisyen Girişi Sağda) */}
                <div className="mb-4 p-1 bg-slate-200/80 rounded-xl flex items-center gap-1 select-none">
                  <button
                    type="button"
                    onClick={() => setRoleTab('staff')}
                    className={`flex-1 py-1.5 px-3 text-[12.5px] rounded-lg transition-all flex items-center justify-center gap-2 cursor-pointer ${
                      roleTab === 'staff'
                        ? 'font-semibold bg-white text-slate-900 shadow-2xs'
                        : 'font-medium text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span
                      className={`material-symbols-outlined text-[17px] ${
                        roleTab === 'staff' ? 'text-blue-600' : 'text-slate-500'
                      }`}
                    >
                      admin_panel_settings
                    </span>
                    <span>{t.tabStaff}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRoleTab('musician')}
                    className={`flex-1 py-1.5 px-3 text-[12.5px] rounded-lg transition-all flex items-center justify-center gap-2 cursor-pointer ${
                      roleTab === 'musician'
                        ? 'font-semibold bg-white text-slate-900 shadow-2xs'
                        : 'font-medium text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span
                      className={`material-symbols-outlined text-[17px] ${
                        roleTab === 'musician' ? 'text-blue-600' : 'text-slate-500'
                      }`}
                    >
                      music_note
                    </span>
                    <span>{t.tabMusician}</span>
                  </button>
                </div>

                {/* Giriş Formu */}
                <form className="space-y-3" onSubmit={handleLogin}>
                  {/* E-posta veya Kullanıcı Kodu */}
                  <div>
                    <label className="block text-[12.5px] font-semibold text-slate-700 mb-1.5" htmlFor="user-id">
                      {t.emailLabel}
                    </label>
                    <div className="relative flex items-center">
                      <span className="material-symbols-outlined text-[19px] text-slate-400 absolute left-3.5 pointer-events-none">
                        person
                      </span>
                      <input
                        id="user-id"
                        type="email"
                        autoComplete="username"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder={t.emailPlaceholder}
                        className="w-full h-11 pl-10 pr-3.5 text-[13px] bg-white border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 transition-colors shadow-2xs font-normal"
                      />
                    </div>
                  </div>

                  {/* Şifre */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-[12.5px] font-semibold text-slate-700" htmlFor="password">
                        {t.passwordLabel}
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setError('');
                          setInfo('');
                          setMode('forgot');
                        }}
                        className="text-[12px] font-medium text-blue-600 hover:text-blue-700 transition-colors cursor-pointer"
                      >
                        {t.forgot}
                      </button>
                    </div>
                    <div className="relative flex items-center">
                      <span className="material-symbols-outlined text-[19px] text-slate-400 absolute left-3.5 pointer-events-none">
                        lock
                      </span>
                      <input
                        id="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={t.passwordPlaceholder}
                        className="w-full h-11 pl-10 pr-11 text-[13px] bg-white border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 transition-colors shadow-2xs font-normal"
                      />
                      <button
                        type="button"
                        aria-label={showPassword ? 'Şifreyi Gizle' : 'Şifreyi Göster'}
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-3 p-1 text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[19px]">
                          {showPassword ? 'visibility_off' : 'visibility'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Beni Hatırla Seçeneği */}
                  <div className="flex items-center justify-between pt-1">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="w-4 h-4 rounded text-blue-600 border-slate-300 focus:ring-blue-500"
                      />
                      <span className="text-[12.5px] text-slate-600 font-normal">{t.rememberMe}</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setError('');
                        setInfo('');
                        setMode('invite');
                      }}
                      className="text-[12px] font-medium text-slate-500 hover:text-blue-600 transition-colors cursor-pointer"
                    >
                      {t.inviteCta}
                    </button>
                  </div>

                  {/* Birincil Giriş Butonu */}
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-11 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 disabled:opacity-60 text-white font-semibold text-[13.5px] rounded-xl transition-all flex items-center justify-center gap-2 shadow-md shadow-blue-500/25 mt-2 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[19px]">login</span>
                    <span>{submitting ? t.loggingIn : t.loginCta}</span>
                  </button>

                  {/* VEYA Ayırıcı Çizgi */}
                  <div className="flex items-center gap-3 py-2">
                    <div className="flex-1 border-t border-slate-200" />
                    <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                      {t.orDivider}
                    </span>
                    <div className="flex-1 border-t border-slate-200" />
                  </div>

                  {/* Sosyal ve Kurumsal Giriş Seçenekleri */}
                  <div className="grid grid-cols-2 gap-3">
                    {/* Google ile Giriş */}
                    <button
                      type="button"
                      onClick={() => handleOAuthClick('google')}
                      className="h-10 px-3 bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 text-slate-700 font-medium text-[12px] rounded-xl transition-all flex items-center justify-center gap-2 shadow-2xs cursor-pointer"
                    >
                      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                          fill="#4285F4"
                        />
                        <path
                          d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                          fill="#34A853"
                        />
                        <path
                          d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                          fill="#FBBC05"
                        />
                        <path
                          d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                          fill="#EA4335"
                        />
                      </svg>
                      <span className="truncate">{t.googleCta}</span>
                    </button>

                    {/* Apple ile Giriş */}
                    <button
                      type="button"
                      onClick={() => handleOAuthClick('apple')}
                      className="h-10 px-3 bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 text-slate-700 font-medium text-[12px] rounded-xl transition-all flex items-center justify-center gap-2 shadow-2xs cursor-pointer"
                    >
                      <svg className="w-4 h-4 shrink-0 fill-current" viewBox="0 0 170 170" aria-hidden="true">
                        <path d="M150.37 130.25c-2.45 5.66-5.35 10.87-8.71 15.66-4.58 6.53-8.33 11.05-11.22 13.56-4.48 4.12-9.28 6.23-14.42 6.35-3.69 0-8.14-1.05-13.32-3.18-5.19-2.12-9.97-3.17-14.34-3.17-4.58 0-9.49 1.05-14.75 3.17-5.26 2.13-9.5 3.24-12.74 3.35-4.35.13-9.16-1.9-14.42-6.08-3.69-3.08-7.7-7.93-12.04-14.54-6.08-9.28-10.82-19.86-14.22-31.73-3.41-11.88-5.11-23.01-5.11-33.4 0-14.12 3.69-25.79 11.05-35 7.37-9.21 16.71-13.91 28.02-14.12 4.48 0 9.49 1.15 15.03 3.45 5.54 2.3 9.42 3.52 11.64 3.65 1.77-.13 5.86-1.39 12.28-3.79 6.41-2.4 11.93-3.46 16.54-3.17 12.44.62 22.45 5.09 30.03 13.41-10.87 6.64-16.18 15.65-15.93 27.03.25 8.94 3.75 16.48 10.49 22.62 6.74 6.14 14.65 9.77 23.73 10.88-2.22 6.81-4.78 13.54-7.68 20.19zm-32.32-113.6c0 5.48-1.94 10.74-5.83 15.78-4.7 6.06-10.79 9.87-18.27 11.43-.22-1.31-.33-2.47-.33-3.48 0-5.46 2.1-10.92 6.3-16.38 4.2-5.47 9.88-9.05 17.04-10.74.37 1.12.56 2.18.56 3.19z" />
                      </svg>
                      <span className="truncate">{t.appleCta}</span>
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </main>
      </div>

      {/* SAYFA ALTI: Modern, Ferah ve Ekran Genişliğinde Kurumsal Footer */}
      <footer className="w-full shrink-0 bg-[#080d19] border-t border-slate-800/90 text-slate-400 py-3 px-6 lg:px-12 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11.5px] select-none z-20">
        <div className="flex items-center gap-2 text-slate-400 text-center sm:text-left">
          <span>{t.copyright(currentYear)}</span>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-slate-400">
          <button
            type="button"
            onClick={() => setLegalModal('privacy')}
            className="hover:text-white transition-colors cursor-pointer"
          >
            {t.privacy}
          </button>
          <span className="text-slate-700">•</span>
          <button
            type="button"
            onClick={() => setLegalModal('terms')}
            className="hover:text-white transition-colors cursor-pointer"
          >
            {t.terms}
          </button>
          <span className="text-slate-700">•</span>
          <button
            type="button"
            onClick={() => setLegalModal('kvkk')}
            className="hover:text-white transition-colors cursor-pointer"
          >
            {t.kvkk}
          </button>
          <span className="text-slate-700">•</span>
          <button
            type="button"
            onClick={() => setLegalModal('support')}
            className="hover:text-white transition-colors cursor-pointer"
          >
            {t.contactSupport}
          </button>
        </div>
      </footer>

      {/* Kurumsal Bilgi / Destek Modalı */}
      {legalModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setLegalModal(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 text-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 mb-3">
              <h2 className="text-base font-bold text-slate-900">{LEGAL_TEXTS[legalModal].title}</h2>
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                aria-label="Kapat"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>
            <p className="text-[13px] text-slate-600 leading-relaxed">{LEGAL_TEXTS[legalModal].body}</p>
          </div>
        </div>
      )}
    </div>
  );
}
