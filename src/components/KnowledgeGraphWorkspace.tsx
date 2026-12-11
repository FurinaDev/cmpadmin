import React, { useEffect, useMemo, useState } from 'react';
import {
  Network,
  Link2,
  Plus,
  Trash2,
  ArrowUpRight,
  Search,
  RefreshCw,
  MessageSquare,
  Send,
  Layers,
} from 'lucide-react';
import { apiFetch } from '../lib/api';

export interface GraphLink {
  id: number;
  sourceType: string;
  sourceId: number;
  sourceTitle: string;
  targetType: string;
  targetId: number;
  targetTitle: string;
  relationType: string;
  note: string | null;
  createdAt: string;
}

interface CatalogItem {
  entityType: string;
  entityId: number;
  title: string;
  subtitle?: string;
}

const ENTITY_LABELS: Record<string, string> = {
  task: 'Görev',
  project: 'Proje',
  event: 'Etkinlik',
  document: 'Belge',
  unit: 'Birim',
  member: 'Üye',
  funding: 'Fon / Hibe',
  production: 'Üretim',
  contract: 'Sözleşme',
  kb: 'Bilgi Bankası',
  artist_work: 'Sanatçı Eseri',
  accessibility: 'Erişilebilirlik',
};

const RELATION_LABELS: Record<string, string> = {
  related_to: 'İlişkili',
  depends_on: 'Bağımlı',
  blocks: 'Engelliyor',
  funds: 'Finanse Ediyor',
  produces: 'Üretiyor',
  documents: 'Belgeliyor',
  assigned_to: 'Sorumlu',
  part_of: 'Parçası',
};

const ENTITY_COLORS: Record<string, string> = {
  task: '#004AC6',
  project: '#2563EB',
  event: '#7C3AED',
  document: '#0F766E',
  unit: '#1A1C1C',
  member: '#0369A1',
  funding: '#15803D',
  production: '#B45309',
  contract: '#9333EA',
  kb: '#434655',
  artist_work: '#BE185D',
  accessibility: '#0D9488',
};

export function RelatedRecordsPanel({
  entityType,
  entityId,
  onNavigate,
  compact = false,
}: {
  entityType: string;
  entityId: number;
  onNavigate?: (targetType: string, targetId: number) => void;
  compact?: boolean;
}) {
  const [links, setLinks] = useState<GraphLink[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [targetKey, setTargetKey] = useState('');
  const [relationType, setRelationType] = useState('related_to');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadLinks = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{ links: GraphLink[] }>(
        `/graph/links?entityType=${encodeURIComponent(entityType)}&entityId=${entityId}`
      );
      setLinks(data.links || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'İlişkili kayıtlar yüklenemedi.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadLinks();
  }, [entityType, entityId]);

  const openAdd = async () => {
    setShowAdd((prev) => !prev);
    if (catalog.length === 0) {
      try {
        const res = await apiFetch<{ items: CatalogItem[] }>('/graph/catalog');
        setCatalog(res.items || []);
      } catch {
        // Ignore catalog error here; shown on submit
      }
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetKey) return;
    const [tType, tIdStr] = targetKey.split(':');
    const tId = Number(tIdStr);
    if (!tType || !tId) return;
    setSaving(true);
    setError(null);
    try {
      await apiFetch('/graph/links', {
        method: 'POST',
        body: JSON.stringify({
          sourceType: entityType,
          sourceId: entityId,
          targetType: tType,
          targetId: tId,
          relationType,
          note: note.trim() || null,
        }),
      });
      setTargetKey('');
      setNote('');
      setShowAdd(false);
      await loadLinks();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bağlantı oluşturulamadı.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiFetch(`/graph/links/${id}`, { method: 'DELETE' });
      setLinks((prev) => prev.filter((l) => l.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bağlantı silinemedi.');
    }
  };

  return (
    <div className="bg-white border border-[#E8E8E8] rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Link2 className="w-4 h-4 text-[#004AC6]" />
          <h4 className="text-sm font-semibold text-[#1A1C1C]">İlişkili Kayıtlar</h4>
          <span className="text-xs text-[#434655] bg-[#F3F3F3] px-2 py-0.5 rounded-full">
            {links.length}
          </span>
        </div>
        <button
          type="button"
          onClick={() => void openAdd()}
          className="inline-flex items-center gap-1 text-xs font-medium text-[#004AC6] hover:bg-[#F3F3F3] px-2.5 py-1.5 rounded-lg transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          Bağla
        </button>
      </div>

      {error && (
        <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
          {error}
        </div>
      )}

      {showAdd && (
        <form onSubmit={handleAdd} className="bg-[#F9F9F9] border border-[#E8E8E8] rounded-lg p-3 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select
              value={targetKey}
              onChange={(e) => setTargetKey(e.target.value)}
              required
              className="w-full text-xs bg-white border border-[#E8E8E8] rounded-lg px-2.5 py-2 text-[#1A1C1C]"
            >
              <option value="">Hedef kayıt seçin...</option>
              {catalog
                .filter((c) => !(c.entityType === entityType && c.entityId === entityId))
                .map((c) => (
                  <option key={`${c.entityType}:${c.entityId}`} value={`${c.entityType}:${c.entityId}`}>
                    [{ENTITY_LABELS[c.entityType] || c.entityType}] {c.title}
                  </option>
                ))}
            </select>
            <select
              value={relationType}
              onChange={(e) => setRelationType(e.target.value)}
              className="w-full text-xs bg-white border border-[#E8E8E8] rounded-lg px-2.5 py-2 text-[#1A1C1C]"
            >
              {Object.entries(RELATION_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="İsteğe bağlı ilişki notu..."
              className="flex-1 text-xs bg-white border border-[#E8E8E8] rounded-lg px-2.5 py-1.5 text-[#1A1C1C]"
            />
            <button
              type="submit"
              disabled={saving || !targetKey}
              className="text-xs font-medium bg-[#004AC6] text-white px-3 py-1.5 rounded-lg hover:bg-[#003DA5] disabled:opacity-50"
            >
              {saving ? 'Kaydediliyor...' : 'Ekle'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="text-xs text-[#434655]">İlişkiler yükleniyor...</p>
      ) : links.length === 0 ? (
        <p className="text-xs text-[#434655]">
          {compact ? 'Henüz bağlı kayıt yok.' : 'Bu kayıt için erişiminiz kapsamında tanımlı bir ilişki bulunmuyor.'}
        </p>
      ) : (
        <ul className="divide-y divide-[#E8E8E8]">
          {links.map((link) => {
            const isSource = link.sourceType === entityType && link.sourceId === entityId;
            const otherType = isSource ? link.targetType : link.sourceType;
            const otherId = isSource ? link.targetId : link.sourceId;
            const otherTitle = isSource ? link.targetTitle : link.sourceTitle;
            return (
              <li key={link.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className="inline-block w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: ENTITY_COLORS[otherType] || '#434655' }}
                    />
                    <span className="font-medium text-[#434655]">
                      {ENTITY_LABELS[otherType] || otherType}
                    </span>
                    <span className="text-[#434655]">·</span>
                    <span className="bg-[#F3F3F3] text-[#1A1C1C] px-1.5 py-0.5 rounded text-[11px]">
                      {RELATION_LABELS[link.relationType] || link.relationType}
                    </span>
                  </div>
                  <p className="font-medium text-[#1A1C1C] truncate mt-0.5">{otherTitle}</p>
                  {link.note && <p className="text-[11px] text-[#434655] truncate">{link.note}</p>}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {onNavigate && (
                    <button
                      type="button"
                      onClick={() => onNavigate(otherType, otherId)}
                      title="Kayda git"
                      className="p-1.5 text-[#434655] hover:text-[#004AC6] hover:bg-[#F3F3F3] rounded-lg"
                    >
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleDelete(link.id)}
                    title="Bağlantıyı kaldır"
                    className="p-1.5 text-[#434655] hover:text-red-600 hover:bg-red-50 rounded-lg"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

interface EntityComment {
  id: number;
  authorName: string;
  body: string;
  createdAt: string;
}

export function UniversalCommentsPanel({
  entityType,
  entityId,
}: {
  entityType: string;
  entityId: number;
}) {
  const [comments, setComments] = useState<EntityComment[]>([]);
  const [body, setBody] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ comments: EntityComment[] }>(
        `/common/comments?entityType=${encodeURIComponent(entityType)}&entityId=${entityId}`
      );
      setComments(data.comments || []);
    } catch {
      setComments([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [entityType, entityId]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    setSending(true);
    try {
      await apiFetch('/common/comments', {
        method: 'POST',
        body: JSON.stringify({ entityType, entityId, body: body.trim() }),
      });
      setBody('');
      await load();
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="bg-white border border-[#E8E8E8] rounded-xl p-4 space-y-3">
      <div className="flex items-center gap-2">
        <MessageSquare className="w-4 h-4 text-[#004AC6]" />
        <h4 className="text-sm font-semibold text-[#1A1C1C]">Kurumsal Notlar & Yorumlar</h4>
        <span className="text-xs text-[#434655] bg-[#F3F3F3] px-2 py-0.5 rounded-full">
          {comments.length}
        </span>
      </div>
      {loading ? (
        <p className="text-xs text-[#434655]">Yükleniyor...</p>
      ) : comments.length === 0 ? (
        <p className="text-xs text-[#434655]">Henüz yorum eklenmemiş.</p>
      ) : (
        <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
          {comments.map((c) => (
            <div key={c.id} className="bg-[#F9F9F9] border border-[#E8E8E8] rounded-lg px-3 py-2">
              <div className="flex items-center justify-between text-[11px] text-[#434655]">
                <span className="font-semibold text-[#1A1C1C]">{c.authorName}</span>
                <span>{new Date(c.createdAt).toLocaleString('tr-TR')}</span>
              </div>
              <p className="text-xs text-[#1A1C1C] mt-1 whitespace-pre-wrap">{c.body}</p>
            </div>
          ))}
        </div>
      )}
      <form onSubmit={submit} className="flex items-center gap-2">
        <input
          type="text"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Kayıtla ilgili not veya değerlendirme yazın..."
          className="flex-1 text-xs bg-[#F9F9F9] border border-[#E8E8E8] rounded-lg px-3 py-2 text-[#1A1C1C]"
        />
        <button
          type="submit"
          disabled={sending || !body.trim()}
          className="inline-flex items-center gap-1.5 text-xs font-medium bg-[#1A1C1C] text-white px-3 py-2 rounded-lg hover:bg-[#004AC6] disabled:opacity-50 transition-colors"
        >
          <Send className="w-3.5 h-3.5" />
          Gönder
        </button>
      </form>
    </div>
  );
}

export function KnowledgeGraphWorkspace({
  onNavigateEntity,
}: {
  onNavigateEntity?: (entityType: string, entityId: number) => void;
}) {
  const [links, setLinks] = useState<GraphLink[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [viewMode, setViewMode] = useState<'graph' | 'list'>('graph');
  const [sourceKey, setSourceKey] = useState('');
  const [targetKey, setTargetKey] = useState('');
  const [relationType, setRelationType] = useState('related_to');
  const [note, setNote] = useState('');
  const [creating, setCreating] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [linksRes, catalogRes] = await Promise.all([
        apiFetch<{ links: GraphLink[] }>('/graph/links'),
        apiFetch<{ items: CatalogItem[] }>('/graph/catalog'),
      ]);
      setLinks(linksRes.links || []);
      setCatalog(catalogRes.items || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bilgi grafiği verileri alınamadı.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const filteredLinks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return links.filter((l) => {
      if (typeFilter !== 'all' && l.sourceType !== typeFilter && l.targetType !== typeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        l.sourceTitle.toLowerCase().includes(q) ||
        l.targetTitle.toLowerCase().includes(q) ||
        (l.note || '').toLowerCase().includes(q) ||
        (RELATION_LABELS[l.relationType] || l.relationType).toLowerCase().includes(q)
      );
    });
  }, [links, query, typeFilter]);

  const graphLayout = useMemo(() => {
    const nodeMap = new Map<
      string,
      { key: string; entityType: string; entityId: number; title: string; x: number; y: number }
    >();
    filteredLinks.forEach((l) => {
      const sKey = `${l.sourceType}:${l.sourceId}`;
      const tKey = `${l.targetType}:${l.targetId}`;
      if (!nodeMap.has(sKey)) {
        nodeMap.set(sKey, {
          key: sKey,
          entityType: l.sourceType,
          entityId: l.sourceId,
          title: l.sourceTitle,
          x: 0,
          y: 0,
        });
      }
      if (!nodeMap.has(tKey)) {
        nodeMap.set(tKey, {
          key: tKey,
          entityType: l.targetType,
          entityId: l.targetId,
          title: l.targetTitle,
          x: 0,
          y: 0,
        });
      }
    });
    const nodes = Array.from(nodeMap.values());
    const cx = 420;
    const cy = 220;
    const rx = Math.min(310, 140 + nodes.length * 14);
    const ry = Math.min(165, 95 + nodes.length * 8);
    nodes.forEach((n, idx) => {
      const angle = (idx / Math.max(1, nodes.length)) * Math.PI * 2 - Math.PI / 2;
      n.x = cx + Math.cos(angle) * rx;
      n.y = cy + Math.sin(angle) * ry;
    });
    return { nodes, nodeMap };
  }, [filteredLinks]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceKey || !targetKey || sourceKey === targetKey) return;
    const [sType, sIdStr] = sourceKey.split(':');
    const [tType, tIdStr] = targetKey.split(':');
    setCreating(true);
    setError(null);
    try {
      await apiFetch('/graph/links', {
        method: 'POST',
        body: JSON.stringify({
          sourceType: sType,
          sourceId: Number(sIdStr),
          targetType: tType,
          targetId: Number(tIdStr),
          relationType,
          note: note.trim() || null,
        }),
      });
      setSourceKey('');
      setTargetKey('');
      setNote('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'İlişki kaydedilemedi.');
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiFetch(`/graph/links/${id}`, { method: 'DELETE' });
      setLinks((prev) => prev.filter((l) => l.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bağlantı silinemedi.');
    }
  };

  return (
    <div className="space-y-6 cmp-enter">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#004AC6]">
            ÇMP Bilgi Grafiği
          </p>
          <h1 className="text-2xl font-bold text-[#1A1C1C] mt-1">
            Kurumsal İlişki Haritası & Kayıt Bağlantıları
          </h1>
          <p className="text-sm text-[#434655] mt-1">
            Yalnızca erişim yetkiniz bulunan görev, proje, etkinlik, belge, fon ve üretim kayıtları arasındaki canlı bağlantılar.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex bg-[#F3F3F3] p-1 rounded-xl border border-[#E8E8E8]">
            <button
              type="button"
              onClick={() => setViewMode('graph')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                viewMode === 'graph' ? 'bg-white text-[#1A1C1C] shadow-xs' : 'text-[#434655]'
              }`}
            >
              İlişki Ağı
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                viewMode === 'list' ? 'bg-white text-[#1A1C1C] shadow-xs' : 'text-[#434655]'
              }`}
            >
              Liste ({filteredLinks.length})
            </button>
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-[#E8E8E8] rounded-xl text-[#1A1C1C] hover:bg-[#F3F3F3]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Yenile
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-xl">
          {error}
        </div>
      )}

      {/* Inline Create Link Card */}
      <form
        onSubmit={handleCreate}
        className="bg-white border border-[#E8E8E8] rounded-2xl p-4 sm:p-5 space-y-3"
      >
        <div className="flex items-center gap-2">
          <Network className="w-4 h-4 text-[#004AC6]" />
          <h2 className="text-sm font-semibold text-[#1A1C1C]">Yeni Kayıt Bağlantısı Oluştur</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <select
            value={sourceKey}
            onChange={(e) => setSourceKey(e.target.value)}
            required
            className="text-xs bg-[#F9F9F9] border border-[#E8E8E8] rounded-xl px-3 py-2.5 text-[#1A1C1C]"
          >
            <option value="">Kaynak kayıt seçin...</option>
            {catalog.map((c) => (
              <option key={`s-${c.entityType}:${c.entityId}`} value={`${c.entityType}:${c.entityId}`}>
                [{ENTITY_LABELS[c.entityType] || c.entityType}] {c.title}
              </option>
            ))}
          </select>
          <select
            value={relationType}
            onChange={(e) => setRelationType(e.target.value)}
            className="text-xs bg-[#F9F9F9] border border-[#E8E8E8] rounded-xl px-3 py-2.5 text-[#1A1C1C]"
          >
            {Object.entries(RELATION_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
          <select
            value={targetKey}
            onChange={(e) => setTargetKey(e.target.value)}
            required
            className="text-xs bg-[#F9F9F9] border border-[#E8E8E8] rounded-xl px-3 py-2.5 text-[#1A1C1C]"
          >
            <option value="">Hedef kayıt seçin...</option>
            {catalog.map((c) => (
              <option key={`t-${c.entityType}:${c.entityId}`} value={`${c.entityType}:${c.entityId}`}>
                [{ENTITY_LABELS[c.entityType] || c.entityType}] {c.title}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Açıklama notu..."
              className="flex-1 text-xs bg-[#F9F9F9] border border-[#E8E8E8] rounded-xl px-3 py-2.5 text-[#1A1C1C]"
            />
            <button
              type="submit"
              disabled={creating || !sourceKey || !targetKey || sourceKey === targetKey}
              className="inline-flex items-center gap-1.5 text-xs font-semibold bg-[#004AC6] text-white px-4 py-2.5 rounded-xl hover:bg-[#003DA5] disabled:opacity-50 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Bağla
            </button>
          </div>
        </div>
      </form>

      {/* Filter Bar */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#434655] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Kayıt başlığı, ilişki türü veya not içinde ara..."
            className="w-full text-sm bg-white border border-[#E8E8E8] rounded-xl pl-9 pr-3 py-2 text-[#1A1C1C]"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="text-sm bg-white border border-[#E8E8E8] rounded-xl px-3 py-2 text-[#1A1C1C]"
        >
          <option value="all">Tüm Kayıt Türleri</option>
          {Object.entries(ENTITY_LABELS).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="bg-white border border-[#E8E8E8] rounded-2xl p-10 text-center text-sm text-[#434655]">
          Kurumsal bilgi grafiği yükleniyor...
        </div>
      ) : filteredLinks.length === 0 ? (
        <div className="bg-white border border-[#E8E8E8] rounded-2xl p-10 text-center space-y-2">
          <Layers className="w-8 h-8 text-[#434655] mx-auto opacity-60" />
          <p className="text-sm font-semibold text-[#1A1C1C]">Henüz bağlantılı kayıt bulunmuyor</p>
          <p className="text-xs text-[#434655] max-w-md mx-auto">
            Yukarıdaki formdan mevcut görev, proje, etkinlik, belge, birim veya fon kayıtları arasında gerçek bağlantılar oluşturabilirsiniz.
          </p>
        </div>
      ) : viewMode === 'graph' ? (
        <div className="bg-white border border-[#E8E8E8] rounded-2xl p-4 overflow-x-auto">
          <svg viewBox="0 0 840 440" className="w-full min-w-[680px] h-[420px]">
            <defs>
              <marker
                id="kg-arrow"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#94A3B8" />
              </marker>
            </defs>
            {filteredLinks.map((l) => {
              const s = graphLayout.nodeMap.get(`${l.sourceType}:${l.sourceId}`);
              const t = graphLayout.nodeMap.get(`${l.targetType}:${l.targetId}`);
              if (!s || !t) return null;
              const mx = (s.x + t.x) / 2;
              const my = (s.y + t.y) / 2 - 14;
              return (
                <g key={l.id}>
                  <path
                    d={`M ${s.x} ${s.y} Q ${mx} ${my} ${t.x} ${t.y}`}
                    fill="none"
                    stroke="#CBD5E1"
                    strokeWidth="2"
                    markerEnd="url(#kg-arrow)"
                  />
                  <text
                    x={mx}
                    y={my - 4}
                    textAnchor="middle"
                    className="text-[10px] fill-[#434655] font-medium"
                  >
                    {RELATION_LABELS[l.relationType] || l.relationType}
                  </text>
                </g>
              );
            })}
            {graphLayout.nodes.map((node) => (
              <g
                key={node.key}
                transform={`translate(${node.x - 76}, ${node.y - 22})`}
                className="cursor-pointer"
                onClick={() => onNavigateEntity?.(node.entityType, node.entityId)}
              >
                <rect
                  width="152"
                  height="44"
                  rx="12"
                  fill="#FFFFFF"
                  stroke={ENTITY_COLORS[node.entityType] || '#CBD5E1'}
                  strokeWidth="1.5"
                />
                <circle
                  cx="14"
                  cy="15"
                  r="4"
                  fill={ENTITY_COLORS[node.entityType] || '#434655'}
                />
                <text x="24" y="18" className="text-[9px] font-semibold fill-[#434655]">
                  {ENTITY_LABELS[node.entityType] || node.entityType}
                </text>
                <text x="12" y="34" className="text-[11px] font-semibold fill-[#1A1C1C]">
                  {node.title.length > 20 ? `${node.title.slice(0, 19)}…` : node.title}
                </text>
              </g>
            ))}
          </svg>
        </div>
      ) : (
        <div className="bg-white border border-[#E8E8E8] rounded-2xl divide-y divide-[#E8E8E8]">
          {filteredLinks.map((l) => (
            <div
              key={l.id}
              className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap text-sm">
                  <button
                    type="button"
                    onClick={() => onNavigateEntity?.(l.sourceType, l.sourceId)}
                    className="font-semibold text-[#1A1C1C] hover:text-[#004AC6]"
                  >
                    [{ENTITY_LABELS[l.sourceType] || l.sourceType}] {l.sourceTitle}
                  </button>
                  <span className="text-xs px-2 py-0.5 rounded-full bg-[#F3F3F3] text-[#004AC6] font-medium">
                    {RELATION_LABELS[l.relationType] || l.relationType}
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigateEntity?.(l.targetType, l.targetId)}
                    className="font-semibold text-[#1A1C1C] hover:text-[#004AC6]"
                  >
                    [{ENTITY_LABELS[l.targetType] || l.targetType}] {l.targetTitle}
                  </button>
                </div>
                {l.note && <p className="text-xs text-[#434655]">{l.note}</p>}
              </div>
              <button
                type="button"
                onClick={() => void handleDelete(l.id)}
                className="self-start sm:self-center inline-flex items-center gap-1 text-xs text-red-600 hover:bg-red-50 px-2.5 py-1.5 rounded-lg"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Kaldır
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
