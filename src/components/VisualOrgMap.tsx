import React, { useEffect, useState, useCallback } from 'react';
import { Mail, Phone, ExternalLink, X, Network } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

interface PersonNode {
  id: number;
  fullName: string;
  email?: string;
  title?: string;
  globalRole?: string;
  roleKey?: string;
  phone?: string;
  linkedinUrl?: string;
  organRole?: string;
}

export function VisualOrgMap() {
  const [entities, setEntities] = useState<{ slug: string; name: string; entityType: string }[]>([]);
  const [selectedSlug, setSelectedSlug] = useState('cmp');
  const [mapData, setMapData] = useState<any>(null);
  const [selectedPerson, setSelectedPerson] = useState<PersonNode | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void apiRequest<{ entities: any[] }>('/v4/entities')
      .then((res) => setEntities(res.entities || []))
      .catch(() => {});
  }, []);

  const loadMap = useCallback(async (slug: string) => {
    setLoading(true);
    try {
      const res = await apiRequest<any>(`/v4/entities/${encodeURIComponent(slug)}/org-map`);
      setMapData(res);
    } catch {
      setMapData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMap(selectedSlug);
  }, [selectedSlug, loadMap]);

  return (
    <section
      aria-label="İnteraktif Görsel Organizasyon Haritası"
      className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Network className="w-4 h-4 text-[#004AC6] dark:text-blue-400" />
          <div>
            <h2 className="text-sm font-semibold text-[#1A1C1C] dark:text-white">
              Görsel Organizasyon Haritası
            </h2>
            <p className="text-xs text-[#6B7280] dark:text-slate-400">
              Kurum veya girişim seçin; kişi düğümüne tıklayarak görev ve iletişim kartını açın
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {(entities.length > 0 ? entities : [{ slug: 'cmp', name: 'CMP' }]).map((ent) => (
            <button
              key={ent.slug}
              type="button"
              onClick={() => {
                setSelectedSlug(ent.slug);
                setSelectedPerson(null);
              }}
              className={`h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                selectedSlug === ent.slug
                  ? 'bg-[#004AC6] text-white'
                  : 'border border-[#E5E7EB] dark:border-slate-700 text-[#434655] dark:text-slate-300 hover:bg-[#F3F4F6] dark:hover:bg-slate-800'
              }`}
            >
              {ent.name}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <p className="text-xs text-[#6B7280]">Organizasyon yapısı yükleniyor...</p>
      ) : !mapData ? (
        <p className="text-xs text-[#6B7280]">Bu yapının organizasyon haritası görüntülenemedi.</p>
      ) : selectedSlug === 'cmp' ? (
        <div className="space-y-4">
          {/* Executive level */}
          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
              Üst Yönetim ve Genel Sekreterlik
            </div>
            <div className="flex flex-wrap gap-2.5">
              {(mapData.executives || []).map((p: PersonNode) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedPerson(p)}
                  className="text-left rounded-lg border border-[#D1D9E6] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] hover:border-[#004AC6] px-3.5 py-2.5 cursor-pointer transition-colors"
                >
                  <div className="text-xs font-bold text-[#1A1C1C] dark:text-white">{p.fullName}</div>
                  <div className="text-[11px] text-[#6B7280]">{p.title || p.globalRole}</div>
                </button>
              ))}
            </div>
          </div>

          {/* 5 Active Directorates */}
          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
              Aktif Koordinatörlükler ({(mapData.unitNodes || []).length})
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {(mapData.unitNodes || []).map((unit: any) => (
                <div
                  key={unit.id}
                  className="rounded-lg border border-[#E5E7EB] dark:border-slate-800 bg-[#FAFAFB] dark:bg-[#0D1117] p-3 space-y-2"
                >
                  <div>
                    <div className="text-xs font-bold text-[#1A1C1C] dark:text-white">{unit.name}</div>
                    <div className="text-[11px] text-[#6B7280]">{unit.officialEmail || 'Resmi adres tanımlı değil'}</div>
                  </div>
                  <div className="space-y-1 text-xs">
                    {(unit.coordinators || []).map((c: PersonNode) => (
                      <button
                        key={`c-${c.id}`}
                        type="button"
                        onClick={() => setSelectedPerson(c)}
                        className="w-full text-left px-2 py-1 rounded hover:bg-white dark:hover:bg-slate-800 cursor-pointer flex items-center justify-between"
                      >
                        <span className="font-semibold text-[#1A1C1C] dark:text-slate-100">{c.fullName}</span>
                        <span className="text-[11px] text-[#004AC6] dark:text-blue-400">Koordinatör</span>
                      </button>
                    ))}
                    {(unit.responsibles || []).map((r: PersonNode) => (
                      <button
                        key={`r-${r.id}`}
                        type="button"
                        onClick={() => setSelectedPerson(r)}
                        className="w-full text-left px-2 py-1 rounded hover:bg-white dark:hover:bg-slate-800 cursor-pointer flex items-center justify-between"
                      >
                        <span className="text-[#1A1C1C] dark:text-slate-200">{r.fullName}</span>
                        <span className="text-[11px] text-[#6B7280]">Sorumlu</span>
                      </button>
                    ))}
                    {(unit.members || []).map((m: PersonNode) => (
                      <button
                        key={`m-${m.id}`}
                        type="button"
                        onClick={() => setSelectedPerson(m)}
                        className="w-full text-left px-2 py-1 rounded hover:bg-white dark:hover:bg-slate-800 cursor-pointer flex items-center justify-between"
                      >
                        <span className="text-[#434655] dark:text-slate-300">{m.fullName}</span>
                        <span className="text-[11px] text-[#6B7280]">Üye</span>
                      </button>
                    ))}
                    {(unit.coordinators || []).length === 0 &&
                      (unit.responsibles || []).length === 0 &&
                      (unit.members || []).length === 0 && (
                        <p className="text-[11px] text-[#9CA3AF]">Henüz aktif atama yok.</p>
                      )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {(mapData.advisoryBoard || []).length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                Bağımsız Danışma Kurulu (İç Operasyondan İzole)
              </div>
              <div className="flex flex-wrap gap-2">
                {(mapData.advisoryBoard || []).map((p: PersonNode) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedPerson(p)}
                    className="text-left rounded-lg border border-[#E5E7EB] dark:border-slate-800 px-3 py-2 text-xs hover:border-[#004AC6] cursor-pointer"
                  >
                    <div className="font-semibold text-[#1A1C1C] dark:text-white">{p.fullName}</div>
                    <div className="text-[11px] text-[#6B7280]">{p.title || 'Danışma Kurulu Üyesi'}</div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="text-xs text-[#6B7280]">
            {mapData.entity?.name} · Aşama: {mapData.entity?.stage} · Hukuki Durum: {mapData.entity?.legalStatus}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {(mapData.entityMembers || []).map((m: PersonNode) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setSelectedPerson(m)}
                className="text-left rounded-lg border border-[#E5E7EB] dark:border-slate-800 bg-[#FAFAFB] dark:bg-[#0D1117] p-3 hover:border-[#004AC6] cursor-pointer"
              >
                <div className="text-xs font-bold text-[#1A1C1C] dark:text-white">{m.fullName}</div>
                <div className="text-[11px] text-[#6B7280]">{m.title || m.roleKey}</div>
              </button>
            ))}
            {(mapData.parantezMembers || []).map((pm: PersonNode) => (
              <button
                key={`pm-${pm.id}`}
                type="button"
                onClick={() => setSelectedPerson(pm)}
                className="text-left rounded-lg border border-[#E5E7EB] dark:border-slate-800 bg-[#FAFAFB] dark:bg-[#0D1117] p-3 hover:border-[#004AC6] cursor-pointer"
              >
                <div className="text-xs font-bold text-[#1A1C1C] dark:text-white">{pm.fullName}</div>
                <div className="text-[11px] text-[#6B7280]">{pm.organRole || 'Dernek Üyesi'}</div>
              </button>
            ))}
            {(mapData.entityMembers || []).length === 0 && (mapData.parantezMembers || []).length === 0 && (
              <p className="text-xs text-[#6B7280]">Bu yapıya henüz rol/üyelik atanmamış.</p>
            )}
          </div>
        </div>
      )}

      {/* Selected Person Quick Card */}
      {selectedPerson && (
        <div className="rounded-lg border border-[#D1D9E6] dark:border-slate-700 bg-[#F9FAFB] dark:bg-[#0D1117] p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-bold text-[#1A1C1C] dark:text-white">{selectedPerson.fullName}</div>
            <div className="text-xs text-[#6B7280]">
              {selectedPerson.title || selectedPerson.roleKey || selectedPerson.organRole || selectedPerson.globalRole}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {selectedPerson.email && (
              <a
                href={`mailto:${selectedPerson.email}`}
                className="h-8 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#161B22] inline-flex items-center gap-1.5 text-[#1A1C1C] dark:text-slate-200 hover:border-[#004AC6]"
              >
                <Mail className="w-3.5 h-3.5" /> {selectedPerson.email}
              </a>
            )}
            {selectedPerson.phone && (
              <a
                href={`tel:${selectedPerson.phone}`}
                className="h-8 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#161B22] inline-flex items-center gap-1.5 text-[#1A1C1C] dark:text-slate-200"
              >
                <Phone className="w-3.5 h-3.5" /> {selectedPerson.phone}
              </a>
            )}
            {selectedPerson.linkedinUrl && (
              <a
                href={selectedPerson.linkedinUrl}
                target="_blank"
                rel="noreferrer"
                className="h-8 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#161B22] inline-flex items-center gap-1.5 text-[#004AC6] dark:text-blue-400"
              >
                <ExternalLink className="w-3.5 h-3.5" /> LinkedIn
              </a>
            )}
            <button
              type="button"
              onClick={() => setSelectedPerson(null)}
              aria-label="Kişi kartını kapat"
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-[#6B7280] hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
