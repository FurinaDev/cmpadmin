import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  GitBranch,
  Grid,
  Hand,
  History,
  Link2,
  MousePointer2,
  Plus,
  Redo2,
  Save,
  Trash2,
  Undo2,
  UserCheck,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { api } from '../lib/api.ts';

interface DiagramNode {
  id: string;
  label: string;
  subtitle: string;
  kind: 'executive' | 'unit' | 'person' | 'custom';
  x: number;
  y: number;
  width?: number;
  height?: number;
  color: string;
  userId?: number;
  unitId?: number;
}

interface DiagramEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
}

interface DiagramsWorkspaceProps {
  onOpenMemberProfile: (userId: number) => void;
  onOpenUnit?: (unitSlug: string) => void;
}

const DEFAULT_W = 216;
const DEFAULT_H = 84;

export const DiagramsWorkspace: React.FC<DiagramsWorkspaceProps> = ({ onOpenMemberProfile }) => {
  const [diagramType, setDiagramType] = useState<'organization' | 'personnel'>('organization');
  const [title, setTitle] = useState('');
  const [nodes, setNodes] = useState<DiagramNode[]>([]);
  const [edges, setEdges] = useState<DiagramEdge[]>([]);
  const [version, setVersion] = useState(0);
  const [revisions, setRevisions] = useState<any[]>([]);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [toolMode, setToolMode] = useState<'select' | 'pan'>('select');
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [connectFromId, setConnectFromId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [showRevisions, setShowRevisions] = useState(false);

  // Undo / Redo stacks
  const [historyPast, setHistoryPast] = useState<{ nodes: DiagramNode[]; edges: DiagramEdge[] }[]>([]);
  const [historyFuture, setHistoryFuture] = useState<{ nodes: DiagramNode[]; edges: DiagramEdge[] }[]>([]);

  const dragRef = useRef<{
    kind: 'move' | 'resize' | 'pan';
    nodeId?: string;
    startClientX: number;
    startClientY: number;
    initialPositions: Map<string, { x: number; y: number; w: number; h: number }>;
    initialPan: { x: number; y: number };
    moved: boolean;
  } | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);

  const primarySelectedId = selectedIds[selectedIds.length - 1] || null;
  const selectedNode = nodes.find((n) => n.id === primarySelectedId) || null;

  const pushHistory = useCallback((currNodes: DiagramNode[], currEdges: DiagramEdge[]) => {
    setHistoryPast((p) => [...p.slice(-29), { nodes: currNodes, edges: currEdges }]);
    setHistoryFuture([]);
    setDirty(true);
  }, []);

  const loadDiagram = useCallback(async (type: 'organization' | 'personnel') => {
    setLoading(true);
    setError('');
    setSelectedIds([]);
    setConnectFromId(null);
    setDirty(false);
    try {
      const res = await api.get<{ diagram: any; revisions: any[] }>(`/diagrams/${type}`);
      setTitle(res.diagram.title);
      setNodes(Array.isArray(res.diagram.nodes) ? res.diagram.nodes : []);
      setEdges(Array.isArray(res.diagram.edges) ? res.diagram.edges : []);
      setZoom(res.diagram.viewport?.zoom || 1);
      setPan({ x: res.diagram.viewport?.x || 0, y: res.diagram.viewport?.y || 0 });
      setVersion(res.diagram.version || 0);
      setRevisions(res.revisions || []);
      setHistoryPast([]);
      setHistoryFuture([]);
    } catch (e: any) {
      setError(e?.message || 'Şema yüklenemedi. Bu alana yalnızca Genel Sanat Yönetmeni ve İK Koordinatörü erişebilir.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDiagram(diagramType);
  }, [diagramType, loadDiagram]);

  const handleUndo = useCallback(() => {
    if (historyPast.length === 0) return;
    const prev = historyPast[historyPast.length - 1];
    setHistoryFuture((f) => [{ nodes, edges }, ...f]);
    setHistoryPast((p) => p.slice(0, -1));
    setNodes(prev.nodes);
    setEdges(prev.edges);
    setDirty(true);
  }, [edges, historyPast, nodes]);

  const handleRedo = useCallback(() => {
    if (historyFuture.length === 0) return;
    const next = historyFuture[0];
    setHistoryPast((p) => [...p, { nodes, edges }]);
    setHistoryFuture((f) => f.slice(1));
    setNodes(next.nodes);
    setEdges(next.edges);
    setDirty(true);
  }, [edges, historyFuture, nodes]);

  // Keyboard navigation & Undo/Redo shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (selectedIds.length === 0) return;
      const step = snapToGrid ? 20 : 10;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        pushHistory(nodes, edges);
        setNodes((prev) =>
          prev.map((n) =>
            selectedIds.includes(n.id) ? { ...n, x: Math.max(20, n.x + dx), y: Math.max(20, n.y + dy) } : n,
          ),
        );
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        pushHistory(nodes, edges);
        setNodes((prev) => prev.filter((n) => !selectedIds.includes(n.id)));
        setEdges((prev) => prev.filter((ed) => !selectedIds.includes(ed.source) && !selectedIds.includes(ed.target)));
        setSelectedIds([]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [edges, handleRedo, handleUndo, nodes, pushHistory, selectedIds, snapToGrid]);

  function handlePointerDownCanvas(e: React.PointerEvent) {
    if (toolMode === 'pan' || e.button === 1) {
      dragRef.current = {
        kind: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        initialPositions: new Map(),
        initialPan: { ...pan },
        moved: false,
      };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      return;
    }
    setSelectedIds([]);
    setConnectFromId(null);
  }

  function handlePointerDownNode(e: React.PointerEvent, node: DiagramNode) {
    e.stopPropagation();
    if (toolMode === 'pan') return;

    if (connectFromId) {
      if (connectFromId !== node.id) {
        const exists = edges.some((ed) => ed.source === connectFromId && ed.target === node.id);
        if (!exists) {
          pushHistory(nodes, edges);
          setEdges((prev) => [
            ...prev,
            { id: `edge-${Date.now()}`, source: connectFromId, target: node.id, label: '' },
          ]);
        }
      }
      setConnectFromId(null);
      return;
    }

    let activeSelection = selectedIds;
    if (e.shiftKey) {
      activeSelection = selectedIds.includes(node.id)
        ? selectedIds.filter((id) => id !== node.id)
        : [...selectedIds, node.id];
      setSelectedIds(activeSelection);
    } else if (!selectedIds.includes(node.id)) {
      activeSelection = [node.id];
      setSelectedIds(activeSelection);
    }

    const initMap = new Map<string, { x: number; y: number; w: number; h: number }>();
    nodes.forEach((n) => {
      if (activeSelection.includes(n.id)) {
        initMap.set(n.id, { x: n.x, y: n.y, w: n.width || DEFAULT_W, h: n.height || DEFAULT_H });
      }
    });

    dragRef.current = {
      kind: 'move',
      nodeId: node.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      initialPositions: initMap,
      initialPan: { ...pan },
      moved: false,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function handlePointerDownResize(e: React.PointerEvent, node: DiagramNode) {
    e.stopPropagation();
    const initMap = new Map<string, { x: number; y: number; w: number; h: number }>();
    initMap.set(node.id, { x: node.x, y: node.y, w: node.width || DEFAULT_W, h: node.height || DEFAULT_H });
    dragRef.current = {
      kind: 'resize',
      nodeId: node.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      initialPositions: initMap,
      initialPan: { ...pan },
      moved: false,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function handlePointerMove(e: React.PointerEvent) {
    if (!dragRef.current) return;
    const dx = (e.clientX - dragRef.current.startClientX) / zoom;
    const dy = (e.clientY - dragRef.current.startClientY) / zoom;

    if (!dragRef.current.moved && (Math.abs(dx) > 3 || Math.abs(dy) > 3)) {
      if (dragRef.current.kind !== 'pan') {
        pushHistory(nodes, edges);
      }
      dragRef.current.moved = true;
    }

    if (dragRef.current.kind === 'pan') {
      setPan({
        x: dragRef.current.initialPan.x + (e.clientX - dragRef.current.startClientX),
        y: dragRef.current.initialPan.y + (e.clientY - dragRef.current.startClientY),
      });
      return;
    }

    if (dragRef.current.kind === 'move') {
      const init = dragRef.current.initialPositions;
      setNodes((prev) =>
        prev.map((n) => {
          const base = init.get(n.id);
          if (!base) return n;
          let nx = Math.max(20, base.x + dx);
          let ny = Math.max(20, base.y + dy);
          if (snapToGrid) {
            nx = Math.round(nx / 20) * 20;
            ny = Math.round(ny / 20) * 20;
          }
          return { ...n, x: nx, y: ny };
        }),
      );
      return;
    }

    if (dragRef.current.kind === 'resize' && dragRef.current.nodeId) {
      const base = dragRef.current.initialPositions.get(dragRef.current.nodeId);
      if (!base) return;
      let nw = Math.max(170, Math.min(420, base.w + dx));
      let nh = Math.max(72, Math.min(200, base.h + dy));
      if (snapToGrid) {
        nw = Math.round(nw / 10) * 10;
        nh = Math.round(nh / 10) * 10;
      }
      const tid = dragRef.current.nodeId;
      setNodes((prev) => prev.map((n) => (n.id === tid ? { ...n, width: nw, height: nh } : n)));
    }
  }

  function handlePointerUp() {
    dragRef.current = null;
  }

  function handleAlignSelected(axis: 'horizontal' | 'vertical') {
    if (selectedIds.length < 2) return;
    pushHistory(nodes, edges);
    const sel = nodes.filter((n) => selectedIds.includes(n.id));
    if (axis === 'horizontal') {
      const avgY = Math.round(sel.reduce((s, n) => s + n.y, 0) / sel.length / 20) * 20;
      setNodes((prev) => prev.map((n) => (selectedIds.includes(n.id) ? { ...n, y: avgY } : n)));
    } else {
      const avgX = Math.round(sel.reduce((s, n) => s + n.x, 0) / sel.length / 20) * 20;
      setNodes((prev) => prev.map((n) => (selectedIds.includes(n.id) ? { ...n, x: avgX } : n)));
    }
    setFeedback(`${selectedIds.length} seçili kutu hizalandı.`);
  }

  function handleAddNode() {
    pushHistory(nodes, edges);
    const id = `node-${Date.now()}`;
    const newNode: DiagramNode = {
      id,
      label: diagramType === 'organization' ? 'Yeni Kurumsal Birim' : 'Yeni Görev / Pozisyon',
      subtitle: diagramType === 'organization' ? 'Alt Çalışma Birimi' : 'Rol / Sorumluluk',
      kind: 'custom',
      x: 120 + (nodes.length % 4) * 240,
      y: 120 + Math.floor(nodes.length / 4) * 130,
      width: DEFAULT_W,
      height: DEFAULT_H,
      color: '#004AC6',
    };
    setNodes((prev) => [...prev, newNode]);
    setSelectedIds([id]);
  }

  function handleAutoLayout() {
    pushHistory(nodes, edges);
    const topNodes = nodes.filter((n) => n.kind === 'executive');
    const rest = nodes.filter((n) => n.kind !== 'executive');
    const updated: DiagramNode[] = [];
    topNodes.forEach((n, i) => {
      updated.push({ ...n, x: 380, y: 40 + i * 130 });
    });
    const baseY = topNodes.length > 0 ? 40 + topNodes.length * 130 + 30 : 60;
    rest.forEach((n, idx) => {
      const col = idx % 4;
      const row = Math.floor(idx / 4);
      updated.push({ ...n, x: 40 + col * 240, y: baseY + row * 140 });
    });
    setNodes(updated);
    setPan({ x: 0, y: 0 });
    setFeedback('Düğümler hiyerarşik olarak otomatik hizalandı.');
  }

  function handleDeleteSelected() {
    if (selectedIds.length === 0) return;
    pushHistory(nodes, edges);
    setNodes((prev) => prev.filter((n) => !selectedIds.includes(n.id)));
    setEdges((prev) => prev.filter((e) => !selectedIds.includes(e.source) && !selectedIds.includes(e.target)));
    setSelectedIds([]);
  }

  async function handleSave() {
    setSaving(true);
    setError('');
    setFeedback('');
    try {
      const res = await api.put<{ ok: boolean; version: number }>(`/diagrams/${diagramType}`, {
        title,
        nodes,
        edges,
        viewport: { x: pan.x, y: pan.y, zoom },
        expectedVersion: version > 0 ? version : undefined,
        changeNote: `${diagramType === 'organization' ? 'Organizasyon' : 'Teşkilat'} şeması kaydedildi (${nodes.length} düğüm, ${edges.length} bağlantı)`,
      });
      setVersion(res.version);
      setDirty(false);
      setFeedback(`Şema veritabanına kaydedildi (Sürüm v${res.version}).`);
      await loadDiagram(diagramType);
    } catch (e: any) {
      setError(e?.message || 'Şema kaydedilemedi.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5 cmp-enter">
      {/* Header */}
      <div className="bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#004AC6] dark:text-blue-400">
              Şemalar · Yetkili Yönetim Alanı (GSY & İK Koordinatörü)
            </p>
            {dirty && (
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                Kaydedilmemiş değişiklikler
              </span>
            )}
          </div>
          <h1 className="text-xl font-bold text-[#1A1C1C] dark:text-white mt-0.5 tracking-tight">
            Organizasyon Şeması & Teşkilat Şeması (Whiteboard)
          </h1>
          <p className="text-xs text-[#434655] dark:text-slate-400 mt-1">
            Kutuları sürükleyip boyutlandırın, kişi kartlarına çift tıklayarak üye profiline gidin, ok tuşlarıyla hizalayın ve sürüm geçmişiyle kaydedin.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="inline-flex rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F3F3F3] dark:bg-slate-900 p-1 gap-1">
            <button
              type="button"
              onClick={() => setDiagramType('organization')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                diagramType === 'organization'
                  ? 'bg-white dark:bg-[#161B22] text-[#1A1C1C] dark:text-white shadow-xs'
                  : 'text-[#434655] dark:text-slate-400 hover:text-[#1A1C1C] dark:hover:text-white'
              }`}
            >
              Organizasyon Şeması
            </button>
            <button
              type="button"
              onClick={() => setDiagramType('personnel')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                diagramType === 'personnel'
                  ? 'bg-white dark:bg-[#161B22] text-[#1A1C1C] dark:text-white shadow-xs'
                  : 'text-[#434655] dark:text-slate-400 hover:text-[#1A1C1C] dark:hover:text-white'
              }`}
            >
              Teşkilat Şeması
            </button>
          </div>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || loading}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[#004AC6] text-white hover:bg-[#003EA6] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Kaydediliyor...' : `Kaydet ${version > 0 ? `(v${version})` : ''}`}
          </button>
        </div>
      </div>

      {error && <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-xs text-rose-700 dark:text-rose-300">{error}</div>}
      {feedback && <div className="p-3 rounded-xl bg-[#EFF6FF] dark:bg-blue-950/40 border border-[#BFDBFE] dark:border-blue-900 text-xs text-[#004AC6] dark:text-blue-300">{feedback}</div>}

      {/* Whiteboard Toolbar */}
      <div className="bg-white border border-[#E8E8E8] rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex rounded-lg border border-[#E8E8E8] bg-[#F3F3F3] p-0.5 mr-1">
            <button
              type="button"
              onClick={() => setToolMode('select')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium ${
                toolMode === 'select' ? 'bg-white text-[#1A1C1C] shadow-xs' : 'text-[#434655]'
              }`}
              title="Seçim ve Sürükleme Aracı"
            >
              <MousePointer2 className="w-3.5 h-3.5" />
              Seç
            </button>
            <button
              type="button"
              onClick={() => setToolMode('pan')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium ${
                toolMode === 'pan' ? 'bg-white text-[#1A1C1C] shadow-xs' : 'text-[#434655]'
              }`}
              title="Tuvali Kaydır (Pan)"
            >
              <Hand className="w-3.5 h-3.5" />
              Kaydır
            </button>
          </div>

          <button
            type="button"
            onClick={handleAddNode}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#F3F3F3] text-[#1A1C1C] hover:bg-[#E8E8E8]"
          >
            <Plus className="w-3.5 h-3.5" />
            Düğüm Ekle
          </button>
          <button
            type="button"
            onClick={() => setConnectFromId(primarySelectedId)}
            disabled={!primarySelectedId}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors disabled:opacity-40 ${
              connectFromId ? 'bg-[#004AC6] text-white' : 'bg-[#F3F3F3] text-[#1A1C1C] hover:bg-[#E8E8E8]'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            {connectFromId ? 'Hedef Düğüme Tıklayın...' : 'Bağlantı Kur'}
          </button>
          <button
            type="button"
            onClick={handleAutoLayout}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#F3F3F3] text-[#1A1C1C] hover:bg-[#E8E8E8]"
          >
            <GitBranch className="w-3.5 h-3.5" />
            Otomatik Hizala
          </button>
          {selectedIds.length >= 2 && (
            <>
              <button
                type="button"
                onClick={() => handleAlignSelected('horizontal')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#EFF6FF] text-[#004AC6]"
                title="Seçili kutuları yatay hizala"
              >
                <AlignCenterHorizontal className="w-3.5 h-3.5" />
                Yatay Hizala ({selectedIds.length})
              </button>
              <button
                type="button"
                onClick={() => handleAlignSelected('vertical')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#EFF6FF] text-[#004AC6]"
                title="Seçili kutuları dikey hizala"
              >
                <AlignCenterVertical className="w-3.5 h-3.5" />
                Dikey Hizala
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setSnapToGrid((s) => !s)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
              snapToGrid ? 'bg-[#EFF6FF] text-[#004AC6]' : 'bg-[#F3F3F3] text-[#434655]'
            }`}
          >
            <Grid className="w-3.5 h-3.5" />
            Izgara: {snapToGrid ? 'Açık' : 'Kapalı'}
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleUndo}
            disabled={historyPast.length === 0}
            className="p-1.5 rounded-lg border border-[#E8E8E8] text-[#434655] hover:bg-[#F3F3F3] disabled:opacity-35"
            title="Geri Al (Ctrl+Z)"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={historyFuture.length === 0}
            className="p-1.5 rounded-lg border border-[#E8E8E8] text-[#434655] hover:bg-[#F3F3F3] disabled:opacity-35"
            title="Yinele (Ctrl+Shift+Z)"
          >
            <Redo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.55, +(z - 0.1).toFixed(2)))}
            className="p-1.5 rounded-lg border border-[#E8E8E8] text-[#434655] hover:bg-[#F3F3F3]"
            title="Uzaklaştır"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="text-xs font-mono text-[#434655] w-11 text-center">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.1).toFixed(2)))}
            className="p-1.5 rounded-lg border border-[#E8E8E8] text-[#434655] hover:bg-[#F3F3F3]"
            title="Yakınlaştır"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowRevisions((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E8E8E8] text-xs font-medium text-[#434655] hover:bg-[#F3F3F3]"
          >
            <History className="w-3.5 h-3.5" />
            Geçmiş ({revisions.length})
          </button>
        </div>
      </div>

      {/* Canvas + Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className={selectedNode || showRevisions ? 'xl:col-span-9' : 'xl:col-span-12'}>
          <div
            ref={canvasRef}
            onPointerDown={handlePointerDownCanvas}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            className={`whiteboard-grid relative w-full h-[560px] rounded-xl border border-[#E8E8E8] overflow-auto select-none ${
              toolMode === 'pan' ? 'cursor-grab active:cursor-grabbing' : ''
            }`}
          >
            {loading ? (
              <div className="flex items-center justify-center h-full text-sm text-[#434655]">Şema yükleniyor...</div>
            ) : (
              <div
                className="relative min-w-[1260px] min-h-[760px] origin-top-left"
                style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
              >
                {/* SVG Bezier Edges */}
                <svg className="absolute inset-0 w-full h-full pointer-events-none">
                  {edges.map((edge) => {
                    const src = nodes.find((n) => n.id === edge.source);
                    const tgt = nodes.find((n) => n.id === edge.target);
                    if (!src || !tgt) return null;
                    const sw = src.width || DEFAULT_W;
                    const sh = src.height || DEFAULT_H;
                    const tw = tgt.width || DEFAULT_W;
                    const x1 = src.x + sw / 2;
                    const y1 = src.y + sh;
                    const x2 = tgt.x + tw / 2;
                    const y2 = tgt.y;
                    const midY = (y1 + y2) / 2;
                    const d = `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
                    return (
                      <g key={edge.id}>
                        <path d={d} fill="none" stroke="#94A3B8" strokeWidth={2} />
                        <circle cx={x2} cy={y2} r={3.5} fill="#004AC6" />
                      </g>
                    );
                  })}
                </svg>

                {/* Draggable + Resizable Rounded Nodes */}
                {nodes.map((node) => {
                  const isSelected = selectedIds.includes(node.id);
                  const isConnectSrc = node.id === connectFromId;
                  const nw = node.width || DEFAULT_W;
                  const nh = node.height || DEFAULT_H;
                  return (
                    <div
                      key={node.id}
                      onPointerDown={(e) => handlePointerDownNode(e, node)}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerUp}
                      style={{
                        left: node.x,
                        top: node.y,
                        width: nw,
                        minHeight: nh,
                        borderTop: `3px solid ${node.color || '#004AC6'}`,
                      }}
                      onDoubleClick={() => {
                        if (node.kind === 'person' && node.userId) {
                          onOpenMemberProfile(node.userId);
                        }
                      }}
                      className={`absolute rounded-xl bg-white dark:bg-[#161B22] p-3 shadow-sm cursor-grab active:cursor-grabbing touch-none transition-shadow ${
                        isConnectSrc
                          ? 'ring-2 ring-[#004AC6] shadow-md'
                          : isSelected
                            ? 'ring-2 ring-[#1A1C1C] dark:ring-blue-400 shadow-md'
                            : 'border border-[#E8E8E8] dark:border-slate-700 hover:shadow-md'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-bold text-[#1A1C1C] dark:text-white leading-snug line-clamp-2">{node.label}</p>
                        {node.kind === 'person' && node.userId && (
                          <button
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenMemberProfile(node.userId!);
                            }}
                            title="Üye Profil Sayfasını Aç"
                            className="p-1 rounded-md bg-[#EFF6FF] dark:bg-blue-950/60 text-[#004AC6] dark:text-blue-300 hover:bg-[#004AC6] hover:text-white shrink-0 transition-colors cursor-pointer"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <p className="text-[11px] text-[#434655] dark:text-slate-400 mt-1 line-clamp-2">{node.subtitle}</p>

                      {/* Bottom-right resize handle */}
                      {isSelected && (
                        <div
                          onPointerDown={(e) => handlePointerDownResize(e, node)}
                          title="Kutuyu yeniden boyutlandır"
                          className="absolute right-1 bottom-1 w-3.5 h-3.5 rounded-sm bg-[#004AC6]/20 hover:bg-[#004AC6] cursor-nwse-resize"
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Inline Node Inspector & Revision History */}
        {(selectedNode || showRevisions) && (
          <div className="xl:col-span-3 space-y-4">
            {selectedNode && (
              <div className="bg-white border border-[#E8E8E8] rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-[#E8E8E8] pb-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#1A1C1C]">
                    Düğüm Özellikleri {selectedIds.length > 1 ? `(${selectedIds.length} seçili)` : ''}
                  </h3>
                  <button
                    type="button"
                    onClick={handleDeleteSelected}
                    className="text-red-600 hover:bg-red-50 p-1 rounded"
                    title="Seçili Düğümü Sil"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#434655] mb-1">Başlık</label>
                  <input
                    value={selectedNode.label}
                    onChange={(e) => {
                      setDirty(true);
                      setNodes((prev) =>
                        prev.map((n) => (n.id === selectedNode.id ? { ...n, label: e.target.value } : n)),
                      );
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-xs text-[#1A1C1C]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#434655] mb-1">Alt Başlık / Görev</label>
                  <input
                    value={selectedNode.subtitle}
                    onChange={(e) => {
                      setDirty(true);
                      setNodes((prev) =>
                        prev.map((n) => (n.id === selectedNode.id ? { ...n, subtitle: e.target.value } : n)),
                      );
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[#E8E8E8] bg-[#F9F9F9] text-xs text-[#1A1C1C]"
                  />
                </div>
                {/* Accessible keyboard/mobile position controls */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-semibold text-[#434655] mb-1">X Konum</label>
                    <input
                      type="number"
                      step={20}
                      value={Math.round(selectedNode.x)}
                      onChange={(e) => {
                        setDirty(true);
                        setNodes((prev) =>
                          prev.map((n) => (n.id === selectedNode.id ? { ...n, x: Math.max(20, Number(e.target.value) || 20) } : n)),
                        );
                      }}
                      className="w-full px-2 py-1 rounded border border-[#E8E8E8] bg-[#F9F9F9] text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-[#434655] mb-1">Y Konum</label>
                    <input
                      type="number"
                      step={20}
                      value={Math.round(selectedNode.y)}
                      onChange={(e) => {
                        setDirty(true);
                        setNodes((prev) =>
                          prev.map((n) => (n.id === selectedNode.id ? { ...n, y: Math.max(20, Number(e.target.value) || 20) } : n)),
                        );
                      }}
                      className="w-full px-2 py-1 rounded border border-[#E8E8E8] bg-[#F9F9F9] text-xs"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#434655] mb-1">Vurgu Rengi</label>
                  <div className="flex items-center gap-2">
                    {['#004AC6', '#2563EB', '#1A1C1C', '#0F766E', '#7C3AED', '#D97706'].map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => {
                          setDirty(true);
                          setNodes((prev) =>
                            prev.map((n) => (n.id === selectedNode.id ? { ...n, color: hex } : n)),
                          );
                        }}
                        className={`w-6 h-6 rounded-full border-2 ${
                          selectedNode.color === hex ? 'border-[#1A1C1C] scale-110' : 'border-transparent'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </div>
                {selectedNode.kind === 'person' && selectedNode.userId && (
                  <button
                    type="button"
                    onClick={() => onOpenMemberProfile(selectedNode.userId!)}
                    className="w-full py-2 rounded-lg bg-[#EFF6FF] text-[#004AC6] text-xs font-semibold hover:bg-[#DBEAFE]"
                  >
                    Üye Profil Sayfasına Git
                  </button>
                )}

                <div className="pt-2 border-t border-[#E8E8E8]">
                  <p className="text-[11px] font-semibold text-[#434655] mb-1.5">Bağlantılar</p>
                  {edges.filter((e) => e.source === selectedNode.id || e.target === selectedNode.id).length === 0 ? (
                    <p className="text-[11px] text-[#434655]/70">Bağlantı yok</p>
                  ) : (
                    <div className="space-y-1">
                      {edges
                        .filter((e) => e.source === selectedNode.id || e.target === selectedNode.id)
                        .map((ed) => {
                          const otherId = ed.source === selectedNode.id ? ed.target : ed.source;
                          const other = nodes.find((n) => n.id === otherId);
                          return (
                            <div
                              key={ed.id}
                              className="flex items-center justify-between text-[11px] px-2 py-1 rounded bg-[#F9F9F9] border border-[#E8E8E8]"
                            >
                              <span className="truncate text-[#1A1C1C]">{other?.label || otherId}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  pushHistory(nodes, edges);
                                  setEdges((prev) => prev.filter((x) => x.id !== ed.id));
                                }}
                                className="text-red-500 hover:text-red-700 ml-2"
                              >
                                ×
                              </button>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {showRevisions && (
              <div className="bg-white border border-[#E8E8E8] rounded-xl p-4 space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#1A1C1C]">Sürüm Geçmişi</h3>
                {revisions.length === 0 ? (
                  <p className="text-xs text-[#434655]">Henüz kaydedilmiş sürüm bulunmamaktadır.</p>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {revisions.map((r) => (
                      <div key={r.id} className="p-2.5 rounded-lg bg-[#F9F9F9] border border-[#E8E8E8] text-xs">
                        <div className="flex items-center justify-between font-semibold text-[#1A1C1C]">
                          <span>v{r.version}</span>
                          <span className="text-[10px] text-[#434655]">{String(r.created_at).slice(0, 16)}</span>
                        </div>
                        <p className="text-[11px] text-[#434655] mt-0.5">{r.change_note}</p>
                        {r.saved_by_name && <p className="text-[10px] text-[#004AC6] mt-0.5">{r.saved_by_name}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
