import React, { useEffect, useState, useCallback } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { UnitCapacityRiskReport } from '../domain/capacityRisk.ts';

interface UnitCapacityRiskPanelProps {
  onSelectUnit?: (unitSlug: string) => void;
}

const RISK_STYLES: Record<string, { dot: string; text: string }> = {
  normal: { dot: 'bg-emerald-500', text: 'text-emerald-700 dark:text-emerald-400' },
  attention: { dot: 'bg-amber-500', text: 'text-amber-700 dark:text-amber-400' },
  high: { dot: 'bg-orange-500', text: 'text-orange-700 dark:text-orange-400' },
  critical: { dot: 'bg-rose-600', text: 'text-rose-700 dark:text-rose-400' },
};

const CAPACITY_BAR_COLOR: Record<string, string> = {
  insufficient_data: 'bg-slate-300 dark:bg-slate-700',
  comfortable: 'bg-emerald-500',
  balanced: 'bg-[#004AC6]',
  high_load: 'bg-amber-500',
  overloaded: 'bg-rose-600',
};

export function UnitCapacityRiskPanel({ onSelectUnit }: UnitCapacityRiskPanelProps) {
  const [windowDays, setWindowDays] = useState<7 | 14 | 30>(14);
  const [reports, setReports] = useState<UnitCapacityRiskReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ windowDays: number; units: UnitCapacityRiskReport[] }>(
        `/v4/capacity/units?days=${windowDays}`,
      );
      setReports(res.units || []);
    } catch (err: any) {
      setError(err?.message || 'Birim kapasite verileri yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [windowDays]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  return (
    <section
      aria-label="Birim Kapasite ve Operasyonel Risk"
      className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#161B22] p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-[#1A1C1C] dark:text-white">
            Birim Kapasitesi ve Operasyonel Risk
          </h2>
          <p className="text-xs text-[#6B7280] dark:text-slate-400">
            Gerçek haftalık saat kapasitesi (çoklu birim orantılı bölünür) ile aktif iş yükü karşılaştırması
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {([7, 14, 30] as const).map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => setWindowDays(days)}
              className={`h-7 px-2.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                windowDays === days
                  ? 'bg-[#1A1C1C] dark:bg-white text-white dark:text-[#1A1C1C]'
                  : 'text-[#434655] dark:text-slate-400 hover:bg-[#F3F4F6] dark:hover:bg-slate-800'
              }`}
            >
              {days} gün
            </button>
          ))}
          <button
            type="button"
            onClick={() => void loadData()}
            aria-label="Kapasite verilerini yenile"
            className="h-7 w-7 inline-flex items-center justify-center rounded-md text-[#6B7280] hover:bg-[#F3F4F6] dark:hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
          {error}
        </p>
      )}

      {!loading && reports.length === 0 && !error && (
        <p className="text-xs text-[#6B7280] dark:text-slate-400">
          Görüntülenebilecek aktif koordinatörlük bulunamadı.
        </p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {reports.map((unit) => {
          const riskStyle = RISK_STYLES[unit.riskLevel] || RISK_STYLES.normal;
          const barWidth =
            unit.capacityUtilizationPct === null
              ? 0
              : Math.min(100, Math.max(4, unit.capacityUtilizationPct));

          return (
            <div
              key={unit.unitId}
              className="rounded-lg border border-[#E5E7EB] dark:border-slate-800 bg-[#FAFAFB] dark:bg-[#0D1117] p-3.5 flex flex-col justify-between gap-2.5"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectUnit?.(unit.unitSlug)}
                    className="text-left text-xs font-semibold text-[#1A1C1C] dark:text-white hover:text-[#004AC6] dark:hover:text-blue-400 cursor-pointer"
                  >
                    {unit.unitName}
                  </button>
                  <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold shrink-0 ${riskStyle.text}`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${riskStyle.dot}`} />
                    {unit.riskLabel}
                  </span>
                </div>

                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-lg font-bold tabular-nums text-[#1A1C1C] dark:text-white">
                    {unit.capacityUtilizationPct === null ? 'Veri yetersiz' : `%${unit.capacityUtilizationPct}`}
                  </span>
                  <span className="text-[11px] text-[#6B7280] dark:text-slate-400 tabular-nums">
                    {unit.estimatedActiveWorkloadHours} sa yük / {unit.netUsableCapacityHours} sa kapasite
                  </span>
                </div>

                <div className="h-1.5 w-full rounded-full bg-[#E5E7EB] dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${CAPACITY_BAR_COLOR[unit.capacityBand] || 'bg-slate-400'}`}
                    style={{ width: `${barWidth}%` }}
                  />
                </div>

                <p className="text-[11px] text-[#434655] dark:text-slate-400 tabular-nums">
                  {unit.activeTaskCount} aktif iş · {unit.unassignedTaskCount} atanmamış · {unit.overdueTaskCount} gecikmiş · {unit.activeMemberCount} aktif üye
                </p>
              </div>

              <div className="pt-2 border-t border-[#ECEEF2] dark:border-slate-800/80 space-y-1">
                {unit.riskReasons.slice(0, 2).map((reason, idx) => (
                  <p key={idx} className="text-[11px] text-[#434655] dark:text-slate-300 flex items-start gap-1.5">
                    {unit.riskLevel !== 'normal' && (
                      <AlertTriangle className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    )}
                    <span>{reason}</span>
                  </p>
                ))}
                {unit.dataNotes.length > 0 && (
                  <p className="text-[11px] text-[#6B7280] dark:text-slate-500">
                    {unit.dataNotes[0]}
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
