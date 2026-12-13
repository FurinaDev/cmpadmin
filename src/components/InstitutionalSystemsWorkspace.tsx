import React, { useEffect, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import { api } from '../lib/api.ts';
import { RelatedRecordsPanel } from './KnowledgeGraphWorkspace.tsx';
import { RecognitionBadgeEmblem, RoleBadge } from './ui/CmpUi.tsx';
import {
  HrCapacityPanel,
  ImpactReportsPanel,
  InstitutionalMemoryPanel,
} from './Stage10Panels.tsx';

interface UnitRef {
  id: number;
  slug: string;
  name: string;
}

interface WorkspaceProps {
  section: 'members' | 'knowledge' | 'relations' | 'analytics' | 'assets' | 'resources';
  currentUserId: number;
  isExecutive: boolean;
  units: UnitRef[];
  selectedMemberId?: number | null;
  onSelectMember?: (memberId: number | null) => void;
  onNavigatePath?: (path: string) => void;
}

const CRM_CATEGORY_LABELS: Record<string, string> = {
  artist: 'Sanatçı / Besteci',
  venue: 'Konser Salonu / Mekan',
  university: 'Üniversite / Konservatuvar',
  funder: 'Fon / Hibe Kurumu',
  sponsor: 'Destekçi / Sponsor',
  media: 'Basın / Medya',
  cultural_org: 'Kültür-Sanat Kurumu',
};

const RESOURCE_CAT_LABELS: Record<string, string> = {
  instrument: 'Enstrüman',
  equipment: 'Ses / Kayıt / Teknik Ekipman',
  hall: 'Prova / Konser Salonu',
  music_stand: 'Nota / Sehpa Seti',
  other: 'Diğer Kurumsal Ekipman',
};

const KB_CATEGORIES = [
  'Tümü',
  'Kurum Yönergesi',
  'Yönetişim & Tüzük',
  'Erişilebilirlik & Braille',
  'Sanat & Repertuvar',
  'Etkinlik Prodüksiyon',
  'İnsan Kaynakları & Gönüllülük',
  'Proje & Hibe Yazımı',
  'Kurumsal İletişim & Marka',
  'Dijital Araçlar & Güvenlik',
  'Birim El Kitapları',
];

const CONDITION_LABELS: Record<string, { label: string; cls: string }> = {
  available: { label: 'Müsait', cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300' },
  reserved: { label: 'Rezerve', cls: 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300' },
  checked_out: { label: 'Teslim Edildi', cls: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300' },
  maintenance: { label: 'Bakımda', cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
  damaged: { label: 'Hasarlı', cls: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300' },
};

export function InstitutionalSystemsWorkspace({
  section,
  currentUserId,
  isExecutive,
  units,
  selectedMemberId = null,
  onSelectMember,
  onNavigatePath,
}: WorkspaceProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Data stores per section
  const [members, setMembers] = useState<any[]>([]);
  const [memberDetail, setMemberDetail] = useState<any | null>(null);
  const [articles, setArticles] = useState<any[]>([]);
  const [contacts, setContacts] = useState<any[]>([]);
  const [impact, setImpact] = useState<any>(null);
  const [assets, setAssets] = useState<any[]>([]);
  const [resources, setResources] = useState<any[]>([]);

  // Member profile editor
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileForm, setProfileForm] = useState({
    bio: '',
    aboutMe: '',
    education: '',
    hobbies: '',
    avatarUrl: '',
    phone: '',
    phoneVisibility: 'officers',
    skills: '',
    instruments: '',
    availabilityNote: '',
  });

  // Knowledge Base 2.0 state
  const [kbQuery, setKbQuery] = useState('');
  const [kbCategoryFilter, setKbCategoryFilter] = useState('Tümü');
  const [kbRecent, setKbRecent] = useState<any[]>([]);
  const [kbFavoriteIds, setKbFavoriteIds] = useState<Record<number, number>>({});
  const [selectedArticle, setSelectedArticle] = useState<any>(null);
  const [revisions, setRevisions] = useState<any[]>([]);
  const [showNewKb, setShowNewKb] = useState(false);
  const [kbForm, setKbForm] = useState({
    title: '',
    category: 'Kurum Yönergesi',
    scope: 'organization',
    unitId: '',
    contentMd: '',
    isAccessibilityGuide: false,
  });

  // CRM forms
  const [showNewContact, setShowNewContact] = useState(false);
  const [contactForm, setContactForm] = useState({
    category: 'cultural_org',
    organizationName: '',
    contactPerson: '',
    email: '',
    phone: '',
    city: 'İstanbul',
    nextFollowupAt: '',
    notes: '',
  });
  const [interactionTarget, setInteractionTarget] = useState<number | null>(null);
  const [interactionSummary, setInteractionSummary] = useState('');

  // Asset form
  const [showNewAsset, setShowNewAsset] = useState(false);
  const [assetForm, setAssetForm] = useState({
    title: '',
    assetType: 'document',
    copyrightHolder: 'Çağdaş Müzik Platformu',
    licenseType: 'Kurumsal Kullanım İzni',
    usageScope: 'ÇMP Arşiv & Dijital Yayın',
    expiresAt: '',
    scope: 'organization',
    fileName: '',
    mimeType: '',
    base64Data: '',
  });

  // Resource forms (including edit state)
  const [showNewResource, setShowNewResource] = useState(false);
  const [resForm, setResForm] = useState({
    name: '',
    category: 'equipment',
    location: '',
    notes: '',
  });
  const [editingResourceId, setEditingResourceId] = useState<number | null>(null);
  const [editResForm, setEditResForm] = useState({
    name: '',
    category: 'equipment',
    location: '',
    conditionStatus: 'available',
    notes: '',
  });
  const [reserveTarget, setReserveTarget] = useState<number | null>(null);
  const [reserveForm, setReserveForm] = useState({ purpose: '', startAt: '', endAt: '' });

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      if (section === 'members') {
        const res = await api.get<{ members: any[] }>('/members/hub');
        setMembers(res.members || []);
        const me = (res.members || []).find((m) => m.id === currentUserId);
        if (me) {
          setProfileForm({
            bio: me.bio || '',
            aboutMe: me.aboutMe || '',
            education: me.education || '',
            hobbies: me.hobbies || '',
            avatarUrl: me.avatarUrl || '',
            phone: me.phone || '',
            phoneVisibility: me.phoneVisibility || 'officers',
            skills: (me.skills || []).join(', '),
            instruments: (me.instruments || []).join(', '),
            availabilityNote: me.availabilityNote || '',
          });
        }
        if (selectedMemberId) {
          const detail = await api
            .get<{ member: any }>(`/members/${selectedMemberId}/profile`)
            .catch(() => ({ member: null }));
          setMemberDetail(detail.member || null);
        } else {
          setMemberDetail(null);
        }
      } else if (section === 'knowledge') {
        const [res, metaRes] = await Promise.all([
          api.get<{ articles: any[] }>(
            kbQuery ? `/knowledge?q=${encodeURIComponent(kbQuery)}` : '/knowledge',
          ),
          api.get<{ recentlyViewed?: any[]; favorites?: any[] }>('/knowledge/meta').catch(() => ({
            recentlyViewed: [],
            favorites: [],
          })),
        ]);
        setArticles(res.articles || []);
        setKbRecent(metaRes.recentlyViewed || []);
        const favMap: Record<number, number> = {};
        for (const f of metaRes.favorites || []) {
          favMap[Number(f.entityId ?? f.entity_id)] = Number(f.id);
        }
        setKbFavoriteIds(favMap);
        if (res.articles?.length && !selectedArticle) {
          setSelectedArticle(res.articles[0]);
        }
      } else if (section === 'relations') {
        const res = await api.get<{ contacts: any[] }>('/relations');
        setContacts(res.contacts || []);
      } else if (section === 'analytics') {
        const res = await api.get<any>('/analytics/impact');
        setImpact(res);
      } else if (section === 'assets') {
        const res = await api.get<{ assets: any[] }>('/assets');
        setAssets(res.assets || []);
      } else if (section === 'resources') {
        const res = await api.get<{ resources: any[] }>('/resources');
        setResources(res.resources || []);
      }
    } catch (err: any) {
      setError(err?.message || 'Veriler yüklenirken bir hata oluştu.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setNotice('');
    setSelectedArticle(null);
    loadData();
  }, [section, selectedMemberId]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await api.put('/members/profile', {
        bio: profileForm.bio,
        aboutMe: profileForm.aboutMe,
        education: profileForm.education,
        hobbies: profileForm.hobbies,
        avatarUrl: profileForm.avatarUrl,
        phone: profileForm.phone,
        phoneVisibility: profileForm.phoneVisibility,
        skills: profileForm.skills.split(',').map((s) => s.trim()).filter(Boolean),
        instruments: profileForm.instruments.split(',').map((s) => s.trim()).filter(Boolean),
        availabilityNote: profileForm.availabilityNote,
      });
      setEditingProfile(false);
      setNotice('Üye profiliniz ve gizlilik ayarlarınız güncellendi.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Profil kaydedilemedi.');
    }
  }

  async function handleCreateKb(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await api.post('/knowledge', {
        title: kbForm.title,
        category: kbForm.category,
        scope: kbForm.scope,
        unitId: kbForm.unitId ? Number(kbForm.unitId) : null,
        contentMd: kbForm.contentMd,
        isAccessibilityGuide: kbForm.isAccessibilityGuide,
      });
      setShowNewKb(false);
      setKbForm({
        title: '',
        category: 'Kurum Yönergesi',
        scope: 'organization',
        unitId: '',
        contentMd: '',
        isAccessibilityGuide: false,
      });
      setNotice('Yeni bilgi bankası rehberi yayınlandı.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Bilgi kaydı oluşturulamadı.');
    }
  }

  async function loadRevisions(articleId: number) {
    try {
      const res = await api.get<{ revisions: any[] }>(`/knowledge/${articleId}/revisions`);
      setRevisions(res.revisions || []);
      await api.post(`/knowledge/${articleId}/view`, {}).catch(() => {});
    } catch {
      setRevisions([]);
    }
  }

  async function handleToggleKbFavorite(article: any) {
    const favId = kbFavoriteIds[article.id];
    try {
      if (favId) {
        await api.delete(`/favorites/${favId}`);
        setKbFavoriteIds((prev) => {
          const next = { ...prev };
          delete next[article.id];
          return next;
        });
      } else {
        const res = await api.post<{ favorite?: { id: number } }>('/favorites', {
          entityType: 'knowledge',
          entityId: article.id,
          title: article.title,
          path: '/knowledge',
        });
        if (res.favorite?.id) {
          setKbFavoriteIds((prev) => ({ ...prev, [article.id]: res.favorite!.id }));
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Favori güncellenemedi.');
    }
  }

  async function handleDeleteKb(articleId: number) {
    setError('');
    try {
      await api.delete(`/knowledge/${articleId}`);
      setSelectedArticle(null);
      setNotice('Bilgi bankası rehberi silindi.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Rehber silinemedi.');
    }
  }

  async function handleCreateContact(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await api.post('/relations', contactForm);
      setShowNewContact(false);
      setContactForm({
        category: 'cultural_org',
        organizationName: '',
        contactPerson: '',
        email: '',
        phone: '',
        city: 'İstanbul',
        nextFollowupAt: '',
        notes: '',
      });
      setNotice('Kurumsal paydaş kaydı eklendi.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Paydaş eklenemedi.');
    }
  }

  async function handleAddInteraction(e: React.FormEvent) {
    e.preventDefault();
    if (!interactionTarget || !interactionSummary.trim()) return;
    try {
      await api.post(`/relations/${interactionTarget}/interactions`, {
        interactionType: 'meeting',
        summary: interactionSummary.trim(),
      });
      setInteractionTarget(null);
      setInteractionSummary('');
      setNotice('Görüşme notu kaydedildi.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Görüşme notu eklenemedi.');
    }
  }

  function handleAssetFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const base64Data = res.includes(',') ? res.split(',')[1] : res;
      setAssetForm((prev) => ({
        ...prev,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        base64Data,
      }));
    };
    reader.readAsDataURL(file);
  }

  async function handleCreateAsset(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await api.post('/assets', {
        title: assetForm.title,
        assetType: assetForm.assetType,
        copyrightHolder: assetForm.copyrightHolder,
        licenseType: assetForm.licenseType,
        usageScope: assetForm.usageScope,
        expiresAt: assetForm.expiresAt || null,
        scope: assetForm.scope,
        file: assetForm.base64Data
          ? {
              fileName: assetForm.fileName,
              mimeType: assetForm.mimeType,
              base64Data: assetForm.base64Data,
            }
          : undefined,
      });
      setShowNewAsset(false);
      setAssetForm({
        title: '',
        assetType: 'document',
        copyrightHolder: 'Çağdaş Müzik Platformu',
        licenseType: 'Kurumsal Kullanım İzni',
        usageScope: 'ÇMP Arşiv & Dijital Yayın',
        expiresAt: '',
        scope: 'organization',
        fileName: '',
        mimeType: '',
        base64Data: '',
      });
      setNotice('Dijital varlık ve telif kaydı oluşturuldu.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Varlık kaydedilemedi.');
    }
  }

  async function handleCreateResource(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    try {
      await api.post('/resources', resForm);
      setShowNewResource(false);
      setResForm({ name: '', category: 'equipment', location: '', notes: '' });
      setNotice('Yeni kurumsal kaynak envantere eklendi.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Kaynak eklenemedi.');
    }
  }

  async function handleUpdateResource(e: React.FormEvent, resourceId: number) {
    e.preventDefault();
    setError('');
    try {
      await api.patch(`/resources/${resourceId}`, editResForm);
      setEditingResourceId(null);
      setNotice('Kaynak kaydı güncellendi.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Kaynak güncellenemedi.');
    }
  }

  async function handleDeleteResource(resourceId: number) {
    setError('');
    try {
      await api.delete(`/resources/${resourceId}`);
      setNotice('Kaynak envanterden silindi.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Kaynak silinemedi.');
    }
  }

  async function handleReserveResource(e: React.FormEvent) {
    e.preventDefault();
    if (!reserveTarget) return;
    setError('');
    try {
      await api.post(`/resources/${reserveTarget}/reservations`, reserveForm);
      setReserveTarget(null);
      setReserveForm({ purpose: '', startAt: '', endAt: '' });
      setNotice('Kaynak rezervasyonu çakışma kontrolünden geçerek onaylandı.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Rezervasyon oluşturulamadı.');
    }
  }

  async function handleReservationStatus(resId: number, status: 'checked_out' | 'returned' | 'cancelled') {
    try {
      await api.patch(`/resources/reservations/${resId}`, { status });
      setNotice('Rezervasyon durumu güncellendi.');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'Rezervasyon güncellenemedi.');
    }
  }

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-24 rounded-2xl bg-slate-200/70 dark:bg-slate-800/60" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="h-40 rounded-2xl bg-slate-200/70 dark:bg-slate-800/60" />
          <div className="h-40 rounded-2xl bg-slate-200/70 dark:bg-slate-800/60" />
          <div className="h-40 rounded-2xl bg-slate-200/70 dark:bg-slate-800/60" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {/* ================================================================= */}
      {/* 1. MEMBER HUB */}
      {/* ================================================================= */}
      {section === 'members' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-[#161B22] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">Üye Dizini & Profil Merkezi</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                Aktif ÇMP üyeleri, uzmanlık alanları, enstrüman bilgileri ve KVKK uyumlu gizlilik tercihleri.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setEditingProfile((v) => !v)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold transition-colors cursor-pointer shrink-0"
            >
              <span className="material-symbols-outlined text-[18px]">edit</span>
              <span>{editingProfile ? 'Düzenlemeyi Kapat' : 'Profilimi Düzenle'}</span>
            </button>
          </div>

          {editingProfile && (
            <form
              onSubmit={handleSaveProfile}
              className="bg-white dark:bg-[#161B22] rounded-2xl border border-blue-200 dark:border-blue-900/60 p-5 space-y-4"
            >
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Kendi Profil Bilgilerim & Gizlilik
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Telefon
                  </label>
                  <input
                    type="text"
                    value={profileForm.phone}
                    onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                    placeholder="+90 5xx ..."
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Telefon Görünürlüğü (KVKK)
                  </label>
                  <select
                    value={profileForm.phoneVisibility}
                    onChange={(e) => setProfileForm({ ...profileForm, phoneVisibility: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
                  >
                    <option value="private">Sadece Ben</option>
                    <option value="officers">Yürütme & İK Yetkilileri</option>
                    <option value="organization">Tüm ÇMP Üyeleri</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Yetenekler (virgülle ayırın)
                  </label>
                  <input
                    type="text"
                    value={profileForm.skills}
                    onChange={(e) => setProfileForm({ ...profileForm, skills: e.target.value })}
                    placeholder="Proje Yönetimi, Ses Kaydı, Hibe Yazımı"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Enstrüman / Sanatsal Alan
                  </label>
                  <input
                    type="text"
                    value={profileForm.instruments}
                    onChange={(e) => setProfileForm({ ...profileForm, instruments: e.target.value })}
                    placeholder="Keman, Kompozisyon, Şeflik"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Eğitim Bilgisi
                  </label>
                  <input
                    type="text"
                    value={profileForm.education}
                    onChange={(e) => setProfileForm({ ...profileForm, education: e.target.value })}
                    placeholder="Örn: Mimar Sinan GSÜ Devlet Konservatuvarı"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Hobiler & İlgi Alanları
                  </label>
                  <input
                    type="text"
                    value={profileForm.hobbies}
                    onChange={(e) => setProfileForm({ ...profileForm, hobbies: e.target.value })}
                    placeholder="Örn: Çağdaş dans, ses tasarımı, arşivcilik"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Hakkımda (Detaylı Profil Metni)
                </label>
                <textarea
                  rows={3}
                  value={profileForm.aboutMe}
                  onChange={(e) => setProfileForm({ ...profileForm, aboutMe: e.target.value })}
                  placeholder="Kurumsal çalışmalarınız, sanatsal geçmişiniz ve odak alanlarınız..."
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Kısa Biyografi & Müsaitlik Notu
                </label>
                <textarea
                  rows={2}
                  value={profileForm.bio}
                  onChange={(e) => setProfileForm({ ...profileForm, bio: e.target.value })}
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white text-sm font-semibold cursor-pointer"
                >
                  Profili Kaydet
                </button>
              </div>
            </form>
          )}

          {/* FULL IN-PAGE MEMBER PROFILE VIEW (/members/:id — Zero Popup!) */}
          {selectedMemberId && memberDetail ? (
            <div className="space-y-5 cmp-enter">
              <button
                type="button"
                onClick={() => onSelectMember?.(null)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#004AC6] hover:underline"
              >
                ← Üye Dizinine Dön
              </button>

              <div className="bg-white dark:bg-[#161B22] rounded-2xl border border-[#E8E8E8] dark:border-slate-800 p-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#E8E8E8] dark:border-slate-800">
                  <div className="flex items-center gap-4">
                    <div className="h-16 w-16 rounded-2xl bg-[#1A1C1C] text-white text-lg font-bold flex items-center justify-center shrink-0">
                      {memberDetail.fullName
                        .split(' ')
                        .map((p: string) => p[0])
                        .slice(0, 2)
                        .join('')
                        .toUpperCase()}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-xl font-bold text-[#1A1C1C] dark:text-white">
                          {memberDetail.fullName}
                        </h2>
                        {memberDetail.globalRole && (
                          <RoleBadge globalRole={memberDetail.globalRole} />
                        )}
                      </div>
                      <p className="text-sm text-[#434655] dark:text-slate-400">
                        {memberDetail.title || 'ÇMP Üyesi'}
                      </p>
                      <div className="flex flex-wrap gap-2 mt-2 text-xs text-[#434655] dark:text-slate-400">
                        {memberDetail.email && <span>{memberDetail.email}</span>}
                        {memberDetail.phone && <span>· {memberDetail.phone}</span>}
                      </div>
                    </div>
                  </div>
                  {memberDetail.id === currentUserId && (
                    <button
                      type="button"
                      onClick={() => setEditingProfile(true)}
                      className="self-start px-4 py-2 rounded-xl bg-[#004AC6] text-white text-xs font-semibold"
                    >
                      Profilimi Düzenle
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mt-5">
                  <div className="lg:col-span-2 space-y-4">
                    <div>
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-[#434655] mb-1">
                        Hakkımda
                      </h3>
                      <p className="text-sm text-[#1A1C1C] dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                        {memberDetail.aboutMe || memberDetail.bio || 'Henüz detaylı biyografi eklenmemiş.'}
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="p-4 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-800">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-[#434655] mb-1">
                          Eğitim
                        </h4>
                        <p className="text-sm text-[#1A1C1C] dark:text-slate-200">
                          {memberDetail.education || 'Belirtilmedi'}
                        </p>
                      </div>
                      <div className="p-4 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-800">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-[#434655] mb-1">
                          Hobiler & İlgi Alanları
                        </h4>
                        <p className="text-sm text-[#1A1C1C] dark:text-slate-200">
                          {memberDetail.hobbies || 'Belirtilmedi'}
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="p-4 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-800">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-[#434655] mb-1.5">
                          Uzmanlıklar
                        </h4>
                        <div className="flex flex-wrap gap-1.5">
                          {(memberDetail.skills || []).length === 0 ? (
                            <span className="text-xs text-[#434655]">Belirtilmedi</span>
                          ) : (
                            memberDetail.skills.map((s: string) => (
                              <span
                                key={s}
                                className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-[#E8E8E8] dark:border-slate-700 text-xs"
                              >
                                {s}
                              </span>
                            ))
                          )}
                        </div>
                      </div>
                      <div className="p-4 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-800">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-[#434655] mb-1.5">
                          Enstrüman / Sanatsal Alan
                        </h4>
                        <div className="flex flex-wrap gap-1.5">
                          {(memberDetail.instruments || []).length === 0 ? (
                            <span className="text-xs text-[#434655]">Belirtilmedi</span>
                          ) : (
                            memberDetail.instruments.map((ins: string) => (
                              <span
                                key={ins}
                                className="px-2 py-0.5 rounded-md bg-blue-50 text-[#004AC6] text-xs font-medium"
                              >
                                {ins}
                              </span>
                            ))
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <div className="p-4 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-800 space-y-2 text-xs">
                      <h4 className="font-semibold uppercase tracking-wider text-[#434655]">
                        Kurumsal Özet
                      </h4>
                      <div className="flex justify-between">
                        <span className="text-[#434655]">Açık Görev</span>
                        <span className="font-semibold text-[#1A1C1C] dark:text-white">
                          {memberDetail.openTasks ?? 0}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#434655]">Tamamlanan Görev</span>
                        <span className="font-semibold text-[#1A1C1C] dark:text-white">
                          {memberDetail.completedTasks ?? 0}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#434655] dark:text-slate-400">Rozetler</span>
                        <span className="font-semibold text-[#1A1C1C] dark:text-white">
                          {(memberDetail.badgeDetails || memberDetail.badges || []).length}
                        </span>
                      </div>
                      {(memberDetail.badgeDetails || []).length > 0 && (
                        <div className="pt-2 border-t border-[#E8E8E8] dark:border-slate-800 space-y-2">
                          <p className="font-semibold text-[11px] uppercase text-[#434655] dark:text-slate-400">
                            Kazanılan Takdir Rozetleri
                          </p>
                          <div className="space-y-1.5">
                            {memberDetail.badgeDetails.map((b: any) => (
                              <div key={b.id || b.name} className="flex items-center gap-2">
                                <RecognitionBadgeEmblem
                                  name={b.name || 'Takdir Rozeti'}
                                  iconName={b.iconName}
                                  colorHex={b.colorHex}
                                  tierStyle={b.tierStyle}
                                  size={28}
                                />
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold text-[#1A1C1C] dark:text-white truncate">
                                    {b.name}
                                  </p>
                                  {b.reason && (
                                    <p className="text-[10px] text-[#434655] dark:text-slate-400 truncate">
                                      {b.reason}
                                    </p>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                    <RelatedRecordsPanel entityType="member" entityId={memberDetail.id} compact />
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {members.map((m) => (
                <div
                  key={m.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectMember?.(m.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectMember?.(m.id);
                    }
                  }}
                  className="bg-white dark:bg-[#161B22] rounded-2xl border border-[#E8E8E8] dark:border-slate-800 hover:border-[#004AC6] transition p-5 flex flex-col justify-between gap-4 cursor-pointer text-left"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="h-11 w-11 rounded-xl bg-[#1A1C1C] text-white font-bold flex items-center justify-center shrink-0">
                          {m.fullName
                            .split(' ')
                            .map((p: string) => p[0])
                            .slice(0, 2)
                            .join('')
                            .toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-semibold text-[#1A1C1C] dark:text-white truncate">{m.fullName}</h3>
                          <p className="text-xs text-[#434655] dark:text-slate-400 truncate">{m.title}</p>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        {m.globalRole && <RoleBadge globalRole={m.globalRole} size="sm" />}
                        {m.id === currentUserId && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-blue-50 text-[#004AC6] dark:bg-blue-950/60 dark:text-blue-300">
                            Siz
                          </span>
                        )}
                      </div>
                    </div>

                    {(m.aboutMe || m.bio) && (
                      <p className="text-xs text-[#434655] dark:text-slate-300 mt-3 leading-relaxed line-clamp-2">
                        {m.aboutMe || m.bio}
                      </p>
                    )}

                    <div className="mt-3 space-y-1.5 text-xs text-[#434655] dark:text-slate-400">
                      {m.email && (
                        <div className="flex items-center gap-1.5 truncate">
                          <span className="material-symbols-outlined text-[15px]">mail</span>
                          <span className="truncate">{m.email}</span>
                        </div>
                      )}
                      {m.phone && (
                        <div className="flex items-center gap-1.5">
                          <span className="material-symbols-outlined text-[15px]">call</span>
                          <span>{m.phone}</span>
                        </div>
                      )}
                      {m.units?.length > 0 && (
                        <div className="flex items-center gap-1.5 flex-wrap pt-1">
                          {m.units.map((u: string) => (
                            <span
                              key={u}
                              className="px-2 py-0.5 rounded-md bg-[#F3F3F3] dark:bg-slate-800 text-[#1A1C1C] dark:text-slate-300 text-[11px] font-medium"
                            >
                              {u.replace(' Koordinatörlüğü', '')}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#E8E8E8] dark:border-slate-800 flex items-center justify-between text-xs text-[#434655] dark:text-slate-400 tabular-nums">
                    <span>Açık Görev: {m.openTasks}</span>
                    <span>Tamamlanan: {m.completedTasks}</span>
                    <span className="text-[#004AC6] font-semibold">Profil →</span>
                  </div>
                </div>
              ))}
            </div>
          )}
          <HrCapacityPanel />
        </div>
      )}

      {/* ================================================================= */}
      {/* 2. KNOWLEDGE BASE */}
      {/* ================================================================= */}
      {section === 'knowledge' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-[#161B22] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">Kurumsal Bilgi Bankası & Rehberler</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                Sürüm takipli tüzük, yönetişim el kitapları, erişilebilirlik kılavuzları ve birim yönergeleri (CMP Intelligence ile entegre).
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowNewKb((v) => !v)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold cursor-pointer shrink-0"
            >
              <span className="material-symbols-outlined text-[18px]">add</span>
              <span>Yeni Rehber Ekle</span>
            </button>
          </div>

          <InstitutionalMemoryPanel onNavigatePath={onNavigatePath} />

          {showNewKb && (
            <form
              onSubmit={handleCreateKb}
              className="bg-white dark:bg-[#161B22] rounded-2xl border border-blue-200 dark:border-blue-900/60 p-5 space-y-4"
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <input
                  required
                  value={kbForm.title}
                  onChange={(e) => setKbForm({ ...kbForm, title: e.target.value })}
                  placeholder="Rehber başlığı"
                  className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
                />
                <select
                  value={kbForm.category}
                  onChange={(e) => setKbForm({ ...kbForm, category: e.target.value })}
                  className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
                >
                  {KB_CATEGORIES.filter((c) => c !== 'Tümü').map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
                <select
                  value={kbForm.scope}
                  onChange={(e) => setKbForm({ ...kbForm, scope: e.target.value })}
                  className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="organization">Tüm Kurum</option>
                  <option value="unit">Birim İçi</option>
                  {isExecutive && <option value="executive">Yalnızca Yürütme Kurulu</option>}
                </select>
              </div>
              {kbForm.scope === 'unit' && (
                <select
                  value={kbForm.unitId}
                  onChange={(e) => setKbForm({ ...kbForm, unitId: e.target.value })}
                  className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="">Birim seçiniz...</option>
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              )}
              <textarea
                required
                rows={5}
                value={kbForm.contentMd}
                onChange={(e) => setKbForm({ ...kbForm, contentMd: e.target.value })}
                placeholder="Rehber metni (Markdown desteklenir)..."
                className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm font-mono text-slate-900 dark:text-slate-100"
              />
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={kbForm.isAccessibilityGuide}
                    onChange={(e) => setKbForm({ ...kbForm, isAccessibilityGuide: e.target.checked })}
                  />
                  <span>Erişilebilirlik & Braille Standart Kılavuzu</span>
                </label>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold cursor-pointer"
                >
                  Yayınla
                </button>
              </div>
            </form>
          )}

          {/* KB 2.0 10-Category Filter Bar */}
          <div className="flex flex-wrap gap-1.5">
            {KB_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setKbCategoryFilter(cat)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                  kbCategoryFilter === cat
                    ? 'bg-[#004AC6] text-white'
                    : 'bg-white dark:bg-[#161B22] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {kbRecent.length > 0 && (
            <div className="bg-white dark:bg-[#161B22] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-slate-500 dark:text-slate-400">Son Görüntülenenler:</span>
              {kbRecent.slice(0, 5).map((r: any) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    const found = articles.find((a) => a.id === r.id);
                    if (found) {
                      setSelectedArticle(found);
                      void loadRevisions(found.id);
                    }
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-[#004AC6] cursor-pointer"
                >
                  KB-{r.id} · {r.title}
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 space-y-3">
              <div className="flex gap-2">
                <input
                  value={kbQuery}
                  onChange={(e) => setKbQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && loadData()}
                  placeholder="Rehber veya yönerge ara..."
                  className="flex-1 h-10 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#161B22] text-sm text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={loadData}
                  className="px-4 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Ara
                </button>
              </div>

              {articles.filter((a) => kbCategoryFilter === 'Tümü' || a.category === kbCategoryFilter).length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
                  Eşleşen bilgi bankası kaydı bulunamadı.
                </div>
              ) : (
                articles
                  .filter((a) => kbCategoryFilter === 'Tümü' || a.category === kbCategoryFilter)
                  .map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => {
                        setSelectedArticle(a);
                        void loadRevisions(a.id);
                      }}
                      className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                        selectedArticle?.id === a.id
                          ? 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-300 dark:border-blue-800'
                          : 'bg-white dark:bg-[#161B22] border-slate-200/80 dark:border-slate-800 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 mb-1">
                        <span className="font-mono text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                          KB-{a.id} · v{a.version}
                        </span>
                        <span>{a.category}</span>
                      </div>
                      <h3 className="font-semibold text-slate-900 dark:text-white text-sm">{a.title}</h3>
                      <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-500">
                        <span>Kapsam: {a.scope === 'organization' ? 'Kurum Geneli' : a.scope === 'executive' ? 'Yürütme' : a.unitName || 'Birim'}</span>
                        {kbFavoriteIds[a.id] && (
                          <span className="text-amber-600 font-semibold">★ Favori</span>
                        )}
                        {a.isAccessibilityGuide && (
                          <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 font-medium">
                            Erişilebilirlik
                          </span>
                        )}
                      </div>
                    </button>
                  ))
              )}
            </div>

            <div className="lg:col-span-7 bg-white dark:bg-[#161B22] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6">
              {selectedArticle ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
                    <div>
                      <span className="text-xs font-mono text-blue-600 dark:text-blue-400">
                        [KB-{selectedArticle.id}] · Sürüm v{selectedArticle.version} · {selectedArticle.category}
                      </span>
                      <h3 className="text-lg font-bold text-slate-900 dark:text-white mt-1">
                        {selectedArticle.title}
                      </h3>
                      <p className="text-xs text-slate-500 mt-1">
                        Yazar: {selectedArticle.authorName} · Son güncelleme: {selectedArticle.updatedAt}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleToggleKbFavorite(selectedArticle)}
                        className={`px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                          kbFavoriteIds[selectedArticle.id]
                            ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {kbFavoriteIds[selectedArticle.id] ? '★ Favoride' : '☆ Favorile'}
                      </button>
                      {isExecutive && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteKb(selectedArticle.id)}
                          className="px-3 py-1.5 rounded-xl border border-rose-200 dark:border-rose-900 text-rose-600 text-xs font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                        >
                          Sil
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="whitespace-pre-wrap text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                    {selectedArticle.contentMd}
                  </div>
                  {revisions.length > 0 && (
                    <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                        Sürüm Geçmişi
                      </h4>
                      <div className="space-y-1.5">
                        {revisions.map((r) => (
                          <div key={r.id} className="text-xs flex items-center justify-between text-slate-600 dark:text-slate-400">
                            <span>
                              <strong className="font-mono">v{r.version}</strong> — {r.change_note} ({r.editor_name})
                            </span>
                            <span className="font-mono text-[11px]">{r.created_at}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="py-12 text-center text-sm text-slate-500">
                  İçeriğini okumak için soldan bir bilgi bankası rehberi seçin.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* 3. RELATIONS CRM */}
      {/* ================================================================= */}
      {section === 'relations' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-[#161B22] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">Kurumsal İlişkiler & Paydaş Yönetimi (CRM)</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                Sanatçılar, konser salonları, üniversiteler, fon kuruluşları, medya ve paydaş görüşme geçmişi.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowNewContact((v) => !v)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold cursor-pointer shrink-0"
            >
              <span className="material-symbols-outlined text-[18px]">person_add</span>
              <span>Yeni Paydaş Ekle</span>
            </button>
          </div>

          {showNewContact && (
            <form
              onSubmit={handleCreateContact}
              className="bg-white dark:bg-[#161B22] rounded-2xl border border-blue-200 dark:border-blue-900/60 p-5 space-y-4"
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <select
                  value={contactForm.category}
                  onChange={(e) => setContactForm({ ...contactForm, category: e.target.value })}
                  className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
                >
                  {Object.entries(CRM_CATEGORY_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <input
                  required
                  value={contactForm.organizationName}
                  onChange={(e) => setContactForm({ ...contactForm, organizationName: e.target.value })}
                  placeholder="Kurum veya Sanatçı Adı"
                  className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
                />
                <input
                  value={contactForm.contactPerson}
                  onChange={(e) => setContactForm({ ...contactForm, contactPerson: e.target.value })}
                  placeholder="Yetkili Kişi"
                  className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
                />
                <input
                  type="email"
                  value={contactForm.email}
                  onChange={(e) => setContactForm({ ...contactForm, email: e.target.value })}
                  placeholder="E-posta"
                  className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
                />
                <input
                  value={contactForm.city}
                  onChange={(e) => setContactForm({ ...contactForm, city: e.target.value })}
                  placeholder="Şehir"
                  className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
                />
                <input
                  type="date"
                  value={contactForm.nextFollowupAt}
                  onChange={(e) => setContactForm({ ...contactForm, nextFollowupAt: e.target.value })}
                  className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
                />
              </div>
              <textarea
                rows={2}
                value={contactForm.notes}
                onChange={(e) => setContactForm({ ...contactForm, notes: e.target.value })}
                placeholder="İş birliği notları..."
                className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
              />
              <div className="flex justify-end">
                <button type="submit" className="px-5 py-2 rounded-xl bg-[#2563EB] text-white text-sm font-semibold cursor-pointer">
                  Kaydet
                </button>
              </div>
            </form>
          )}

          {contacts.length === 0 ? (
            <div className="bg-white dark:bg-[#161B22] rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center">
              <span className="material-symbols-outlined text-4xl text-slate-400">handshake</span>
              <h3 className="font-semibold text-slate-900 dark:text-white mt-2">Henüz paydaş kaydı eklenmemiş</h3>
              <p className="text-sm text-slate-500 mt-1">
                Salonlar, fon kurumları, besteciler ve medya temsilcilerini buradan takip edebilirsiniz.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {contacts.map((c) => (
                <div
                  key={c.id}
                  className="bg-white dark:bg-[#161B22] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                        {CRM_CATEGORY_LABELS[c.category] || c.category}
                      </span>
                      <h3 className="text-base font-bold text-slate-900 dark:text-white">{c.organizationName}</h3>
                      {c.contactPerson && <p className="text-xs text-slate-500">{c.contactPerson} · {c.city}</p>}
                    </div>
                    <button
                      type="button"
                      onClick={() => setInteractionTarget(interactionTarget === c.id ? null : c.id)}
                      className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      + Görüşme Notu
                    </button>
                  </div>

                  {c.nextFollowupAt && (
                    <div className="text-xs text-amber-700 dark:text-amber-300 font-medium">
                      Sonraki takip tarihi: <span className="font-mono">{c.nextFollowupAt}</span>
                    </div>
                  )}

                  {interactionTarget === c.id && (
                    <form onSubmit={handleAddInteraction} className="flex gap-2 pt-2">
                      <input
                        required
                        value={interactionSummary}
                        onChange={(e) => setInteractionSummary(e.target.value)}
                        placeholder="Görüşme özeti..."
                        className="flex-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                      />
                      <button type="submit" className="px-3 h-9 rounded-lg bg-[#2563EB] text-white text-xs font-semibold cursor-pointer">
                        Ekle
                      </button>
                    </form>
                  )}

                  {c.interactions?.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                      {c.interactions.slice(0, 3).map((it: any) => (
                        <div key={it.id} className="text-xs text-slate-600 dark:text-slate-300 flex justify-between gap-2">
                          <span>• {it.summary}</span>
                          <span className="font-mono text-[11px] text-slate-400 shrink-0">{it.interactionDate}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* 4. IMPACT & ANALYTICS (100% REAL SQL METRICS) */}
      {/* ================================================================= */}
      {section === 'analytics' && impact && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-[#161B22] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">Etki & Kurumsal Analitik</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Tüm göstergeler canlı veritabanı kayıtlarından hesaplanır; sentetik veya tahmini veri üretilmez.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
            {[
              { label: 'Aktif Üye', value: impact.summary.activeMembers, icon: 'groups' },
              {
                label: 'Tamamlanan / Toplam Görev',
                value: `${impact.summary.completedTasks} / ${impact.summary.totalTasks}`,
                icon: 'task_alt',
              },
              {
                label: 'Etkinlik & QR Check-In',
                value: `${impact.summary.totalEvents} (${impact.summary.checkedInAttendees} giriş)`,
                icon: 'qr_code_scanner',
              },
              {
                label: 'Erişilebilirlik Kontrolleri',
                value: `${impact.summary.accessibilityCompletedItems} / ${impact.summary.accessibilityTotalItems}`,
                icon: 'accessibility_new',
              },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="bg-white dark:bg-[#161B22] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5"
              >
                <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-3">
                  <span className="text-xs font-medium">{kpi.label}</span>
                  <span className="material-symbols-outlined text-[20px] text-[#2563EB]">{kpi.icon}</span>
                </div>
                <div className="text-2xl font-bold text-slate-900 dark:text-white">{kpi.value}</div>
              </div>
            ))}
          </div>

          <div className="bg-white dark:bg-[#161B22] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white mb-4">
              Koordinatörlük Bazlı Görev & Üye Dağılımı
            </h3>
            {impact.unitBreakdown?.every((u: any) => u.totalTasks === 0 && u.memberCount === 0) ? (
              <div className="py-10 text-center text-sm text-slate-500">
                Henüz birim görevi veya üyelik kaydı girilmediği için grafik verisi sıfırdır. Görev ve üyelik eklendikçe canlı grafik güncellenir.
              </div>
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={impact.unitBreakdown}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="totalTasks" name="Toplam Görev" fill="#2563EB" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="completedTasks" name="Tamamlanan" fill="#10B981" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="memberCount" name="Üye" fill="#64748B" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
          <ImpactReportsPanel />
        </div>
      )}

      {/* ================================================================= */}
      {/* 5. ASSET & RIGHTS MANAGER */}
      {/* ================================================================= */}
      {section === 'assets' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-[#161B22] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">Dijital Varlık & Telif Hakları Merkezi</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                Konser kayıtları, afişler, görseller, partisyon lisansları ve kullanım süresi takibi.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowNewAsset((v) => !v)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold cursor-pointer shrink-0"
            >
              <span className="material-symbols-outlined text-[18px]">upload_file</span>
              <span>Yeni Varlık Kaydet</span>
            </button>
          </div>

          {showNewAsset && (
            <form
              onSubmit={handleCreateAsset}
              className="bg-white dark:bg-[#161B22] rounded-2xl border border-blue-200 dark:border-blue-900/60 p-5 space-y-4"
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <input
                  required
                  value={assetForm.title}
                  onChange={(e) => setAssetForm({ ...assetForm, title: e.target.value })}
                  placeholder="Varlık başlığı (örn. Sezon Açılış Afişi)"
                  className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
                />
                <input
                  value={assetForm.copyrightHolder}
                  onChange={(e) => setAssetForm({ ...assetForm, copyrightHolder: e.target.value })}
                  placeholder="Telif Sahibi"
                  className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
                />
                <input
                  value={assetForm.licenseType}
                  onChange={(e) => setAssetForm({ ...assetForm, licenseType: e.target.value })}
                  placeholder="Lisans Türü"
                  className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
                />
                <input
                  value={assetForm.usageScope}
                  onChange={(e) => setAssetForm({ ...assetForm, usageScope: e.target.value })}
                  placeholder="Kullanım kapsamı"
                  className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
                />
                <input
                  type="date"
                  value={assetForm.expiresAt}
                  onChange={(e) => setAssetForm({ ...assetForm, expiresAt: e.target.value })}
                  className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
                />
                <input
                  type="file"
                  onChange={handleAssetFileChange}
                  className="h-10 px-2 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                />
              </div>
              <div className="flex justify-end">
                <button type="submit" className="px-5 py-2 rounded-xl bg-[#2563EB] text-white text-sm font-semibold cursor-pointer">
                  Varlığı Kaydet
                </button>
              </div>
            </form>
          )}

          {assets.length === 0 ? (
            <div className="bg-white dark:bg-[#161B22] rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center text-sm text-slate-500">
              Henüz kayıtlı dijital varlık veya telif dosyası bulunmuyor.
            </div>
          ) : (
            <div className="bg-white dark:bg-[#161B22] rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-3 px-4">Varlık</th>
                    <th className="py-3 px-4">Telif Sahibi</th>
                    <th className="py-3 px-4">Lisans</th>
                    <th className="py-3 px-4">Bitiş</th>
                    <th className="py-3 px-4 text-right">Dosya</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {assets.map((a) => (
                    <tr key={a.id}>
                      <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">{a.title}</td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{a.copyrightHolder}</td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{a.licenseType}</td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-500">{a.expiresAt || 'Süresiz'}</td>
                      <td className="py-3 px-4 text-right">
                        {a.hasFile ? (
                          <a
                            href={`/api/assets/${a.id}/download`}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] hover:underline"
                          >
                            <span className="material-symbols-outlined text-[16px]">download</span>
                            İndir
                          </a>
                        ) : (
                          <span className="text-xs text-slate-400">Yalnızca meta</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* 6. RESOURCE & INSTRUMENT MANAGER */}
      {/* ================================================================= */}
      {section === 'resources' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-[#161B22] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5">
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">Kaynak, Enstrüman & Salon Yönetimi</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                Çakışma korumalı ekipman/salon rezervasyonu, teslim alma (checkout) ve iade takibi.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowNewResource((v) => !v)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold cursor-pointer shrink-0"
            >
              <span className="material-symbols-outlined text-[18px]">inventory_2</span>
              <span>Yeni Kaynak Ekle</span>
            </button>
          </div>

          {showNewResource && (
            <form
              onSubmit={handleCreateResource}
              className="bg-white dark:bg-[#161B22] rounded-2xl border border-blue-200 dark:border-blue-900/60 p-5 space-y-4"
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <input
                  required
                  value={resForm.name}
                  onChange={(e) => setResForm({ ...resForm, name: e.target.value })}
                  placeholder="Kaynak adı (örn. Zoom H6 Kayıt Cihazı)"
                  className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
                />
                <select
                  value={resForm.category}
                  onChange={(e) => setResForm({ ...resForm, category: e.target.value })}
                  className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
                >
                  {Object.entries(RESOURCE_CAT_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <input
                  value={resForm.location}
                  onChange={(e) => setResForm({ ...resForm, location: e.target.value })}
                  placeholder="Konum / Depo"
                  className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm"
                />
              </div>
              <div className="flex justify-end">
                <button type="submit" className="px-5 py-2 rounded-xl bg-[#2563EB] text-white text-sm font-semibold cursor-pointer">
                  Envantere Ekle
                </button>
              </div>
            </form>
          )}

          {resources.length === 0 ? (
            <div className="bg-white dark:bg-[#161B22] rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center text-sm text-slate-500">
              Envanterde henüz kayıtlı enstrüman, teknik ekipman veya prova salonu bulunmuyor.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {resources.map((r) => {
                const badge = CONDITION_LABELS[r.conditionStatus] || CONDITION_LABELS.available;
                return (
                  <div
                    key={r.id}
                    className="bg-white dark:bg-[#161B22] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="font-mono text-[11px] text-slate-500">
                          {r.code} · {RESOURCE_CAT_LABELS[r.category] || r.category}
                        </span>
                        <h3 className="text-base font-bold text-slate-900 dark:text-white">{r.name}</h3>
                        {r.location && <p className="text-xs text-slate-500">Konum: {r.location}</p>}
                      </div>
                      <span className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>

                    <div className="flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingResourceId(editingResourceId === r.id ? null : r.id);
                          setEditResForm({
                            name: r.name || '',
                            category: r.category || 'equipment',
                            location: r.location || '',
                            conditionStatus: r.conditionStatus || 'available',
                            notes: r.notes || '',
                          });
                        }}
                        className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Düzenle
                      </button>
                      {isExecutive && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteResource(r.id)}
                          className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                        >
                          Sil
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setReserveTarget(reserveTarget === r.id ? null : r.id)}
                        className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-[#2563EB] dark:text-blue-300 cursor-pointer"
                      >
                        Rezervasyon Oluştur
                      </button>
                    </div>

                    {editingResourceId === r.id && (
                      <form
                        onSubmit={(e) => void handleUpdateResource(e, r.id)}
                        className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            required
                            value={editResForm.name}
                            onChange={(e) => setEditResForm({ ...editResForm, name: e.target.value })}
                            placeholder="Kaynak adı"
                            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                          />
                          <select
                            value={editResForm.category}
                            onChange={(e) => setEditResForm({ ...editResForm, category: e.target.value })}
                            className="h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                          >
                            {Object.entries(RESOURCE_CAT_LABELS).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v}
                              </option>
                            ))}
                          </select>
                          <input
                            value={editResForm.location}
                            onChange={(e) => setEditResForm({ ...editResForm, location: e.target.value })}
                            placeholder="Konum / Depo"
                            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                          />
                          <select
                            value={editResForm.conditionStatus}
                            onChange={(e) => setEditResForm({ ...editResForm, conditionStatus: e.target.value })}
                            className="h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                          >
                            {Object.entries(CONDITION_LABELS).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingResourceId(null)}
                            className="px-3 h-8 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 cursor-pointer"
                          >
                            İptal
                          </button>
                          <button
                            type="submit"
                            className="px-3 h-8 rounded-lg bg-[#2563EB] text-white text-xs font-semibold cursor-pointer"
                          >
                            Güncelle
                          </button>
                        </div>
                      </form>
                    )}

                    {reserveTarget === r.id && (
                      <form onSubmit={handleReserveResource} className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <input
                          required
                          value={reserveForm.purpose}
                          onChange={(e) => setReserveForm({ ...reserveForm, purpose: e.target.value })}
                          placeholder="Kullanım amacı (örn. Ensemble provası)"
                          className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            required
                            type="datetime-local"
                            value={reserveForm.startAt}
                            onChange={(e) => setReserveForm({ ...reserveForm, startAt: e.target.value })}
                            className="h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                          />
                          <input
                            required
                            type="datetime-local"
                            value={reserveForm.endAt}
                            onChange={(e) => setReserveForm({ ...reserveForm, endAt: e.target.value })}
                            className="h-9 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                          />
                        </div>
                        <button type="submit" className="w-full h-9 rounded-lg bg-[#2563EB] text-white text-xs font-semibold cursor-pointer">
                          Rezervasyonu Onayla
                        </button>
                      </form>
                    )}

                    {r.reservations?.length > 0 && (
                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                        {r.reservations.slice(0, 3).map((rv: any) => (
                          <div key={rv.id} className="flex items-center justify-between gap-2 text-xs">
                            <div>
                              <span className="font-medium text-slate-800 dark:text-slate-200">{rv.purpose}</span>
                              <span className="text-slate-400"> · {rv.reserverName}</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {rv.status === 'reserved' && (
                                <button
                                  type="button"
                                  onClick={() => handleReservationStatus(rv.id, 'checked_out')}
                                  className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-medium cursor-pointer"
                                >
                                  Teslim Al
                                </button>
                              )}
                              {rv.status === 'checked_out' && (
                                <button
                                  type="button"
                                  onClick={() => handleReservationStatus(rv.id, 'returned')}
                                  className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-medium cursor-pointer"
                                >
                                  İade Et
                                </button>
                              )}
                              {rv.status === 'returned' && <span className="text-emerald-600 font-medium">İade edildi</span>}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
