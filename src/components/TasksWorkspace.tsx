import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  CheckSquare,
  MessageSquare,
  Calendar,
  X,
  Trash2,
  AlertCircle,
  Columns3,
  Table2,
  Clock3,
  Building2,
  Send,
  Undo2,
  GripVertical,
} from 'lucide-react';
import { apiRequest, formatIstanbulDate } from '../lib/api.ts';
import {
  TASK_PRIORITY_LABELS,
  TASK_STATUS_LABELS,
  TASK_WORKFLOW_STAGE_LABELS,
  type TaskPriority,
  type TaskRecord,
  type TaskStatus,
  type TaskWorkflowStage,
  type UnitRecord,
  type UserSummary,
} from '../domain/types.ts';
import {
  getIstanbulTodayIso,
  isTaskOverdue,
  mapTaskStatusToPrimaryBucket,
  TASK_BUCKET_STYLES,
  type PrimaryTaskBucket,
} from '../domain/tasks.ts';
import { RelatedRecordsPanel } from './KnowledgeGraphWorkspace.tsx';
import { DriveAttachmentsBlock } from './DriveAttachmentsBlock.tsx';
import { WorksTabPanel, type WorksSubTab } from './WorksTabPanel.tsx';

interface TasksWorkspaceProps {
  currentUser: UserSummary;
  units: UnitRecord[];
  users: UserSummary[];
  initialUnitFilter?: number | null;
  initialOpenTaskId?: number | null;
  triggerNewModal?: number;
  initialMainTab?: 'tasks' | 'works';
  initialWorksSubTab?: WorksSubTab;
  onTasksChanged?: () => void;
  onNavigatePath?: (path: string, extra?: { taskId?: number; unitId?: number }) => void;
}

const BOARD_COLUMNS: { bucket: PrimaryTaskBucket; status: TaskStatus; label: string }[] = [
  { bucket: 'todo', status: 'planned', label: 'Yapılacak' },
  { bucket: 'in_progress', status: 'in_progress', label: 'Devam Ediyor' },
  { bucket: 'completed', status: 'completed', label: 'Tamamlandı' },
];

const PRIORITY_TEXT_CLASS: Record<TaskPriority, string> = {
  critical: 'text-rose-600 dark:text-rose-400 font-semibold',
  high: 'text-amber-700 dark:text-amber-400 font-medium',
  normal: 'text-[#434655] dark:text-slate-300',
  low: 'text-slate-500 dark:text-slate-400',
};

export function TasksWorkspace({
  currentUser,
  units,
  users,
  initialUnitFilter = null,
  initialOpenTaskId = null,
  triggerNewModal = 0,
  initialMainTab = 'tasks',
  initialWorksSubTab = 'all',
  onTasksChanged,
  onNavigatePath,
}: TasksWorkspaceProps) {
  const [mainTab, setMainTab] = useState<'tasks' | 'works'>(initialMainTab);
  const [worksSubTab, setWorksSubTab] = useState<WorksSubTab>(initialWorksSubTab);
  const [tasks, setTasks] = useState<(TaskRecord & { sortOrder?: number })[]>([]);
  const [quickTitle, setQuickTitle] = useState('');
  const [quickUnitId, setQuickUnitId] = useState<string>(initialUnitFilter ? String(initialUnitFilter) : '');
  const [quickAssigneeId, setQuickAssigneeId] = useState<string>(String(currentUser.id));
  const [quickSaving, setQuickSaving] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'kanban' | 'table' | 'timeline' | 'by_unit'>('kanban');
  const [scope, setScope] = useState<
    'all' | 'mine' | 'created' | 'unassigned' | 'feedback' | 'overdue' | 'archive'
  >('all');
  const [unitFilter, setUnitFilter] = useState<string>(initialUnitFilter ? String(initialUnitFilter) : 'all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedTask, setSelectedTask] = useState<TaskRecord | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [newChecklistText, setNewChecklistText] = useState('');
  const [editingChecklistId, setEditingChecklistId] = useState<number | null>(null);
  const [editingChecklistTitle, setEditingChecklistTitle] = useState('');
  const [newCommentText, setNewCommentText] = useState('');
  const [feedbackDraft, setFeedbackDraft] = useState('');
  const [feedbackBusy, setFeedbackBusy] = useState(false);

  // Inline creation drawer (zero fixed modal)
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formUnitId, setFormUnitId] = useState<string>(initialUnitFilter ? String(initialUnitFilter) : '');
  const [formAssigneeId, setFormAssigneeId] = useState<string>(String(currentUser.id));
  const [formPriority, setFormPriority] = useState<TaskPriority>('normal');
  const [formStatus, setFormStatus] = useState<TaskStatus>('planned');
  const [formProjectId, setFormProjectId] = useState<string>('');
  const [availableProjects, setAvailableProjects] = useState<{ id: number; code: string; title: string }[]>([]);
  const [formDueDate, setFormDueDate] = useState('');
  const [formCrossUnit, setFormCrossUnit] = useState(false);
  const [formChecklists, setFormChecklists] = useState('');
  const [saving, setSaving] = useState(false);

  // Drag & Drop + Undo state
  const [draggedTaskId, setDraggedTaskId] = useState<number | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<TaskStatus | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [undoSnapshot, setUndoSnapshot] = useState<{ taskId: number; status: TaskStatus; sortOrder: number }[] | null>(
    null,
  );
  const [reorderError, setReorderError] = useState<string | null>(null);

  const todayIso = getIstanbulTodayIso();
  const activeUnits = useMemo(() => units.filter((u) => u.isActive), [units]);
  const sortedAssignees = useMemo(() => {
    const active = users.filter((u) => u.isActive);
    const rank = (u: UserSummary) => {
      if (u.id === currentUser.id) return 0;
      if (u.globalRole === 'general_artistic_director') return 1;
      if (u.globalRole === 'secretary_general') return 2;
      return 3;
    };
    return [...active].sort((a, b) => rank(a) - rank(b) || a.fullName.localeCompare(b.fullName, 'tr'));
  }, [users, currentUser.id]);

  useEffect(() => {
    setMainTab(initialMainTab);
  }, [initialMainTab]);

  useEffect(() => {
    setWorksSubTab(initialWorksSubTab);
  }, [initialWorksSubTab]);

  useEffect(() => {
    if (initialUnitFilter) {
      setUnitFilter(String(initialUnitFilter));
      setFormUnitId(String(initialUnitFilter));
    }
  }, [initialUnitFilter]);

  useEffect(() => {
    if (triggerNewModal > 0) {
      setMainTab('tasks');
      setShowCreateForm(true);
    }
  }, [triggerNewModal]);

  useEffect(() => {
    apiRequest<{ projects: { id: number; code: string; title: string }[] }>('/projects')
      .then((res) => setAvailableProjects(res.projects ?? []))
      .catch(() => setAvailableProjects([]));
  }, []);

  async function loadTasks() {
    setLoading(true);
    try {
      const data = await apiRequest<{ tasks: (TaskRecord & { sortOrder?: number })[] } | TaskRecord[]>('/tasks');
      setTasks(Array.isArray(data) ? data : data.tasks ?? []);
    } catch {
      // handled cleanly
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadTasks();
  }, []);

  useEffect(() => {
    if (initialOpenTaskId) {
      void openTaskDetail(initialOpenTaskId);
    }
  }, [initialOpenTaskId]);

  async function openTaskDetail(taskId: number) {
    setDetailLoading(true);
    try {
      const res = await apiRequest<{ task: TaskRecord } | TaskRecord>(`/tasks/${taskId}`);
      setSelectedTask('task' in res ? res.task : res);
    } finally {
      setDetailLoading(false);
    }
  }

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr-TR');
    return tasks
      .filter((t) => {
        if (scope === 'archive') {
          if (t.status !== 'completed' && t.status !== 'cancelled') return false;
        } else {
          if (t.status === 'cancelled') return false;
          if (t.status === 'completed' && (viewMode !== 'kanban' || scope === 'overdue' || scope === 'unassigned' || scope === 'feedback')) {
            return false;
          }
          if (scope === 'mine' && t.assigneeId !== currentUser.id) {
            return false;
          }
          if (scope === 'created' && t.creatorId !== currentUser.id) {
            return false;
          }
          if (scope === 'unassigned' && t.assigneeId !== null && t.assigneeId !== undefined) {
            return false;
          }
          if (scope === 'feedback' && t.workflowStage !== 'feedback_requested') {
            return false;
          }
          if (scope === 'overdue' && !isTaskOverdue(t, todayIso)) {
            return false;
          }
        }
        if (unitFilter !== 'all' && String(t.unitId ?? '') !== unitFilter) {
          return false;
        }
        if (priorityFilter !== 'all' && t.priority !== priorityFilter) {
          return false;
        }
        if (q) {
          const hay = `${t.code} ${t.title} ${t.description} ${t.projectName} ${t.unitName ?? ''}`.toLocaleLowerCase(
            'tr-TR',
          );
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  }, [tasks, scope, viewMode, unitFilter, priorityFilter, searchQuery, currentUser.id, todayIso]);

  async function persistTaskOrder(
    updates: { taskId: number; status: TaskStatus; sortOrder: number }[],
    captureUndo = true,
  ) {
    if (captureUndo) {
      setUndoSnapshot(
        tasks.map((t, idx) => ({
          taskId: t.id,
          status: t.status,
          sortOrder: t.sortOrder ?? idx,
        })),
      );
    }
    setReorderError(null);
    setSaveState('saving');
    const updateMap = new Map(updates.map((u) => [u.taskId, u]));
    setTasks((prev) =>
      prev
        .map((t) => {
          const u = updateMap.get(t.id);
          return u ? { ...t, status: u.status, sortOrder: u.sortOrder } : t;
        })
        .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
    );
    try {
      await apiRequest('/tasks/reorder', {
        method: 'PATCH',
        body: { items: updates },
      });
      setSaveState('saved');
      onTasksChanged?.();
      setTimeout(() => setSaveState('idle'), 2000);
    } catch (err: any) {
      setSaveState('error');
      setReorderError(err?.message || 'Görev taşıma/sıralama yetkiniz bulunmuyor veya işlem başarısız.');
      await loadTasks();
    }
  }

  async function handleUndoReorder() {
    if (!undoSnapshot) return;
    const snap = undoSnapshot;
    setUndoSnapshot(null);
    await persistTaskOrder(snap, false);
  }

  async function handleDropOnColumn(targetStatus: TaskStatus, beforeTaskId?: number) {
    if (draggedTaskId === null) return;
    const dragged = tasks.find((t) => t.id === draggedTaskId);
    setDraggedTaskId(null);
    setDragOverColumn(null);
    if (!dragged) return;

    const targetBucket = mapTaskStatusToPrimaryBucket(targetStatus);
    const colTasks = filteredTasks
      .filter((t) => mapTaskStatusToPrimaryBucket(t.status) === targetBucket)
      .filter((t) => t.id !== dragged.id);

    const insertIdx = beforeTaskId ? colTasks.findIndex((t) => t.id === beforeTaskId) : colTasks.length;
    const nextCol = [...colTasks];
    nextCol.splice(insertIdx < 0 ? nextCol.length : insertIdx, 0, { ...dragged, status: targetStatus });

    const updates = nextCol.map((t, idx) => ({
      taskId: t.id,
      status: t.id === dragged.id ? targetStatus : t.status,
      sortOrder: (idx + 1) * 10,
    }));
    await persistTaskOrder(updates, true);
  }

  async function handleMoveTaskInList(taskId: number, direction: -1 | 1) {
    const idx = filteredTasks.findIndex((t) => t.id === taskId);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= filteredTasks.length) return;
    const reordered = [...filteredTasks];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);
    await persistTaskOrder(
      reordered.map((t, i) => ({
        taskId: t.id,
        status: t.status,
        sortOrder: (i + 1) * 10,
      })),
      true,
    );
  }

  async function handleStatusChange(taskId: number, status: TaskStatus) {
    const target = tasks.find((t) => t.id === taskId);
    if (!target) return;
    await persistTaskOrder([{ taskId, status, sortOrder: target.sortOrder ?? 10 }], true);
    if (selectedTask?.id === taskId) {
      setSelectedTask((prev) => (prev ? { ...prev, status } : null));
    }
  }

  async function handleUpdateSelectedField(patch: Record<string, unknown>) {
    if (!selectedTask) return;
    await apiRequest(`/tasks/${selectedTask.id}`, { method: 'PATCH', body: patch });
    await Promise.all([loadTasks(), openTaskDetail(selectedTask.id)]);
    onTasksChanged?.();
  }

  const isExecUser =
    currentUser.globalRole === 'general_artistic_director' || currentUser.globalRole === 'secretary_general';

  function resolveDefaultQuickUnitId(): number | null {
    if (unitFilter !== 'all') return Number(unitFilter);
    if (isExecUser) return null;
    const owned = activeUnits.find(
      (u) =>
        u.coordinator?.userId === currentUser.id ||
        u.responsible?.userId === currentUser.id ||
        u.memberIds.includes(currentUser.id),
    );
    return owned?.id ?? activeUnits[0]?.id ?? null;
  }

  async function handleQuickAddTask(e: React.FormEvent) {
    e.preventDefault();
    const title = quickTitle.trim();
    if (!title || quickSaving) return;
    setQuickSaving(true);
    setQuickError(null);
    try {
      const unitId = quickUnitId ? Number(quickUnitId) : resolveDefaultQuickUnitId();
      const assigneeId = quickAssigneeId ? Number(quickAssigneeId) : currentUser.id;
      await apiRequest('/tasks', {
        method: 'POST',
        body: {
          title,
          description: '',
          unitId,
          assigneeId,
          priority: 'normal',
          status: 'planned',
          projectName: '',
          dueDate: null,
          isCrossUnit: false,
          checklists: [],
        },
      });
      setQuickTitle('');
      await loadTasks();
      onTasksChanged?.();
    } catch (err: any) {
      setQuickError(err?.message || 'Hızlı görev oluşturulamadı.');
    } finally {
      setQuickSaving(false);
    }
  }

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    setCreateError(null);
    setSaving(true);
    try {
      const checklistLines = formChecklists
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);

      await apiRequest('/tasks', {
        method: 'POST',
        body: {
          title: formTitle,
          description: formDesc,
          unitId: formUnitId ? Number(formUnitId) : null,
          assigneeId: formAssigneeId ? Number(formAssigneeId) : null,
          priority: formPriority,
          status: formStatus,
          projectId: formProjectId ? Number(formProjectId) : null,
          dueDate: formDueDate || null,
          isCrossUnit: formCrossUnit,
          checklists: checklistLines,
        },
      });
      setShowCreateForm(false);
      setFormTitle('');
      setFormDesc('');
      setFormProjectId('');
      setFormDueDate('');
      setFormChecklists('');
      setFormCrossUnit(false);
      await loadTasks();
      onTasksChanged?.();
    } catch (err: any) {
      setCreateError(err?.message || 'Görev oluşturulamadı.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleChecklist(itemId: number, isDone: boolean) {
    if (!selectedTask) return;
    await apiRequest(`/tasks/${selectedTask.id}/checklists/${itemId}`, {
      method: 'PATCH',
      body: { isDone },
    });
    await Promise.all([openTaskDetail(selectedTask.id), loadTasks()]);
  }

  async function handleRenameChecklist(itemId: number) {
    if (!selectedTask || !editingChecklistTitle.trim()) {
      setEditingChecklistId(null);
      return;
    }
    await apiRequest(`/tasks/${selectedTask.id}/checklists/${itemId}`, {
      method: 'PATCH',
      body: { title: editingChecklistTitle.trim() },
    });
    setEditingChecklistId(null);
    setEditingChecklistTitle('');
    await Promise.all([openTaskDetail(selectedTask.id), loadTasks()]);
  }

  async function handleDeleteChecklist(itemId: number) {
    if (!selectedTask) return;
    await apiRequest(`/tasks/${selectedTask.id}/checklists/${itemId}`, {
      method: 'DELETE',
    });
    await Promise.all([openTaskDetail(selectedTask.id), loadTasks()]);
  }

  async function handleAddChecklist(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTask || !newChecklistText.trim()) return;
    await apiRequest(`/tasks/${selectedTask.id}/checklists`, {
      method: 'POST',
      body: { title: newChecklistText.trim() },
    });
    setNewChecklistText('');
    await Promise.all([openTaskDetail(selectedTask.id), loadTasks()]);
  }

  async function handleArchiveTask(taskId: number, archive: boolean) {
    const nextStatus: TaskStatus = archive ? 'completed' : 'in_progress';
    await apiRequest(`/tasks/${taskId}`, {
      method: 'PATCH',
      body: { status: nextStatus },
    });
    await loadTasks();
    if (selectedTask?.id === taskId) {
      await openTaskDetail(taskId);
    }
    onTasksChanged?.();
  }

  async function handleAddComment(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTask || !newCommentText.trim()) return;
    await apiRequest(`/tasks/${selectedTask.id}/comments`, {
      method: 'POST',
      body: { content: newCommentText.trim() },
    });
    setNewCommentText('');
    await Promise.all([openTaskDetail(selectedTask.id), loadTasks()]);
  }

  async function handleDeleteTask(taskId: number) {
    await apiRequest(`/tasks/${taskId}`, { method: 'DELETE' });
    setSelectedTask(null);
    await loadTasks();
    onTasksChanged?.();
  }

  const overdueCount = tasks.filter((t) => isTaskOverdue(t, todayIso)).length;
  const archivedCount = tasks.filter((t) => t.status === 'completed' || t.status === 'cancelled').length;
  const unassignedCount = tasks.filter((t) => !t.assigneeId && t.status !== 'completed' && t.status !== 'cancelled').length;
  const feedbackPendingCount = tasks.filter(
    (t) => t.workflowStage === 'feedback_requested' && t.status !== 'completed' && t.status !== 'cancelled',
  ).length;
  const activeBoardColumns = BOARD_COLUMNS;

  async function handleRequestFeedback(taskId: number) {
    setFeedbackBusy(true);
    try {
      await apiRequest(`/tasks/${taskId}/request-feedback`, {
        method: 'POST',
        body: { note: feedbackDraft.trim() || 'Mevcut ilerleme hakkında kısa geri bildirim paylaşabilir misiniz?' },
      });
      setFeedbackDraft('');
      await Promise.all([openTaskDetail(taskId), loadTasks()]);
      onTasksChanged?.();
    } finally {
      setFeedbackBusy(false);
    }
  }

  async function handleSubmitFeedback(taskId: number) {
    if (feedbackDraft.trim().length < 3) return;
    setFeedbackBusy(true);
    try {
      await apiRequest(`/tasks/${taskId}/submit-feedback`, {
        method: 'POST',
        body: { response: feedbackDraft.trim() },
      });
      setFeedbackDraft('');
      await Promise.all([openTaskDetail(taskId), loadTasks()]);
      onTasksChanged?.();
    } finally {
      setFeedbackBusy(false);
    }
  }

  return (
    <div className="space-y-4 cmp-enter">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            {mainTab === 'works' ? 'Çalışmalar' : 'Görevler'}
          </h1>
          <div className="inline-flex p-0.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setMainTab('tasks')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                mainTab === 'tasks'
                  ? 'bg-[#004AC6] text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Görevler
            </button>
            <button
              type="button"
              onClick={() => setMainTab('works')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                mainTab === 'works'
                  ? 'bg-[#004AC6] text-white shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Projeler & Çalışmalar
            </button>
          </div>
          {mainTab === 'tasks' && (
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {filteredTasks.length} görev{overdueCount > 0 ? ` · ${overdueCount} geciken` : ''}
            </span>
          )}
        </div>

        {mainTab === 'tasks' && (
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            {saveState === 'saving' && (
              <span className="text-xs font-medium text-[#004AC6] bg-blue-50 px-2.5 py-1 rounded-lg">
                Kaydediliyor...
              </span>
            )}
            {saveState === 'saved' && (
              <span className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                Kaydedildi
              </span>
            )}
            {undoSnapshot && (
              <button
                type="button"
                onClick={() => void handleUndoReorder()}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer cmp-interactive"
              >
                <Undo2 className="w-3.5 h-3.5" />
                Geri Al
              </button>
            )}
            {onNavigatePath && (
              <button
                type="button"
                onClick={() => onNavigatePath('/calendar')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap cursor-pointer cmp-interactive"
              >
                <Calendar className="w-3.5 h-3.5 text-[#004AC6]" />
                Takvim
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer cmp-interactive"
            >
              <Plus className="w-4 h-4 text-[#004AC6]" />
              {showCreateForm ? 'Kapat' : 'Detaylı Görev'}
            </button>
          </div>
        )}
      </div>

      {mainTab === 'works' ? (
        <WorksTabPanel
          units={units}
          initialSubTab={worksSubTab}
          onTasksChanged={onTasksChanged}
          onNavigatePath={onNavigatePath}
        />
      ) : (
        <>
          {/* 1-Line Quick Task Add with Unit + Assignee Picker */}
          <form onSubmit={handleQuickAddTask} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              aria-label="Hızlı görev başlığı"
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder="Yeni görev yazın ve Enter'a basın..."
              className="flex-1 px-3.5 py-2 text-sm bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:border-[#004AC6] text-slate-900 dark:text-white shadow-2xs"
            />
            <select
              aria-label="Hızlı görev birimi"
              value={quickUnitId}
              onChange={(e) => setQuickUnitId(e.target.value)}
              className="px-2.5 py-2 text-xs bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl text-slate-700 dark:text-slate-200 focus:outline-none focus:border-[#004AC6] sm:max-w-[175px]"
            >
              <option value="">Birim (Otomatik)</option>
              {activeUnits.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name.replace(' Koordinatörlüğü', '')}
                </option>
              ))}
            </select>
            <select
              aria-label="Hızlı görev atanan kişi"
              value={quickAssigneeId}
              onChange={(e) => setQuickAssigneeId(e.target.value)}
              className="px-2.5 py-2 text-xs bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl text-slate-700 dark:text-slate-200 focus:outline-none focus:border-[#004AC6] sm:max-w-[190px]"
            >
              {sortedAssignees.map((u) => {
                const roleHint =
                  u.id === currentUser.id
                    ? ' (Ben)'
                    : u.globalRole === 'general_artistic_director'
                      ? ' (GSY)'
                      : u.globalRole === 'secretary_general'
                        ? ' (GS)'
                        : '';
                return (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                    {roleHint}
                  </option>
                );
              })}
            </select>
            <button
              type="submit"
              disabled={quickSaving || !quickTitle.trim()}
              className="px-4 py-2 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer shrink-0 cmp-interactive"
            >
              <Plus className="w-4 h-4" />
              <span>{quickSaving ? 'Ekleniyor...' : 'Ekle'}</span>
            </button>
          </form>

          {quickError && (
            <div role="alert" className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-xs text-rose-700">
              {quickError}
            </div>
          )}

          {reorderError && (
            <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-xs text-rose-700">
              {reorderError}
            </div>
          )}

      {/* Inline Collapsible Task Creation Form (No Fixed Popup!) */}
      {showCreateForm && (
        <form
          onSubmit={handleCreateTask}
          className="bg-white dark:bg-[#161B22] border border-[#004AC6]/30 rounded-2xl p-5 space-y-4 text-xs"
        >
          <div className="flex items-center justify-between pb-2 border-b border-[#E8E8E8] dark:border-slate-800">
            <h2 className="text-sm font-bold text-[#1A1C1C] dark:text-white">Yeni Görev Oluştur</h2>
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="p-1 text-[#434655] hover:text-[#1A1C1C]"
              aria-label="Kapat"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {createError && (
            <div className="p-3 text-xs bg-rose-50 text-rose-700 border border-rose-200 rounded-xl">
              {createError}
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
              placeholder="Görev başlığı (Örn: Sezon açılış konseri teknik rider doğrulaması)"
              className="md:col-span-2 px-3 py-2 text-sm bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl"
            />
            <textarea
              rows={2}
              value={formDesc}
              onChange={(e) => setFormDesc(e.target.value)}
              placeholder="Görev kapsamı, beklentiler ve teslim ölçütleri..."
              className="md:col-span-2 px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl"
            />
            <select
              value={formUnitId}
              onChange={(e) => setFormUnitId(e.target.value)}
              className="px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl"
            >
              <option value="">Kurum Geneli</option>
              {activeUnits.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
            <select
              value={formAssigneeId}
              onChange={(e) => setFormAssigneeId(e.target.value)}
              className="px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl"
            >
              <option value="">Atanmadı</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName}
                </option>
              ))}
            </select>
            <select
              value={formPriority}
              onChange={(e) => setFormPriority(e.target.value as TaskPriority)}
              className="px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl"
            >
              <option value="low">Öncelik: Düşük</option>
              <option value="normal">Öncelik: Normal</option>
              <option value="high">Öncelik: Yüksek</option>
              <option value="critical">Öncelik: Kritik</option>
            </select>
            <input
              type="date"
              value={formDueDate}
              onChange={(e) => setFormDueDate(e.target.value)}
              className="px-3 py-2 font-mono bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl"
            />
            <select
              aria-label="Bağlı proje"
              value={formProjectId}
              onChange={(e) => setFormProjectId(e.target.value)}
              className="px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl"
            >
              <option value="">Bağlı Proje (Opsiyonel)</option>
              {availableProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code ? `${p.code} · ` : ''}{p.title}
                </option>
              ))}
            </select>
            <select
              value={formStatus}
              onChange={(e) => setFormStatus(e.target.value as TaskStatus)}
              className="px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl"
            >
              <option value="planned">Planlandı</option>
              <option value="in_progress">Devam Ediyor</option>
              <option value="under_review">İncelemede</option>
            </select>
            <textarea
              rows={2}
              value={formChecklists}
              onChange={(e) => setFormChecklists(e.target.value)}
              placeholder="Kontrol maddeleri (her satıra bir madde)"
              className="md:col-span-2 px-3 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E8E8E8] dark:border-slate-800">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={formCrossUnit}
                onChange={(e) => setFormCrossUnit(e.target.checked)}
                className="accent-[#004AC6]"
              />
              <span className="text-[#434655] dark:text-slate-300">
                Birimler arası koordinasyon gerektiren ortak görev
              </span>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCreateForm(false)}
                className="px-4 py-2 rounded-xl border border-[#E8E8E8] text-[#434655]"
              >
                Vazgeç
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white font-semibold disabled:opacity-50"
              >
                {saving ? 'Kaydediliyor...' : 'Görevi Kaydet'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Filter & View Switcher Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap border border-[#E8E8E8] dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-[#161B22]">
            {[
              { id: 'all', label: 'Birim Görevleri' },
              { id: 'mine', label: 'Bana Atananlar' },
              { id: 'created', label: 'Oluşturduklarım' },
              { id: 'unassigned', label: `Atama Bekleyen (${unassignedCount})` },
              { id: 'feedback', label: `Geri Bildirim (${feedbackPendingCount})` },
              { id: 'overdue', label: `Gecikenler (${overdueCount})` },
              { id: 'archive', label: `Tamamlananlar (${archivedCount})` },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setScope(item.id as any)}
                className={`px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  scope === item.id
                    ? 'bg-[#004AC6] text-white'
                    : 'text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Birim filtresi"
            value={unitFilter}
            onChange={(e) => setUnitFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 rounded-xl focus:outline-none focus:border-[#004AC6]"
          >
            <option value="all">Tüm Koordinatörlükler</option>
            {activeUnits.map((u) => (
              <option key={u.id} value={String(u.id)}>
                {u.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Öncelik filtresi"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 rounded-xl focus:outline-none focus:border-[#004AC6]"
          >
            <option value="all">Tüm Öncelikler</option>
            <option value="critical">Kritik</option>
            <option value="high">Yüksek</option>
            <option value="normal">Normal</option>
            <option value="low">Düşük</option>
          </select>

          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Kod veya başlık ara..."
              className="pl-8 pr-3 py-1.5 text-xs w-44 sm:w-52 bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 rounded-xl focus:outline-none focus:border-[#004AC6]"
            />
          </div>
        </div>

        <div className="inline-flex border border-[#E8E8E8] dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-[#161B22] self-start lg:self-auto shrink-0">
          {[
            { id: 'kanban', label: 'Kanban', icon: Columns3 },
            { id: 'table', label: 'Tablo', icon: Table2 },
            { id: 'timeline', label: 'Çizelge', icon: Clock3 },
            { id: 'by_unit', label: 'Birimler', icon: Building2 },
          ].map((v) => {
            const Icon = v.icon;
            return (
              <button
                key={v.id}
                type="button"
                onClick={() => setViewMode(v.id as any)}
                className={`px-3 py-1.5 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  viewMode === v.id
                    ? 'bg-[#004AC6] text-white'
                    : 'text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">{v.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Inline Split-Pane Layout when a task is selected */}
      <div className={selectedTask ? 'grid grid-cols-1 xl:grid-cols-12 gap-5 items-start' : ''}>
        <div className={selectedTask ? 'xl:col-span-7 min-w-0' : ''}>
          {loading ? (
            <div className="h-64 rounded-2xl border border-[#E8E8E8] bg-white animate-pulse" />
          ) : filteredTasks.length === 0 ? (
            <div className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-12 text-center">
              <p className="text-base font-bold text-[#1A1C1C] dark:text-white">Eşleşen görev kaydı bulunamadı</p>
              <p className="text-xs text-[#434655] mt-1.5">
                Filtreleri temizleyebilir veya doğrudan yeni bir kurumsal görev oluşturabilirsiniz.
              </p>
              <button
                type="button"
                onClick={() => setShowCreateForm(true)}
                className="mt-4 px-4 py-2 rounded-xl bg-[#004AC6] text-white text-xs font-semibold"
              >
                Yeni Görev Oluştur
              </button>
            </div>
          ) : scope === 'archive' ? (
            <div className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] divide-y divide-[#E8E8E8] dark:divide-slate-800">
              {filteredTasks.map((task) => (
                <div
                  key={task.id}
                  onClick={() => void openTaskDetail(task.id)}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F9F9F9] dark:hover:bg-slate-900/50 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                      <span className="material-symbols-outlined text-[15px]">check_circle</span>
                      <span>{task.code}</span>
                      <span>·</span>
                      <span>{task.unitName ?? 'Kurum Geneli'}</span>
                    </div>
                    <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white line-through decoration-slate-400/70 mt-0.5">
                      {task.title}
                    </p>
                    <p className="text-xs text-[#434655] dark:text-slate-400 mt-0.5">
                      Sorumlu: {task.assigneeName ?? 'Atanmadı'} · Tamamlandı
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => void handleArchiveTask(task.id, false)}
                      className="px-3 py-1.5 rounded-xl border border-[#E8E8E8] dark:border-slate-700 text-xs font-medium text-[#1A1C1C] dark:text-slate-200 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Aktife Geri Al
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : viewMode === 'kanban' ? (
            <div className="overflow-x-auto pb-2 -mx-1 px-1">
              <div
                className={`grid grid-cols-1 md:grid-cols-3 ${
                  selectedTask ? 'xl:grid-cols-3' : 'lg:grid-cols-3'
                } gap-4 items-start min-w-0`}
              >
              {activeBoardColumns.map((col) => {
                const colTasks = filteredTasks.filter((t) => mapTaskStatusToPrimaryBucket(t.status) === col.bucket);
                const isDropTarget = dragOverColumn === col.status;
                const bucketStyle = TASK_BUCKET_STYLES[col.bucket];
                return (
                  <div
                    key={col.status}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverColumn(col.status);
                    }}
                    onDragLeave={() => {
                      if (dragOverColumn === col.status) setDragOverColumn(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      void handleDropOnColumn(col.status);
                    }}
                    className={`rounded-2xl border p-3 min-h-[340px] transition ${
                      isDropTarget
                        ? 'border-[#004AC6] bg-blue-50/50 dark:bg-blue-950/30 ring-2 ring-[#004AC6]/30'
                        : 'border-slate-200/90 dark:border-slate-800 bg-slate-100/70 dark:bg-[#0F172A]/80'
                    }`}
                  >
                    <div
                      className={`flex items-center justify-between px-3 py-2 mb-3 rounded-xl border ${bucketStyle.headerBg} ${bucketStyle.headerBorder}`}
                    >
                      <div className="flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${bucketStyle.dotClass}`} />
                        <h3 className={`text-xs font-bold tracking-wide uppercase ${bucketStyle.headerText}`}>
                          {col.label}
                        </h3>
                      </div>
                      <span
                        className={`font-mono text-xs font-semibold tabular-nums px-2 py-0.5 rounded-md border ${bucketStyle.badgeClass}`}
                      >
                        {colTasks.length}
                      </span>
                    </div>

                    <div className="space-y-2.5 cmp-stagger">
                      {colTasks.map((task) => {
                        const overdue = isTaskOverdue(task, todayIso);
                        const isSelected = selectedTask?.id === task.id;
                        return (
                          <div
                            key={task.id}
                            draggable
                            onDragStart={() => setDraggedTaskId(task.id)}
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={(e) => {
                              e.stopPropagation();
                              e.preventDefault();
                              void handleDropOnColumn(col.status, task.id);
                            }}
                            onDragEnd={() => {
                              setDraggedTaskId(null);
                              setDragOverColumn(null);
                            }}
                            onClick={() => void openTaskDetail(task.id)}
                            className={`rounded-xl bg-white dark:bg-[#111827] border ${bucketStyle.cardAccent} p-3 cursor-grab active:cursor-grabbing cmp-card-lift ${
                              isSelected
                                ? 'border-[#004AC6] ring-1 ring-[#004AC6]'
                                : 'border-slate-200/90 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                              <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                                <GripVertical className="w-3 h-3 text-slate-400" />
                                {task.code}
                              </span>
                              <span className={PRIORITY_TEXT_CLASS[task.priority]}>
                                {TASK_PRIORITY_LABELS[task.priority]}
                              </span>
                            </div>

                            <p
                              className={`text-xs font-semibold leading-snug mt-1.5 ${
                                col.bucket === 'completed'
                                  ? 'text-slate-500 dark:text-slate-400 line-through'
                                  : 'text-slate-900 dark:text-white'
                              }`}
                            >
                              {task.title}
                            </p>

                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate">
                              {task.unitName ? task.unitName.replace(' Koordinatörlüğü', '') : 'Kurum Geneli'}
                              {task.assigneeName ? ` · ${task.assigneeName}` : ''}
                            </p>

                            {/* Accessible keyboard / mobile column move */}
                            <div
                              className="mt-2 flex items-center justify-between gap-1"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <select
                                aria-label={`${task.code} durum değiştir`}
                                value={task.status}
                                onChange={(e) => void handleStatusChange(task.id, e.target.value as TaskStatus)}
                                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md border ${bucketStyle.badgeClass}`}
                              >
                                {Object.entries(TASK_STATUS_LABELS).map(([k, v]) => (
                                  <option key={k} value={k} className="bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100">
                                    {v}
                                  </option>
                                ))}
                              </select>
                              <div className="flex items-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={() => void handleMoveTaskInList(task.id, -1)}
                                  aria-label="Yukarı taşı"
                                  className="px-1 text-[10px] rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  ↑
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleMoveTaskInList(task.id, 1)}
                                  aria-label="Aşağı taşı"
                                  className="px-1 text-[10px] rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  ↓
                                </button>
                              </div>
                            </div>

                            <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 font-mono tabular-nums">
                              <span
                                className={
                                  overdue ? 'text-rose-600 dark:text-rose-400 font-semibold flex items-center gap-1' : ''
                                }
                              >
                                {overdue && <AlertCircle className="w-3 h-3" />}
                                {task.dueDate ? formatIstanbulDate(task.dueDate) : 'Tarihsiz'}
                              </span>
                              <span className="flex items-center gap-2">
                                {(task.checklistCount ?? 0) > 0 && (
                                  <span className="flex items-center gap-0.5">
                                    <CheckSquare className="w-3 h-3" />
                                    {task.checklistDoneCount}/{task.checklistCount}
                                  </span>
                                )}
                                {(task.commentCount ?? 0) > 0 && (
                                  <span className="flex items-center gap-0.5">
                                    <MessageSquare className="w-3 h-3" />
                                    {task.commentCount}
                                  </span>
                                )}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              </div>
            </div>
          ) : viewMode === 'table' ? (
            <div className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E8E8E8] dark:border-slate-800 text-[11px] font-mono uppercase tracking-wider text-[#434655]">
                    <th className="py-3 px-3">Sıra</th>
                    <th className="py-3 px-4">Kod</th>
                    <th className="py-3 px-4">Görev Başlığı</th>
                    <th className="py-3 px-4">Birim</th>
                    <th className="py-3 px-4">Durum</th>
                    <th className="py-3 px-4">Öncelik</th>
                    <th className="py-3 px-4">Sorumlu</th>
                    <th className="py-3 px-4 text-right">Teslim Tarihi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8E8E8] dark:divide-slate-800 text-xs">
                  {filteredTasks.map((task, idx) => {
                    const overdue = isTaskOverdue(task, todayIso);
                    return (
                      <tr
                        key={task.id}
                        draggable
                        onDragStart={() => setDraggedTaskId(task.id)}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={() => {
                          if (draggedTaskId !== null && draggedTaskId !== task.id) {
                            const reordered = [...filteredTasks];
                            const fromIdx = reordered.findIndex((x) => x.id === draggedTaskId);
                            const toIdx = reordered.findIndex((x) => x.id === task.id);
                            if (fromIdx >= 0 && toIdx >= 0) {
                              const [moved] = reordered.splice(fromIdx, 1);
                              reordered.splice(toIdx, 0, moved);
                              void persistTaskOrder(
                                reordered.map((t, i) => ({
                                  taskId: t.id,
                                  status: t.status,
                                  sortOrder: (i + 1) * 10,
                                })),
                                true,
                              );
                            }
                          }
                          setDraggedTaskId(null);
                        }}
                        onClick={() => void openTaskDetail(task.id)}
                        className="hover:bg-[#F9F9F9] dark:hover:bg-slate-900/50 cursor-pointer"
                      >
                        <td className="py-3 px-3" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center gap-1">
                            <GripVertical className="w-3.5 h-3.5 text-slate-400 cursor-grab" />
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => void handleMoveTaskInList(task.id, -1)}
                              className="px-1 rounded border border-[#E8E8E8] disabled:opacity-30"
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              disabled={idx === filteredTasks.length - 1}
                              onClick={() => void handleMoveTaskInList(task.id, 1)}
                              className="px-1 rounded border border-[#E8E8E8] disabled:opacity-30"
                            >
                              ↓
                            </button>
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-[#434655]">{task.code}</td>
                        <td className="py-3 px-4 font-semibold text-[#1A1C1C] dark:text-white max-w-md">
                          <p className="truncate">{task.title}</p>
                          {task.projectName && <p className="text-[11px] font-normal text-[#434655]">{task.projectName}</p>}
                        </td>
                        <td className="py-3 px-4 text-[#434655]">
                          {task.unitName ? task.unitName.replace(' Koordinatörlüğü', '') : 'Kurum Geneli'}
                        </td>
                        <td className="py-3 px-4" onClick={(e) => e.stopPropagation()}>
                          <select
                            aria-label={`${task.code} durum`}
                            value={task.status}
                            onChange={(e) => void handleStatusChange(task.id, e.target.value as TaskStatus)}
                            className={`border rounded-lg px-2 py-1 text-xs font-semibold ${
                              TASK_BUCKET_STYLES[mapTaskStatusToPrimaryBucket(task.status)].badgeClass
                            }`}
                          >
                            {Object.entries(TASK_STATUS_LABELS).map(([k, v]) => (
                              <option key={k} value={k} className="bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100">
                                {v}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className={`py-3 px-4 ${PRIORITY_TEXT_CLASS[task.priority]}`}>
                          {TASK_PRIORITY_LABELS[task.priority]}
                        </td>
                        <td className="py-3 px-4 text-[#434655]">{task.assigneeName ?? 'Atanmadı'}</td>
                        <td
                          className={`py-3 px-4 text-right font-mono tabular-nums ${
                            overdue ? 'text-rose-600 font-semibold' : 'text-[#434655]'
                          }`}
                        >
                          {task.dueDate ? formatIstanbulDate(task.dueDate) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : viewMode === 'timeline' ? (
            <div className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] divide-y divide-[#E8E8E8] dark:divide-slate-800">
              {filteredTasks.map((task) => {
                const overdue = isTaskOverdue(task, todayIso);
                return (
                  <div
                    key={task.id}
                    onClick={() => void openTaskDetail(task.id)}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F9F9F9] dark:hover:bg-slate-900/50 cursor-pointer"
                  >
                    <div className="flex items-start gap-4 min-w-0">
                      <div className="w-28 shrink-0 font-mono text-xs tabular-nums">
                        <p className={overdue ? 'text-rose-600 font-semibold' : 'text-[#1A1C1C] dark:text-slate-200'}>
                          {task.dueDate ? formatIstanbulDate(task.dueDate) : 'Tarihsiz'}
                        </p>
                        <p className="text-[11px] text-slate-400">{task.code}</p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white">{task.title}</p>
                        <p className="text-xs text-[#434655] mt-0.5">
                          {task.unitName ?? 'Kurum Geneli'} · {TASK_STATUS_LABELS[task.status]} · {task.assigneeName ?? 'Atanmadı'}
                        </p>
                      </div>
                    </div>
                    <span className={`text-xs shrink-0 ${PRIORITY_TEXT_CLASS[task.priority]}`}>
                      {TASK_PRIORITY_LABELS[task.priority]}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {activeUnits.map((unit) => {
                const unitTasks = filteredTasks.filter((t) => t.unitId === unit.id);
                return (
                  <div
                    key={unit.id}
                    className="rounded-2xl border border-[#E8E8E8] dark:border-slate-800 bg-white dark:bg-[#161B22] p-5"
                  >
                    <div className="flex items-center justify-between pb-3 border-b border-[#E8E8E8] dark:border-slate-800">
                      <h3 className="text-base font-bold text-[#1A1C1C] dark:text-white">{unit.name}</h3>
                      <span className="font-mono text-xs tabular-nums text-[#434655]">{unitTasks.length} görev</span>
                    </div>
                    {unitTasks.length === 0 ? (
                      <p className="text-xs text-[#434655] py-4">Bu koordinatörlük için eşleşen görev yok.</p>
                    ) : (
                      <div className="divide-y divide-[#E8E8E8] dark:divide-slate-800">
                        {unitTasks.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => void openTaskDetail(t.id)}
                            className="w-full text-left py-2.5 flex items-center justify-between gap-3 hover:opacity-80"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[#1A1C1C] dark:text-white truncate">{t.title}</p>
                              <p className="text-[11px] font-mono text-[#434655] mt-0.5">
                                {t.code} · {TASK_STATUS_LABELS[t.status]}
                              </p>
                            </div>
                            <span className="font-mono text-[11px] tabular-nums text-[#434655] shrink-0">
                              {t.dueDate ? formatIstanbulDate(t.dueDate) : '—'}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* INLINE SPLIT-PANE TASK DETAIL (Zero Fixed Overlay Popup!) */}
        {selectedTask && (
          <aside
            className="xl:col-span-5 rounded-2xl bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-800 p-5 space-y-5 shadow-xs"
            aria-label="Görev detayı"
          >
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#E8E8E8] dark:border-slate-800">
              <div>
                <p className="font-mono text-xs text-[#004AC6] font-semibold">
                  {selectedTask.code} · {selectedTask.unitName ?? 'Kurum Geneli'}
                </p>
                <h2 className="text-lg font-bold text-[#1A1C1C] dark:text-white mt-1 leading-snug">
                  {selectedTask.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTask(null)}
                className="p-1.5 text-[#434655] hover:text-[#1A1C1C] dark:hover:text-white rounded-lg hover:bg-[#F3F3F3]"
                aria-label="Detayı kapat"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {detailLoading ? (
              <p className="py-8 text-xs text-[#434655]">Yükleniyor...</p>
            ) : (
              <div className="space-y-5">
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-[11px] font-mono uppercase tracking-wider text-[#434655] mb-1">
                      Durum
                    </label>
                    <select
                      value={selectedTask.status}
                      onChange={(e) => void handleUpdateSelectedField({ status: e.target.value })}
                      className="w-full px-2.5 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl"
                    >
                      {Object.entries(TASK_STATUS_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-mono uppercase tracking-wider text-[#434655] mb-1">
                      Öncelik
                    </label>
                    <select
                      value={selectedTask.priority}
                      onChange={(e) => void handleUpdateSelectedField({ priority: e.target.value })}
                      className="w-full px-2.5 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl"
                    >
                      {Object.entries(TASK_PRIORITY_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-mono uppercase tracking-wider text-[#434655] mb-1">
                      Atanan Kişi
                    </label>
                    <select
                      value={selectedTask.assigneeId ?? ''}
                      onChange={(e) =>
                        void handleUpdateSelectedField({ assigneeId: e.target.value ? Number(e.target.value) : null })
                      }
                      className="w-full px-2.5 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl"
                    >
                      <option value="">Atanmadı</option>
                      {users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.fullName}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="block text-[11px] font-mono uppercase tracking-wider text-[#434655]">
                        Teslim Tarihi
                      </label>
                      {onNavigatePath && (
                        <button
                          type="button"
                          onClick={() => onNavigatePath('/calendar')}
                          className="text-[11px] font-medium text-[#004AC6] hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Calendar className="w-3 h-3" />
                          Takvimde Gör
                        </button>
                      )}
                    </div>
                    <input
                      type="date"
                      value={selectedTask.dueDate ?? ''}
                      onChange={(e) => void handleUpdateSelectedField({ dueDate: e.target.value || null })}
                      className="w-full px-2.5 py-2 font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-mono uppercase tracking-wider text-[#434655] mb-1">
                      Bağlı Proje
                    </label>
                    <select
                      value={selectedTask.projectId ?? ''}
                      onChange={(e) =>
                        void handleUpdateSelectedField({ projectId: e.target.value ? Number(e.target.value) : null })
                      }
                      className="w-full px-2.5 py-2 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl"
                    >
                      <option value="">Proje bağlantısı yok</option>
                      {availableProjects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code ? `${p.code} · ` : ''}{p.title}
                        </option>
                      ))}
                    </select>
                  </div>
                  {selectedTask.meetingId && (
                    <div className="sm:col-span-2 flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F3F3F3]/80 dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-800 text-xs">
                      <span className="text-[#434655] dark:text-slate-300">
                        Kaynak Toplantı:{' '}
                        <strong className="text-[#1A1C1C] dark:text-white">
                          {selectedTask.meetingTitle || `Toplantı #${selectedTask.meetingId}`}
                        </strong>
                        {selectedTask.meetingScheduledAt
                          ? ` · ${formatIstanbulDate(selectedTask.meetingScheduledAt)}`
                          : ''}
                      </span>
                      {onNavigatePath && (
                        <button
                          type="button"
                          onClick={() => onNavigatePath('/secretariat')}
                          className="text-[#004AC6] dark:text-blue-400 font-semibold hover:underline shrink-0 cursor-pointer"
                        >
                          Toplantıya Git →
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {selectedTask.description && (
                  <div>
                    <p className="text-[11px] font-mono uppercase tracking-wider text-[#434655] mb-1">Açıklama</p>
                    <p className="text-sm leading-relaxed text-[#1A1C1C] dark:text-slate-200">
                      {selectedTask.description}
                    </p>
                  </div>
                )}

                {/* v4.1 Workflow Stage & Feedback Chain */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      Aşama:{' '}
                      <span className="text-[#004AC6] dark:text-blue-400">
                        {TASK_WORKFLOW_STAGE_LABELS[(selectedTask.workflowStage || 'new') as TaskWorkflowStage] || 'Yeni'}
                      </span>
                    </span>
                    {selectedTask.delegatedByName && (
                      <span className="text-[11px] text-slate-500">
                        Aktaran: {selectedTask.delegatedByName}
                      </span>
                    )}
                  </div>
                  {selectedTask.feedbackRequestNote && (
                    <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
                      <span className="font-semibold">Geri Bildirim Talebi: </span>
                      {selectedTask.feedbackRequestNote}
                    </div>
                  )}
                  {selectedTask.feedbackResponse && (
                    <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-900 dark:text-emerald-200">
                      <span className="font-semibold">Gönderilen Geri Bildirim: </span>
                      {selectedTask.feedbackResponse}
                    </div>
                  )}
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={feedbackDraft}
                      onChange={(e) => setFeedbackDraft(e.target.value)}
                      placeholder="Geri bildirim notu veya durum yanıtı yazın..."
                      className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                    />
                    <div className="flex items-center gap-1.5">
                      {(isExecUser || selectedTask.creatorId === currentUser.id) && (
                        <button
                          type="button"
                          disabled={feedbackBusy}
                          onClick={() => void handleRequestFeedback(selectedTask.id)}
                          className="px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs font-semibold hover:bg-amber-50 cursor-pointer whitespace-nowrap"
                        >
                          Geri Bildirim İste
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={feedbackBusy || feedbackDraft.trim().length < 3}
                        onClick={() => void handleSubmitFeedback(selectedTask.id)}
                        className="px-3 py-1.5 rounded-lg bg-[#004AC6] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        Geri Bildirim Gönder
                      </button>
                    </div>
                  </div>
                </div>

                {(() => {
                  const list = selectedTask.checklists ?? [];
                  const allChecked = list.length > 0 && list.every((i) => i.isDone) && selectedTask.status !== 'completed';
                  return (
                    <div
                      className={`flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border transition-colors ${
                        allChecked
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800'
                          : 'bg-[#F3F3F3]/80 dark:bg-slate-900 border-[#E8E8E8] dark:border-slate-800'
                      }`}
                    >
                      <div
                        className={`text-xs ${
                          allChecked
                            ? 'text-emerald-800 dark:text-emerald-200 font-semibold'
                            : 'text-[#434655] dark:text-slate-300'
                        }`}
                      >
                        {selectedTask.status === 'completed'
                          ? 'Bu görev tamamlanarak arşive kaldırılmıştır.'
                          : allChecked
                            ? 'Tüm kontrol maddeleri tamamlandı! Görevi şimdi arşive taşıyabilirsiniz.'
                            : 'Tüm adımlar tamamlandığında görevi arşive taşıyabilirsiniz.'}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleArchiveTask(selectedTask.id, selectedTask.status !== 'completed')}
                        className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer cmp-interactive ${
                          selectedTask.status === 'completed'
                            ? 'bg-white dark:bg-slate-800 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-white'
                            : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs'
                        }`}
                      >
                        <span className="material-symbols-outlined text-[16px]">
                          {selectedTask.status === 'completed' ? 'unarchive' : 'task_alt'}
                        </span>
                        <span>
                          {selectedTask.status === 'completed' ? 'Aktife Geri Al' : 'Tamamlandı / Arşivle'}
                        </span>
                      </button>
                    </div>
                  );
                })()}

                <div>
                  {(() => {
                    const list = selectedTask.checklists ?? [];
                    const done = list.filter((i) => i.isDone).length;
                    const pct = list.length > 0 ? Math.round((done / list.length) * 100) : 0;
                    return (
                      <>
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <p className="text-[11px] font-mono uppercase tracking-wider text-[#434655] dark:text-slate-400">
                            Görev Maddeleri / Kontrol Listesi
                          </p>
                          {list.length > 0 && (
                            <span className="text-[11px] font-mono tabular-nums font-semibold text-[#004AC6] dark:text-blue-400">
                              {done}/{list.length} · %{pct}
                            </span>
                          )}
                        </div>
                        {list.length > 0 && (
                          <div className="h-1.5 w-full rounded-full bg-[#F3F3F3] dark:bg-slate-800 overflow-hidden mb-3">
                            <div
                              className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        )}
                        <div className="space-y-1.5">
                          {list.map((item) => (
                            <div
                              key={item.id}
                              className="group flex items-center gap-2.5 py-1.5 px-2 rounded-xl hover:bg-[#F9F9F9] dark:hover:bg-slate-900/70 transition-colors"
                            >
                              <button
                                type="button"
                                role="checkbox"
                                aria-checked={item.isDone}
                                aria-label={`"${item.title}" maddesini ${item.isDone ? 'yapılmadı' : 'yapıldı'} olarak işaretle`}
                                onClick={() => void handleToggleChecklist(item.id, !item.isDone)}
                                className={`h-5 w-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-all cursor-pointer ${
                                  item.isDone
                                    ? 'bg-emerald-600 border-emerald-600 text-white'
                                    : 'border-slate-300 dark:border-slate-600 hover:border-[#004AC6] bg-white dark:bg-slate-900'
                                }`}
                              >
                                {item.isDone && (
                                  <span className="material-symbols-outlined text-[13px] font-bold">check</span>
                                )}
                              </button>

                              {editingChecklistId === item.id ? (
                                <form
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    void handleRenameChecklist(item.id);
                                  }}
                                  className="flex-1 flex items-center gap-1.5"
                                >
                                  <input
                                    type="text"
                                    value={editingChecklistTitle}
                                    onChange={(e) => setEditingChecklistTitle(e.target.value)}
                                    autoFocus
                                    className="flex-1 px-2 py-1 text-xs rounded-lg border border-[#004AC6] bg-white dark:bg-slate-900 text-[#1A1C1C] dark:text-white"
                                  />
                                  <button
                                    type="submit"
                                    className="px-2 py-1 text-[11px] font-semibold rounded-lg bg-[#004AC6] text-white cursor-pointer"
                                  >
                                    Kaydet
                                  </button>
                                </form>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => void handleToggleChecklist(item.id, !item.isDone)}
                                  className={`flex-1 text-left text-sm transition-all cursor-pointer ${
                                    item.isDone
                                      ? 'line-through text-slate-400 dark:text-slate-500'
                                      : 'text-[#1A1C1C] dark:text-slate-100'
                                  }`}
                                >
                                  {item.title}
                                </button>
                              )}

                              <div className="flex items-center gap-1 opacity-70 sm:opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                                <button
                                  type="button"
                                  aria-label={`"${item.title}" maddesini düzenle`}
                                  onClick={() => {
                                    setEditingChecklistId(item.id);
                                    setEditingChecklistTitle(item.title);
                                  }}
                                  className="p-1 rounded-lg text-slate-400 hover:text-[#004AC6] cursor-pointer"
                                >
                                  <span className="material-symbols-outlined text-[15px]">edit</span>
                                </button>
                                <button
                                  type="button"
                                  aria-label={`"${item.title}" maddesini sil`}
                                  onClick={() => void handleDeleteChecklist(item.id)}
                                  className="p-1 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                                >
                                  <span className="material-symbols-outlined text-[15px]">delete</span>
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </>
                    );
                  })()}
                  <form onSubmit={handleAddChecklist} className="mt-2.5 flex gap-2">
                    <input
                      type="text"
                      value={newChecklistText}
                      onChange={(e) => setNewChecklistText(e.target.value)}
                      placeholder="Yeni madde ekleyin (Enter ile sırayla eklenir)..."
                      className="flex-1 px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl text-[#1A1C1C] dark:text-white"
                    />
                    <button
                      type="submit"
                      className="px-3.5 py-2 text-xs font-semibold rounded-xl bg-[#004AC6] hover:bg-[#003DA5] text-white cursor-pointer"
                    >
                      Ekle
                    </button>
                  </form>
                </div>

                <DriveAttachmentsBlock entityType="task" entityId={selectedTask.id} />

                <RelatedRecordsPanel entityType="task" entityId={selectedTask.id} compact />

                <div className="pt-4 border-t border-[#E8E8E8] dark:border-slate-800">
                  <p className="text-[11px] font-mono uppercase tracking-wider text-[#434655] mb-2.5">
                    Görev Notları ve Yorumlar
                  </p>
                  <div className="space-y-2 mb-3">
                    {(selectedTask.comments ?? []).length === 0 ? (
                      <p className="text-xs text-[#434655]">Henüz yorum eklenmemiş.</p>
                    ) : (
                      (selectedTask.comments ?? []).map((cm) => (
                        <div
                          key={cm.id}
                          className="p-3 bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-800 rounded-xl"
                        >
                          <div className="flex items-center justify-between text-[11px] text-[#434655]">
                            <span className="font-semibold text-[#1A1C1C] dark:text-white">{cm.authorName}</span>
                            <span className="font-mono">{formatIstanbulDate(cm.createdAt, true)}</span>
                          </div>
                          <p className="text-xs mt-1 leading-relaxed text-[#1A1C1C] dark:text-slate-200">{cm.content}</p>
                        </div>
                      ))
                    )}
                  </div>
                  <form onSubmit={handleAddComment} className="flex gap-2">
                    <input
                      type="text"
                      value={newCommentText}
                      onChange={(e) => setNewCommentText(e.target.value)}
                      placeholder="Güncelleme veya not ekleyin..."
                      className="flex-1 px-3 py-2 text-xs bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-xl"
                    />
                    <button
                      type="submit"
                      className="px-3 py-2 text-xs font-semibold rounded-xl bg-[#1A1C1C] text-white hover:bg-[#004AC6]"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </form>
                </div>

                <div className="pt-3 border-t border-[#E8E8E8] dark:border-slate-800 flex items-center justify-between text-xs text-[#434655]">
                  <span className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" />
                    Oluşturan: {selectedTask.creatorName}
                  </span>
                  {(currentUser.globalRole === 'general_artistic_director' ||
                    currentUser.globalRole === 'secretary_general' ||
                    selectedTask.creatorId === currentUser.id) && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteTask(selectedTask.id)}
                      className="text-rose-600 hover:underline flex items-center gap-1 font-medium"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Görevi Sil
                    </button>
                  )}
                </div>
              </div>
            )}
          </aside>
        )}
      </div>
        </>
      )}
    </div>
  );
}
