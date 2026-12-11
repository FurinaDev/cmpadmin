import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  Hash,
  Lock,
  MessageSquare,
  Send,
  Paperclip,
  Pin,
  Search,
  Plus,
  Edit3,
  Trash2,
  CornerDownRight,
  CheckSquare,
  Calendar,
  Download,
  ChevronLeft,
  X,
  Users,
  Bold,
  Italic,
  Smile,
  ShieldCheck,
  UploadCloud,
  BarChart3,
  Megaphone,
  Settings,
  Bell,
  ExternalLink,
  AtSign,
  Scale,
  FileText,
  ClipboardList,
} from 'lucide-react';
import type {
  ChannelPostPolicy,
  ConnectChannel,
  ConnectConversation,
  ConnectMessage,
  UnitRecord,
  UserSummary,
} from '../domain/types.ts';
import {
  apiRequest,
  downloadAuthenticatedFile,
  formatFileSize,
  formatIstanbulDate,
  readFileAsBase64,
} from '../lib/api.ts';
import { defaultRealtimeAdapter } from '../lib/realtimeAdapter.ts';
import { RoleBadge } from './ui/CmpUi.tsx';

interface ConnectWorkspaceProps {
  currentUser: UserSummary;
  users: UserSummary[];
  units: UnitRecord[];
  /** When embedded inside a Coordination Unit workspace, locks/prioritizes that unit's channel */
  lockedUnitId?: number;
}

const QUICK_REACTIONS = ['✓', '👏', '🎵', '📌', '🔥'];
const COMPOSER_EMOJIS = ['✓', '👏', '🎵', '🎻', '🎹', '🎼', '📌', '🗓️', '📄', '💡', '🤝', '🎯'];

const POST_POLICY_LABELS: Record<ChannelPostPolicy, string> = {
  all_members: 'Tüm Kanal Üyeleri Yazabilir',
  selected_writers: 'Seçili Yazarlar ve Yöneticiler',
  admins_only: 'Yalnızca Kanal Yöneticileri (Salt Okunur)',
};

const DRAFT_STORAGE_KEY = 'cmp_connect_drafts_v26';

function loadSavedDrafts(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveDraftForKey(key: string, text: string) {
  try {
    const map = loadSavedDrafts();
    if (text.trim()) {
      map[key] = text;
    } else {
      delete map[key];
    }
    window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function ConnectWorkspace({
  currentUser,
  users,
  units,
  lockedUnitId,
}: ConnectWorkspaceProps) {
  const [channels, setChannels] = useState<ConnectChannel[]>([]);
  const [conversations, setConversations] = useState<ConnectConversation[]>([]);
  const [activeTarget, setActiveTarget] = useState<{ type: 'channel' | 'dm'; id: number } | null>(null);
  const [mobileShowThread, setMobileShowThread] = useState(false);

  const [messages, setMessages] = useState<ConnectMessage[]>([]);
  const [threadParent, setThreadParent] = useState<ConnectMessage | null>(null);
  const [threadReplies, setThreadReplies] = useState<ConnectMessage[]>([]);

  const [draft, setDraft] = useState('');
  const [selectedMentionIds, setSelectedMentionIds] = useState<number[]>([]);
  const [mentionAll, setMentionAll] = useState(false);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [threadDraft, setThreadDraft] = useState('');
  const [pendingFile, setPendingFile] = useState<{ fileName: string; mimeType: string; contentBase64: string } | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [editingMsgId, setEditingMsgId] = useState<number | null>(null);
  const [editingText, setEditingText] = useState('');
  const [convertMenuMsgId, setConvertMenuMsgId] = useState<number | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [webPushPerm, setWebPushPerm] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported',
  );

  // Inline drawers (zero fixed modal popups!)
  const [inlineDrawer, setInlineDrawer] = useState<'none' | 'channel' | 'dm' | 'poll' | 'broadcast' | 'manage'>('none');
  const [newChannelName, setNewChannelName] = useState('');
  const [newChannelDesc, setNewChannelDesc] = useState('');
  const [newChannelType, setNewChannelType] = useState<'project' | 'event' | 'organization'>('project');
  const [newChannelPolicy, setNewChannelPolicy] = useState<ChannelPostPolicy>('all_members');

  const [selectedDmUsers, setSelectedDmUsers] = useState<number[]>([]);
  const [dmGroupTitle, setDmGroupTitle] = useState('');

  // Live Poll form
  const [pollTitle, setPollTitle] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [pollAnonymous, setPollAnonymous] = useState(false);

  // Executive Push Broadcast form
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastBody, setBroadcastBody] = useState('');
  const [broadcastTargetType, setBroadcastTargetType] = useState<'all' | 'unit' | 'role'>('all');
  const [broadcastTargetUnitId, setBroadcastTargetUnitId] = useState('');
  const [broadcastTargetRole, setBroadcastTargetRole] = useState('unit_coordinator');
  const [broadcastPriority, setBroadcastPriority] = useState<'normal' | 'high' | 'urgent'>('high');
  const [recentBroadcasts, setRecentBroadcasts] = useState<any[]>([]);

  // Channel management
  const [channelMembers, setChannelMembers] = useState<any[]>([]);
  const [addMemberUserId, setAddMemberUserId] = useState('');
  const [managePolicy, setManagePolicy] = useState<ChannelPostPolicy>('all_members');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const isExecutive =
    currentUser.globalRole === 'general_artistic_director' ||
    currentUser.globalRole === 'secretary_general';
  const isUnitCoordinator = units.some((u) => u.coordinator?.userId === currentUser.id);
  const canMentionAll = isExecutive || isUnitCoordinator;

  const activeTargetKey = activeTarget ? `${activeTarget.type}:${activeTarget.id}` : '';

  const loadBootstrap = useCallback(async () => {
    const res = await apiRequest<{ channels: ConnectChannel[]; conversations: ConnectConversation[] }>(
      '/connect/bootstrap',
    );
    const filteredChannels = lockedUnitId
      ? res.channels.filter((c) => c.unitId === lockedUnitId)
      : res.channels;
    const effectiveChannels = filteredChannels.length > 0 ? filteredChannels : res.channels;

    setChannels(effectiveChannels);
    setConversations(lockedUnitId ? [] : res.conversations);
    setActiveTarget((prev) => {
      if (prev) {
        const stillExists =
          prev.type === 'channel'
            ? effectiveChannels.some((c) => c.id === prev.id)
            : !lockedUnitId && res.conversations.some((cv) => cv.id === prev.id);
        if (stillExists) return prev;
      }
      if (effectiveChannels.length > 0) return { type: 'channel', id: effectiveChannels[0].id };
      if (!lockedUnitId && res.conversations.length > 0) {
        return { type: 'dm', id: res.conversations[0].id };
      }
      return null;
    });
  }, [lockedUnitId]);

  const loadMessages = useCallback(async () => {
    if (!activeTarget) return;
    try {
      if (activeTarget.type === 'channel') {
        const params = new URLSearchParams();
        if (searchQuery.trim()) params.set('q', searchQuery.trim());
        if (pinnedOnly) params.set('pinnedOnly', '1');
        const qs = params.toString() ? `?${params.toString()}` : '';
        const res = await apiRequest<{ messages: ConnectMessage[] }>(
          `/connect/channels/${activeTarget.id}/messages${qs}`,
        );
        setMessages(res.messages);
      } else {
        const res = await apiRequest<{ messages: ConnectMessage[] }>(
          `/connect/conversations/${activeTarget.id}/messages`,
        );
        setMessages(res.messages);
      }
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Mesajlar yüklenemedi.');
    }
  }, [activeTarget, searchQuery, pinnedOnly]);

  const loadThreadReplies = useCallback(async () => {
    if (!threadParent || !threadParent.channelId) return;
    const res = await apiRequest<{ messages: ConnectMessage[] }>(
      `/connect/channels/${threadParent.channelId}/messages?parentMessageId=${threadParent.id}`,
    );
    setThreadReplies(res.messages);
  }, [threadParent]);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages]);

  useEffect(() => {
    if (activeTargetKey) {
      const saved = loadSavedDrafts();
      setDraft(saved[activeTargetKey] || '');
      setSelectedMentionIds([]);
      setMentionAll(false);
      setMentionQuery(null);
    }
  }, [activeTargetKey]);

  useEffect(() => {
    if (threadParent) void loadThreadReplies();
  }, [threadParent, loadThreadReplies]);

  useEffect(() => {
    const sub = defaultRealtimeAdapter.subscribe(async () => {
      await loadBootstrap();
      await loadMessages();
      if (threadParent) await loadThreadReplies();
    }, 6500);
    return () => sub.unsubscribe();
  }, [loadBootstrap, loadMessages, loadThreadReplies, threadParent]);

  const activeChannel =
    activeTarget?.type === 'channel' ? channels.find((c) => c.id === activeTarget.id) : null;
  const activeConversation =
    activeTarget?.type === 'dm' ? conversations.find((c) => c.id === activeTarget.id) : null;

  useEffect(() => {
    if (inlineDrawer === 'manage' && activeChannel) {
      setManagePolicy(activeChannel.postPolicy || 'all_members');
      apiRequest<{ members: any[] }>(`/connect/channels/${activeChannel.id}/members`)
        .then((res) => setChannelMembers(res.members || []))
        .catch(() => setChannelMembers([]));
    }
    if (inlineDrawer === 'broadcast' && isExecutive) {
      apiRequest<{ dispatches: any[] }>('/connect/push-broadcasts')
        .then((res) => setRecentBroadcasts(res.dispatches || []))
        .catch(() => setRecentBroadcasts([]));
    }
  }, [inlineDrawer, activeChannel, isExecutive]);

  const attachRawFile = async (file: File) => {
    try {
      const encoded = await readFileAsBase64(file);
      setPendingFile(encoded);
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Dosya okunamadı.');
    }
  };

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    await attachRawFile(file);
    e.target.value = '';
  }

  function handleDropFile(e: React.DragEvent) {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void attachRawFile(file);
  }

  function handleDraftChange(val: string) {
    setDraft(val);
    if (activeTargetKey) saveDraftForKey(activeTargetKey, val);

    // Detect active @mention token at end of cursor/text
    const match = val.match(/(?:^|\s)@([^\s@]{0,28})$/);
    if (match) {
      setMentionQuery(match[1].toLocaleLowerCase('tr-TR'));
    } else {
      setMentionQuery(null);
    }
  }

  function insertMentionUser(u: UserSummary) {
    const next = draft.replace(/(^|\s)@([^\s@]{0,28})$/, `$1@${u.fullName} `);
    setDraft(next);
    if (activeTargetKey) saveDraftForKey(activeTargetKey, next);
    setSelectedMentionIds((prev) => (prev.includes(u.id) ? prev : [...prev, u.id]));
    setMentionQuery(null);
    textareaRef.current?.focus();
  }

  function insertMentionAll() {
    const next = draft.match(/(^|\s)@([^\s@]{0,28})$/)
      ? draft.replace(/(^|\s)@([^\s@]{0,28})$/, '$1@all ')
      : `${draft}${draft && !draft.endsWith(' ') ? ' ' : ''}@all `;
    setDraft(next);
    if (activeTargetKey) saveDraftForKey(activeTargetKey, next);
    setMentionAll(true);
    setMentionQuery(null);
    textareaRef.current?.focus();
  }

  function wrapFormatting(marker: string) {
    const el = textareaRef.current;
    if (!el) {
      handleDraftChange(`${draft}${marker}metin${marker}`);
      return;
    }
    const start = el.selectionStart ?? draft.length;
    const end = el.selectionEnd ?? draft.length;
    const selected = draft.slice(start, end) || 'metin';
    const next = `${draft.slice(0, start)}${marker}${selected}${marker}${draft.slice(end)}`;
    handleDraftChange(next);
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + marker.length, start + marker.length + selected.length);
    }, 0);
  }

  async function handleSendMessage(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!activeTarget) return;
    if (!draft.trim() && !pendingFile) return;

    try {
      setError(null);
      const lower = draft.toLocaleLowerCase('tr-TR');
      const matchedIds = new Set<number>(selectedMentionIds);
      for (const u of users) {
        if (
          lower.includes(`@${u.fullName.toLocaleLowerCase('tr-TR')}`) ||
          lower.includes(`@${u.fullName.split(' ')[0].toLocaleLowerCase('tr-TR')}`)
        ) {
          matchedIds.add(u.id);
        }
      }
      const hasAllTag = mentionAll || /(?:^|\s)@(all|herkes)(?:\s|$)/i.test(draft);

      const endpoint =
        activeTarget.type === 'channel'
          ? `/connect/channels/${activeTarget.id}/messages`
          : `/connect/conversations/${activeTarget.id}/messages`;

      await apiRequest(endpoint, {
        method: 'POST',
        body: {
          content: draft,
          mentions: Array.from(matchedIds),
          isAllMention: hasAllTag,
          attachment: pendingFile || undefined,
        },
      });
      setDraft('');
      if (activeTargetKey) saveDraftForKey(activeTargetKey, '');
      setSelectedMentionIds([]);
      setMentionAll(false);
      setMentionQuery(null);
      setPendingFile(null);
      setShowEmojiPicker(false);
      await loadMessages();
      await loadBootstrap();
    } catch (err: any) {
      setError(err?.message || 'Mesaj gönderilemedi.');
    }
  }

  async function handleCreateLivePoll(e: React.FormEvent) {
    e.preventDefault();
    if (!activeChannel) return;
    const cleanOptions = pollOptions.map((o) => o.trim()).filter(Boolean);
    if (!pollTitle.trim() || cleanOptions.length < 2) {
      setError('Canlı anket için soru başlığı ve en az 2 seçenek girin.');
      return;
    }
    setError(null);
    try {
      await apiRequest(`/connect/channels/${activeChannel.id}/poll`, {
        method: 'POST',
        body: {
          title: pollTitle.trim(),
          options: cleanOptions,
          isAnonymous: pollAnonymous,
        },
      });
      setPollTitle('');
      setPollOptions(['', '']);
      setPollAnonymous(false);
      setInlineDrawer('none');
      setStatusNotice('Canlı anket kartı kanala paylaşıldı.');
      await loadMessages();
    } catch (err: any) {
      setError(err?.message || 'Anket oluşturulamadı.');
    }
  }

  async function handleVotePoll(surveyId: number, questionId: number, option: string) {
    setError(null);
    try {
      await apiRequest(`/surveys/${surveyId}/respond`, {
        method: 'POST',
        body: {
          answers: [{ questionId, answerValue: option }],
        },
      });
      setStatusNotice(`"${option}" seçeneği için oyunuz kaydedildi.`);
      setTimeout(() => setStatusNotice(null), 3500);
      await loadMessages();
    } catch (err: any) {
      setError(err?.message || 'Oy kaydedilemedi.');
    }
  }

  async function handleSendBroadcast(e: React.FormEvent) {
    e.preventDefault();
    if (!broadcastTitle.trim() || !broadcastBody.trim()) return;
    setError(null);
    try {
      const res = await apiRequest<{ recipientCount?: number }>('/connect/push-broadcast', {
        method: 'POST',
        body: {
          title: broadcastTitle.trim(),
          body: broadcastBody.trim(),
          targetScope:
            broadcastTargetType === 'all'
              ? 'organization'
              : broadcastTargetType === 'role'
                ? 'coordinators'
                : 'unit',
          targetUnitId:
            broadcastTargetType === 'unit' && broadcastTargetUnitId ? Number(broadcastTargetUnitId) : null,
        },
      });
      setBroadcastTitle('');
      setBroadcastBody('');
      setStatusNotice(`Hedefli bildirim yayınlandı (${res.recipientCount ?? 0} üye).`);
      setInlineDrawer('none');
    } catch (err: any) {
      setError(err?.message || 'Hedefli bildirim gönderilemedi.');
    }
  }

  async function handleUpdateChannelPolicy(policy: ChannelPostPolicy) {
    if (!activeChannel) return;
    setError(null);
    try {
      await apiRequest(`/connect/channels/${activeChannel.id}`, {
        method: 'PATCH',
        body: { postPolicy: policy },
      });
      setManagePolicy(policy);
      setStatusNotice('Kanal yazma yetkisi güncellendi.');
      await loadBootstrap();
    } catch (err: any) {
      setError(err?.message || 'Kanal yetkisi güncellenemedi.');
    }
  }

  async function handleAddChannelMember(e: React.FormEvent) {
    e.preventDefault();
    if (!activeChannel || !addMemberUserId) return;
    setError(null);
    try {
      await apiRequest(`/connect/channels/${activeChannel.id}/members`, {
        method: 'POST',
        body: { userId: Number(addMemberUserId) },
      });
      setAddMemberUserId('');
      const res = await apiRequest<{ members: any[] }>(`/connect/channels/${activeChannel.id}/members`);
      setChannelMembers(res.members || []);
      setStatusNotice('Üye kanala eklendi.');
    } catch (err: any) {
      setError(err?.message || 'Üye eklenemedi.');
    }
  }

  async function handleRemoveChannelMember(userId: number) {
    if (!activeChannel) return;
    try {
      await apiRequest(`/connect/channels/${activeChannel.id}/members`, {
        method: 'POST',
        body: { userId, action: 'remove' },
      });
      setChannelMembers((prev) => prev.filter((m) => (m.id ?? m.userId) !== userId));
      setStatusNotice('Üye kanaldan çıkarıldı.');
    } catch (err: any) {
      setError(err?.message || 'Üye çıkarılamadı.');
    }
  }

  async function handleSendThreadReply(e: React.FormEvent) {
    e.preventDefault();
    if (!threadParent || !threadParent.channelId || !threadDraft.trim()) return;
    await apiRequest(`/connect/channels/${threadParent.channelId}/messages`, {
      method: 'POST',
      body: { content: threadDraft, parentMessageId: threadParent.id },
    });
    setThreadDraft('');
    await loadThreadReplies();
    await loadMessages();
  }

  async function handleToggleReaction(msgId: number, emoji: string) {
    await apiRequest(`/connect/messages/${msgId}/reactions`, {
      method: 'POST',
      body: { emoji },
    });
    await loadMessages();
  }

  async function handleTogglePin(msgId: number) {
    try {
      await apiRequest(`/connect/messages/${msgId}/pin`, { method: 'POST' });
      await loadMessages();
    } catch (err: any) {
      setError(err?.message || 'Sabitleme işlemi başarısız.');
    }
  }

  async function handleSaveEdit(msgId: number) {
    if (!editingText.trim()) return;
    await apiRequest(`/connect/messages/${msgId}`, {
      method: 'PATCH',
      body: { content: editingText },
    });
    setEditingMsgId(null);
    setEditingText('');
    await loadMessages();
  }

  async function handleDeleteMessage(msgId: number) {
    await apiRequest(`/connect/messages/${msgId}`, { method: 'DELETE' });
    await loadMessages();
  }

  async function handleConvertMessage(
    msg: ConnectMessage,
    targetType: 'task' | 'calendar' | 'meeting_agenda' | 'resolution' | 'document',
  ) {
    setConvertMenuMsgId(null);
    try {
      const currentChan = channels.find((c) => c.id === msg.channelId);
      const res = await apiRequest<any>(`/connect/messages/${msg.id}/convert`, {
        method: 'POST',
        body: {
          targetType,
          title: msg.content.slice(0, 75),
          unitId: currentChan?.unitId ?? units.find((u) => u.isActive)?.id ?? null,
        },
      });
      const labels: Record<string, string> = {
        task: `Mesaj görev olarak kaydedildi (${res.code || 'Görev'}).`,
        calendar: 'Mesaj kurumsal takvime eklendi.',
        meeting_agenda: 'Mesaj yaklaşan toplantı gündemine eklendi.',
        resolution: `Mesaj Yürütme Kurulu karar taslağına aktarıldı (${res.refCode || 'Karar'}).`,
        document: 'Mesaj belge arşivine kaydedildi.',
      };
      setStatusNotice(labels[targetType] || 'Dönüştürme tamamlandı.');
      setTimeout(() => setStatusNotice(null), 4000);
    } catch (err: any) {
      setError(err?.message || 'Dönüştürme başarısız.');
    }
  }

  async function handleCreateChannel(e: React.FormEvent) {
    e.preventDefault();
    if (!newChannelName.trim()) return;
    try {
      const res = await apiRequest<{ id: number }>('/connect/channels', {
        method: 'POST',
        body: {
          name: newChannelName,
          description: newChannelDesc,
          channelType: newChannelType,
          postPolicy: newChannelPolicy,
        },
      });
      setInlineDrawer('none');
      setNewChannelName('');
      setNewChannelDesc('');
      await loadBootstrap();
      setActiveTarget({ type: 'channel', id: res.id });
      setMobileShowThread(true);
    } catch (err: any) {
      setError(err?.message || 'Kanal oluşturulamadı.');
    }
  }

  async function handleStartDm(e: React.FormEvent) {
    e.preventDefault();
    if (selectedDmUsers.length === 0) return;
    try {
      const res = await apiRequest<{ id: number }>('/connect/conversations', {
        method: 'POST',
        body: {
          participantIds: selectedDmUsers,
          isGroup: selectedDmUsers.length > 1,
          title: dmGroupTitle,
        },
      });
      setInlineDrawer('none');
      setSelectedDmUsers([]);
      setDmGroupTitle('');
      await loadBootstrap();
      setActiveTarget({ type: 'dm', id: res.id });
      setMobileShowThread(true);
    } catch (err: any) {
      setError(err?.message || 'Sohbet başlatılamadı.');
    }
  }

  async function handleEnableWebPush() {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const perm = await Notification.requestPermission();
      setWebPushPerm(perm);
      if (perm === 'granted') {
        setStatusNotice('Tarayıcı masaüstü bildirimleri etkinleştirildi.');
      }
    } catch {
      // ignore unsupported environments
    }
  }

  const orgChannels = channels.filter(
    (c) => c.channelType === 'announcements' || c.channelType === 'organization',
  );
  const unitChannels = channels.filter(
    (c) => c.channelType === 'unit' || c.channelType === 'executive',
  );
  const specialChannels = channels.filter((c) =>
    ['project', 'event', 'ensemble'].includes(c.channelType),
  );

  const policy: ChannelPostPolicy =
    activeChannel?.postPolicy || (activeChannel?.isReadOnlyForMembers ? 'admins_only' : 'all_members');
  const isReadOnlyChannel = Boolean(
    activeChannel &&
      (activeChannel.canPost === false ||
        (activeChannel.canPost === undefined &&
          policy === 'admins_only' &&
          !isExecutive)),
  );

  const mentionCandidates =
    mentionQuery === null
      ? []
      : users
          .filter(
            (u) =>
              u.id !== currentUser.id &&
              (u.fullName.toLocaleLowerCase('tr-TR').includes(mentionQuery) ||
                u.email.toLocaleLowerCase('tr-TR').includes(mentionQuery)),
          )
          .slice(0, 6);

  const containerHeight = lockedUnitId
    ? 'h-[620px]'
    : 'h-[calc(100dvh-7.5rem)] min-h-[440px]';

  function renderChannelBadge(c: ConnectChannel) {
    return (
      <span className="flex items-center gap-1 shrink-0">
        {(c.mentionCount ?? 0) > 0 && (
          <span
            className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-600 text-white cmp-mention-pulse"
            title="Okunmamış @bahsetme"
          >
            @{c.mentionCount}
          </span>
        )}
        {c.unreadCount > 0 && (
          <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#004AC6] text-white">
            {c.unreadCount}
          </span>
        )}
      </span>
    );
  }

  return (
    <div
      className={`${containerHeight} flex border border-[#E8E8E8] dark:border-slate-800 rounded-2xl bg-white dark:bg-[#14171F] overflow-hidden shadow-2xs cmp-enter`}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragOver(false);
      }}
      onDrop={handleDropFile}
    >
      {/* Left Channel Tree Sidebar */}
      {!lockedUnitId && (
        <aside
          className={`${
            mobileShowThread ? 'hidden md:flex' : 'flex'
          } w-full md:w-64 shrink-0 flex-col border-r border-[#E8E8E8] dark:border-slate-800 bg-[#F9F9F9] dark:bg-[#0F131A] overflow-y-auto`}
          aria-label="ÇMP Connect Kanalları"
        >
          {/* Header */}
          <div className="p-4 pb-3 flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#1A1C1C] dark:text-white tracking-tight">
                ÇMP Connect 2.0
              </h2>
              <p className="text-[10px] font-semibold tracking-wider text-[#434655] dark:text-slate-400 uppercase mt-0.5">
                KURUMSAL İÇ İLETİŞİM
              </p>
            </div>
            <div className="flex items-center gap-1">
              {isExecutive && (
                <button
                  type="button"
                  onClick={() => setInlineDrawer((d) => (d === 'broadcast' ? 'none' : 'broadcast'))}
                  className={`w-7 h-7 border rounded-lg flex items-center justify-center transition cursor-pointer ${
                    inlineDrawer === 'broadcast'
                      ? 'bg-[#004AC6] text-white border-[#004AC6]'
                      : 'border-[#E8E8E8] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3]'
                  }`}
                  title="Hedefli Push Bildirim Yayınla"
                  aria-label="Hedefli bildirim yayınla"
                >
                  <Megaphone className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setInlineDrawer((d) => (d === 'channel' ? 'none' : 'channel'))}
                className={`w-7 h-7 border rounded-lg flex items-center justify-center transition cursor-pointer ${
                  inlineDrawer === 'channel'
                    ? 'bg-[#1A1C1C] text-white border-[#1A1C1C]'
                    : 'border-[#E8E8E8] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3]'
                }`}
                title="Yeni Kanal Aç"
                aria-label="Yeni kanal oluştur"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setInlineDrawer((d) => (d === 'dm' ? 'none' : 'dm'))}
                className={`w-7 h-7 border rounded-lg flex items-center justify-center transition cursor-pointer ${
                  inlineDrawer === 'dm'
                    ? 'bg-[#1A1C1C] text-white border-[#1A1C1C]'
                    : 'border-[#E8E8E8] dark:border-slate-700 bg-white dark:bg-slate-900 text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3]'
                }`}
                title="Doğrudan Mesaj Başlat"
                aria-label="Yeni direkt mesaj"
              >
                <MessageSquare className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Inline New Channel Drawer */}
          {inlineDrawer === 'channel' && (
            <form
              onSubmit={handleCreateChannel}
              className="mx-2.5 mb-3 p-3 rounded-xl bg-white dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-800 space-y-2"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-[#1A1C1C] dark:text-white">
                <span>Yeni Kanal</span>
                <button type="button" onClick={() => setInlineDrawer('none')} className="cursor-pointer">
                  <X className="w-3.5 h-3.5 text-[#434655]" />
                </button>
              </div>
              <input
                type="text"
                required
                value={newChannelName}
                onChange={(e) => setNewChannelName(e.target.value)}
                placeholder="kanal-adi"
                className="w-full px-2.5 py-1.5 text-xs bg-[#F9F9F9] dark:bg-slate-950 border border-[#E8E8E8] dark:border-slate-700 rounded-lg text-[#1A1C1C] dark:text-slate-100"
              />
              <select
                value={newChannelType}
                onChange={(e) => setNewChannelType(e.target.value as any)}
                className="w-full px-2.5 py-1.5 text-xs bg-[#F9F9F9] dark:bg-slate-950 border border-[#E8E8E8] dark:border-slate-700 rounded-lg text-[#1A1C1C] dark:text-slate-100"
              >
                <option value="project">Proje Kanalı</option>
                <option value="event">Etkinlik Kanalı</option>
                <option value="organization">Genel Kurumsal Kanal</option>
              </select>
              <select
                value={newChannelPolicy}
                onChange={(e) => setNewChannelPolicy(e.target.value as ChannelPostPolicy)}
                className="w-full px-2.5 py-1.5 text-xs bg-[#F9F9F9] dark:bg-slate-950 border border-[#E8E8E8] dark:border-slate-700 rounded-lg text-[#1A1C1C] dark:text-slate-100"
              >
                {Object.entries(POST_POLICY_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={newChannelDesc}
                onChange={(e) => setNewChannelDesc(e.target.value)}
                placeholder="Kanal açıklaması..."
                className="w-full px-2.5 py-1.5 text-xs bg-[#F9F9F9] dark:bg-slate-950 border border-[#E8E8E8] dark:border-slate-700 rounded-lg text-[#1A1C1C] dark:text-slate-100"
              />
              <button
                type="submit"
                className="w-full py-1.5 rounded-lg bg-[#004AC6] text-white text-xs font-semibold hover:bg-[#003EA6] transition cursor-pointer"
              >
                Oluştur
              </button>
            </form>
          )}

          {/* Inline New DM / Group Drawer */}
          {inlineDrawer === 'dm' && (
            <form
              onSubmit={handleStartDm}
              className="mx-2.5 mb-3 p-3 rounded-xl bg-white dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-800 space-y-2"
            >
              <div className="flex items-center justify-between text-xs font-semibold text-[#1A1C1C] dark:text-white">
                <span>Özel / Grup Sohbet</span>
                <button type="button" onClick={() => setInlineDrawer('none')} className="cursor-pointer">
                  <X className="w-3.5 h-3.5 text-[#434655]" />
                </button>
              </div>
              <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                {users
                  .filter((u) => u.id !== currentUser.id)
                  .map((u) => {
                    const checked = selectedDmUsers.includes(u.id);
                    return (
                      <label key={u.id} className="flex items-center gap-2 text-xs py-0.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedDmUsers((prev) =>
                              checked ? prev.filter((id) => id !== u.id) : [...prev, u.id],
                            )
                          }
                          className="rounded text-[#004AC6]"
                        />
                        <span className="truncate text-[#1A1C1C] dark:text-slate-200">{u.fullName}</span>
                      </label>
                    );
                  })}
              </div>
              {selectedDmUsers.length > 1 && (
                <input
                  type="text"
                  value={dmGroupTitle}
                  onChange={(e) => setDmGroupTitle(e.target.value)}
                  placeholder="Grup sohbeti başlığı"
                  className="w-full px-2.5 py-1.5 text-xs bg-[#F9F9F9] dark:bg-slate-950 border border-[#E8E8E8] dark:border-slate-700 rounded-lg text-[#1A1C1C] dark:text-slate-100"
                />
              )}
              <button
                type="submit"
                disabled={selectedDmUsers.length === 0}
                className="w-full py-1.5 rounded-lg bg-[#004AC6] text-white text-xs font-semibold hover:bg-[#003EA6] disabled:opacity-50 transition cursor-pointer"
              >
                Sohbeti Başlat
              </button>
            </form>
          )}

          {/* Inline Executive Push Broadcast Drawer */}
          {inlineDrawer === 'broadcast' && isExecutive && (
            <form
              onSubmit={handleSendBroadcast}
              className="mx-2.5 mb-3 p-3 rounded-xl bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-900 space-y-2 text-xs"
            >
              <div className="flex items-center justify-between font-bold text-[#1A1C1C] dark:text-white">
                <span>Hedefli Push Bildirim</span>
                <button type="button" onClick={() => setInlineDrawer('none')} className="cursor-pointer">
                  <X className="w-3.5 h-3.5 text-[#434655]" />
                </button>
              </div>
              <select
                value={broadcastTargetType}
                onChange={(e) => setBroadcastTargetType(e.target.value as any)}
                className="w-full px-2.5 py-1.5 bg-[#F9F9F9] dark:bg-slate-950 border border-[#E8E8E8] dark:border-slate-700 rounded-lg text-[#1A1C1C] dark:text-slate-100"
              >
                <option value="all">Hedef: Tüm Aktif Üyeler</option>
                <option value="unit">Hedef: Belirli Birim</option>
                <option value="role">Hedef: Belirli Rol</option>
              </select>
              {broadcastTargetType === 'unit' && (
                <select
                  required
                  value={broadcastTargetUnitId}
                  onChange={(e) => setBroadcastTargetUnitId(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-[#F9F9F9] dark:bg-slate-950 border border-[#E8E8E8] dark:border-slate-700 rounded-lg text-[#1A1C1C] dark:text-slate-100"
                >
                  <option value="">Birim seçin...</option>
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              )}
              {broadcastTargetType === 'role' && (
                <select
                  value={broadcastTargetRole}
                  onChange={(e) => setBroadcastTargetRole(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-[#F9F9F9] dark:bg-slate-950 border border-[#E8E8E8] dark:border-slate-700 rounded-lg text-[#1A1C1C] dark:text-slate-100"
                >
                  <option value="unit_coordinator">Birim Koordinatörleri</option>
                  <option value="unit_responsible">Birim Sorumluları</option>
                  <option value="ensemble_musician">Ensemble Üyeleri</option>
                  <option value="member">Genel Üyeler</option>
                </select>
              )}
              <select
                value={broadcastPriority}
                onChange={(e) => setBroadcastPriority(e.target.value as any)}
                className="w-full px-2.5 py-1.5 bg-[#F9F9F9] dark:bg-slate-950 border border-[#E8E8E8] dark:border-slate-700 rounded-lg text-[#1A1C1C] dark:text-slate-100"
              >
                <option value="normal">Öncelik: Normal</option>
                <option value="high">Öncelik: Yüksek</option>
                <option value="urgent">Öncelik: Acil Çağrı</option>
              </select>
              <input
                type="text"
                required
                value={broadcastTitle}
                onChange={(e) => setBroadcastTitle(e.target.value)}
                placeholder="Bildirim başlığı"
                className="w-full px-2.5 py-1.5 bg-[#F9F9F9] dark:bg-slate-950 border border-[#E8E8E8] dark:border-slate-700 rounded-lg text-[#1A1C1C] dark:text-slate-100"
              />
              <textarea
                rows={2}
                required
                value={broadcastBody}
                onChange={(e) => setBroadcastBody(e.target.value)}
                placeholder="Kısa bildirim metni..."
                className="w-full px-2.5 py-1.5 bg-[#F9F9F9] dark:bg-slate-950 border border-[#E8E8E8] dark:border-slate-700 rounded-lg text-[#1A1C1C] dark:text-slate-100"
              />
              <button
                type="submit"
                className="w-full py-1.5 rounded-lg bg-[#004AC6] text-white font-semibold hover:bg-[#003EA6] cursor-pointer"
              >
                Bildirimi Yayınla
              </button>
              {recentBroadcasts.length > 0 && (
                <div className="pt-2 border-t border-[#E8E8E8] dark:border-slate-800 space-y-1 text-[11px] text-[#434655] dark:text-slate-400">
                  <p className="font-semibold">Son Yayınlar:</p>
                  {recentBroadcasts.slice(0, 2).map((b: any) => (
                    <p key={b.id} className="truncate">
                      • {b.title} ({b.deliveredCount ?? 0} kişi)
                    </p>
                  ))}
                </div>
              )}
            </form>
          )}

          {/* Channel Tree Groups */}
          <div className="px-2 space-y-4 pb-6 text-xs font-medium flex-1">
            <div>
              <div className="px-2.5 py-1 text-[11px] font-semibold text-[#434655]/75 dark:text-slate-400 tracking-wider uppercase">
                GENEL KANALLAR
              </div>
              <div className="space-y-0.5 mt-1">
                {orgChannels.map((c) => {
                  const selected = activeTarget?.type === 'channel' && activeTarget.id === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setActiveTarget({ type: 'channel', id: c.id });
                        setThreadParent(null);
                        setMobileShowThread(true);
                      }}
                      className={`w-full flex items-center justify-between gap-1 px-2.5 py-1.5 rounded-lg text-left transition cursor-pointer ${
                        selected
                          ? 'bg-[#1A1C1C] dark:bg-white text-white dark:text-[#1A1C1C] font-semibold shadow-xs'
                          : 'text-[#434655] dark:text-slate-300 hover:text-[#1A1C1C] hover:bg-[#F3F3F3] dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <Hash className="w-3.5 h-3.5 shrink-0 opacity-70" />
                        <span className="truncate">{c.name.replace(/^#/, '')}</span>
                      </span>
                      {renderChannelBadge(c)}
                    </button>
                  );
                })}
              </div>
            </div>

            {unitChannels.length > 0 && (
              <div>
                <div className="px-2.5 py-1 text-[11px] font-semibold text-[#434655]/75 dark:text-slate-400 tracking-wider uppercase">
                  BİRİM & YÜRÜTME KANALLARI
                </div>
                <div className="space-y-0.5 mt-1">
                  {unitChannels.map((c) => {
                    const selected = activeTarget?.type === 'channel' && activeTarget.id === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setActiveTarget({ type: 'channel', id: c.id });
                          setThreadParent(null);
                          setMobileShowThread(true);
                        }}
                        className={`w-full flex items-center justify-between gap-1 px-2.5 py-1.5 rounded-lg text-left transition cursor-pointer ${
                          selected
                            ? 'bg-[#1A1C1C] dark:bg-white text-white dark:text-[#1A1C1C] font-semibold shadow-xs'
                            : 'text-[#434655] dark:text-slate-300 hover:text-[#1A1C1C] hover:bg-[#F3F3F3] dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <span className="flex items-center gap-2 truncate">
                          <Lock className="w-3.5 h-3.5 shrink-0 opacity-70" />
                          <span className="truncate">{c.name.replace(/^#/, '')}</span>
                        </span>
                        {renderChannelBadge(c)}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {specialChannels.length > 0 && (
              <div>
                <div className="px-2.5 py-1 text-[11px] font-semibold text-[#434655]/75 dark:text-slate-400 tracking-wider uppercase">
                  ENSEMBLE & PROJE KANALLARI
                </div>
                <div className="space-y-0.5 mt-1">
                  {specialChannels.map((c) => {
                    const selected = activeTarget?.type === 'channel' && activeTarget.id === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setActiveTarget({ type: 'channel', id: c.id });
                          setThreadParent(null);
                          setMobileShowThread(true);
                        }}
                        className={`w-full flex items-center justify-between gap-1 px-2.5 py-1.5 rounded-lg text-left transition cursor-pointer ${
                          selected
                            ? 'bg-[#1A1C1C] dark:bg-white text-white dark:text-[#1A1C1C] font-semibold shadow-xs'
                            : 'text-[#434655] dark:text-slate-300 hover:text-[#1A1C1C] hover:bg-[#F3F3F3] dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <span className="flex items-center gap-2 truncate">
                          <Lock className="w-3.5 h-3.5 shrink-0 opacity-70" />
                          <span className="truncate">{c.name.replace(/^#/, '')}</span>
                        </span>
                        {renderChannelBadge(c)}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <div className="px-2.5 py-1 flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#434655]/75 dark:text-slate-400 tracking-wider uppercase">
                  DİREKT & GRUP
                </span>
                <button
                  type="button"
                  onClick={() => setInlineDrawer('dm')}
                  className="text-[11px] font-semibold text-[#004AC6] hover:underline cursor-pointer"
                >
                  + Yeni
                </button>
              </div>
              {conversations.length === 0 ? (
                <p className="px-2.5 py-1 text-[11px] text-[#434655]/70 dark:text-slate-500">
                  Henüz özel sohbet yok.
                </p>
              ) : (
                <div className="space-y-0.5 mt-1">
                  {conversations.map((cv) => {
                    const selected = activeTarget?.type === 'dm' && activeTarget.id === cv.id;
                    return (
                      <button
                        key={cv.id}
                        type="button"
                        onClick={() => {
                          setActiveTarget({ type: 'dm', id: cv.id });
                          setThreadParent(null);
                          setMobileShowThread(true);
                        }}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left transition cursor-pointer ${
                          selected
                            ? 'bg-[#1A1C1C] dark:bg-white text-white dark:text-[#1A1C1C] font-semibold shadow-xs'
                            : 'text-[#434655] dark:text-slate-300 hover:text-[#1A1C1C] hover:bg-[#F3F3F3] dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <span className="flex items-center gap-2 truncate">
                          {cv.isGroup ? (
                            <Users className="w-3.5 h-3.5 shrink-0 opacity-70" />
                          ) : (
                            <Lock className="w-3.5 h-3.5 shrink-0 opacity-70" />
                          )}
                          <span className="truncate">{cv.title}</span>
                        </span>
                        {cv.unreadCount > 0 && (
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#004AC6] text-white">
                            {cv.unreadCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </aside>
      )}

      {/* Main Conversation Pane */}
      <section
        className={`${
          mobileShowThread || lockedUnitId ? 'flex' : 'hidden md:flex'
        } flex-1 min-w-0 flex-col bg-white dark:bg-[#14171F] relative`}
      >
        {isDragOver && (
          <div className="absolute inset-0 z-30 bg-[#004AC6]/10 backdrop-blur-[1px] border-2 border-dashed border-[#004AC6] flex flex-col items-center justify-center pointer-events-none">
            <UploadCloud className="w-10 h-10 text-[#004AC6] mb-2" />
            <p className="text-sm font-semibold text-[#1A1C1C] dark:text-white">
              Dosyayı bu kanala eklemek için bırakın
            </p>
          </div>
        )}

        {/* Channel Sub-Header */}
        <header className="min-h-14 px-4 sm:px-5 py-2.5 border-b border-[#E8E8E8] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-[#14171F] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {!lockedUnitId && (
              <button
                type="button"
                onClick={() => setMobileShowThread(false)}
                className="md:hidden p-1 text-[#434655] cursor-pointer"
                aria-label="Kanallara dön"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base font-bold text-[#1A1C1C] dark:text-white tracking-tight truncate">
                  {activeChannel
                    ? activeChannel.name.startsWith('#')
                      ? activeChannel.name
                      : `#${activeChannel.name}`
                    : activeConversation?.title || 'Kanal Seçin'}
                </h1>
                <span
                  className="hidden sm:inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900"
                  title="Mesajlar veritabanında AES-256-GCM ile şifrelenerek saklanır"
                >
                  <ShieldCheck className="w-3 h-3" />
                  AES-256-GCM
                </span>
              </div>
              <p className="text-xs text-[#434655] dark:text-slate-400 truncate mt-0.5">
                {activeChannel?.description ||
                  (activeConversation
                    ? `Özel Katılımcılar: ${activeConversation.participants.map((p) => p.fullName).join(', ')}`
                    : '')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {activeChannel && (
              <>
                <div className="relative w-36 sm:w-48">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Kanalda ara..."
                    className="w-full text-xs pl-8 pr-3 py-1.5 bg-white dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-lg text-[#1A1C1C] dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-[#2563EB]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setPinnedOnly((p) => !p)}
                  className={`inline-flex items-center gap-1 border px-2.5 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap cursor-pointer ${
                    pinnedOnly
                      ? 'bg-[#1A1C1C] text-white border-[#1A1C1C]'
                      : 'border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-slate-200 hover:bg-[#F3F3F3] dark:hover:bg-slate-800'
                  }`}
                  title="Sabitlenmiş mesajlar"
                >
                  <Pin className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Sabit</span>
                </button>
                {!isReadOnlyChannel && (
                  <button
                    type="button"
                    onClick={() => setInlineDrawer((d) => (d === 'poll' ? 'none' : 'poll'))}
                    className={`inline-flex items-center gap-1 border px-2.5 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap cursor-pointer ${
                      inlineDrawer === 'poll'
                        ? 'bg-[#004AC6] text-white border-[#004AC6]'
                        : 'border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-slate-200 hover:bg-[#F3F3F3] dark:hover:bg-slate-800'
                    }`}
                    title="Canlı anket kartı başlat"
                  >
                    <BarChart3 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Anket</span>
                  </button>
                )}
                {canMentionAll && (
                  <button
                    type="button"
                    onClick={() => setInlineDrawer((d) => (d === 'manage' ? 'none' : 'manage'))}
                    className={`inline-flex items-center gap-1 border px-2.5 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap cursor-pointer ${
                      inlineDrawer === 'manage'
                        ? 'bg-[#1A1C1C] text-white border-[#1A1C1C]'
                        : 'border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-slate-200 hover:bg-[#F3F3F3] dark:hover:bg-slate-800'
                    }`}
                    title="Kanal izinleri ve üyeleri"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    <span className="hidden lg:inline">Yönet</span>
                  </button>
                )}
              </>
            )}
            {webPushPerm === 'default' && (
              <button
                type="button"
                onClick={() => void handleEnableWebPush()}
                className="inline-flex items-center gap-1 border border-[#E8E8E8] dark:border-slate-700 px-2.5 py-1.5 rounded-lg text-xs text-[#434655] dark:text-slate-300 hover:bg-[#F3F3F3] dark:hover:bg-slate-800 cursor-pointer"
                title="Masaüstü bildirim izni ver"
              >
                <Bell className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </header>

        {/* Inline Live Poll Composer Drawer */}
        {inlineDrawer === 'poll' && activeChannel && (
          <form
            onSubmit={handleCreateLivePoll}
            className="p-4 border-b border-[#E8E8E8] dark:border-slate-800 bg-[#F9F9F9] dark:bg-slate-900/70 space-y-2.5 text-xs shrink-0"
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-[#1A1C1C] dark:text-white flex items-center gap-1.5">
                <BarChart3 className="w-4 h-4 text-[#004AC6]" /> Kanal İçi Canlı Anket Oluştur
              </span>
              <button type="button" onClick={() => setInlineDrawer('none')} className="cursor-pointer">
                <X className="w-4 h-4 text-[#434655]" />
              </button>
            </div>
            <input
              type="text"
              required
              value={pollTitle}
              onChange={(e) => setPollTitle(e.target.value)}
              placeholder="Anket sorusu (Örn: Cuma günkü prova hangi saatte yapılsın?)"
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-950 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-slate-100"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {pollOptions.map((opt, idx) => (
                <div key={idx} className="flex gap-1.5">
                  <input
                    type="text"
                    required={idx < 2}
                    value={opt}
                    onChange={(e) =>
                      setPollOptions((prev) => prev.map((x, i) => (i === idx ? e.target.value : x)))
                    }
                    placeholder={`Seçenek ${idx + 1}`}
                    className="flex-1 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-950 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-slate-100"
                  />
                  {pollOptions.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setPollOptions((prev) => prev.filter((_, i) => i !== idx))}
                      className="px-2 text-rose-600 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                {pollOptions.length < 6 && (
                  <button
                    type="button"
                    onClick={() => setPollOptions((prev) => [...prev, ''])}
                    className="text-[#004AC6] dark:text-blue-400 font-semibold hover:underline cursor-pointer"
                  >
                    + Seçenek Ekle
                  </button>
                )}
                <label className="inline-flex items-center gap-1.5 text-[#434655] dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pollAnonymous}
                    onChange={(e) => setPollAnonymous(e.target.checked)}
                  />
                  Anonim oylama
                </label>
              </div>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-xl bg-[#004AC6] text-white font-semibold hover:bg-[#003EA6] cursor-pointer"
              >
                Anketi Paylaş
              </button>
            </div>
          </form>
        )}

        {/* Inline Channel Management Drawer */}
        {inlineDrawer === 'manage' && activeChannel && canMentionAll && (
          <div className="p-4 border-b border-[#E8E8E8] dark:border-slate-800 bg-[#F9F9F9] dark:bg-slate-900/70 space-y-3 text-xs shrink-0">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[#1A1C1C] dark:text-white flex items-center gap-1.5">
                <Settings className="w-4 h-4 text-[#004AC6]" /> Kanal Politikası ve Üyeleri
              </span>
              <button type="button" onClick={() => setInlineDrawer('none')} className="cursor-pointer">
                <X className="w-4 h-4 text-[#434655]" />
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#434655] dark:text-slate-400 mb-1">
                  Yazma Yetkisi Politikası
                </label>
                <select
                  value={managePolicy}
                  onChange={(e) => void handleUpdateChannelPolicy(e.target.value as ChannelPostPolicy)}
                  className="w-full px-3 py-1.5 rounded-xl bg-white dark:bg-slate-950 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-slate-100"
                >
                  {Object.entries(POST_POLICY_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
              <form onSubmit={handleAddChannelMember} className="flex items-end gap-2">
                <div className="flex-1">
                  <label className="block text-[11px] font-semibold text-[#434655] dark:text-slate-400 mb-1">
                    Kanala Üye Ekle
                  </label>
                  <select
                    value={addMemberUserId}
                    onChange={(e) => setAddMemberUserId(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-xl bg-white dark:bg-slate-950 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-slate-100"
                  >
                    <option value="">Üye seçin...</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.fullName}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-xl bg-[#004AC6] text-white font-semibold cursor-pointer"
                >
                  Ekle
                </button>
              </form>
            </div>
            {channelMembers.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {channelMembers.map((cm: any) => {
                  const memberId = cm.id ?? cm.userId;
                  return (
                    <span
                      key={memberId}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-950 border border-[#E8E8E8] dark:border-slate-700 text-[#1A1C1C] dark:text-slate-200"
                    >
                      <span>{cm.fullName}</span>
                      {memberId !== currentUser.id && (
                        <button
                          type="button"
                          onClick={() => void handleRemoveChannelMember(memberId)}
                          className="text-rose-600 hover:text-rose-800 cursor-pointer"
                          title="Kanaldan çıkar"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {statusNotice && (
          <div className="px-5 py-2 text-xs bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-b border-emerald-200 dark:border-emerald-900 shrink-0">
            {statusNotice}
          </div>
        )}
        {error && (
          <div className="px-5 py-2 text-xs bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-b border-rose-200 dark:border-rose-900 shrink-0">
            {error}
          </div>
        )}

        {/* Messages Stream */}
        <div
          className={`flex-1 overflow-y-auto px-4 sm:px-5 py-4 ${
            messages.length === 0 ? 'flex flex-col justify-center items-center' : 'space-y-3'
          }`}
        >
          {messages.length === 0 ? (
            <div className="text-center max-w-md px-4 py-8">
              <p className="text-sm text-[#434655] dark:text-slate-400 leading-relaxed">
                Bu konuşmada henüz mesaj bulunmuyor. İlk mesajı aşağıdan yazabilirsiniz.
              </p>
            </div>
          ) : (
            messages.map((m) => {
              const isMentionedMe =
                m.mentions.includes(currentUser.id) || Boolean(m.isAllMention);
              return (
                <article
                  key={m.id}
                  className={`group p-3.5 rounded-2xl border transition-colors cmp-msg-enter ${
                    m.isPinned
                      ? 'border-[#2563EB]/30 bg-blue-50/50 dark:bg-blue-950/20'
                      : isMentionedMe
                        ? 'border-amber-300/70 bg-amber-50/40 dark:bg-amber-950/15 dark:border-amber-800/50'
                        : 'border-transparent hover:border-[#E8E8E8] dark:hover:border-slate-800 hover:bg-[#F9F9F9] dark:hover:bg-slate-900/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-[#1A1C1C] dark:text-white">
                        {m.authorName}
                      </span>
                      {m.authorGlobalRole && (
                        <RoleBadge globalRole={m.authorGlobalRole} size="sm" />
                      )}
                      <span className="font-mono text-[10px] text-slate-400">
                        {formatIstanbulDate(m.createdAt, true)}
                      </span>
                      {m.isEdited && <span className="text-[10px] text-slate-400">(düzenlendi)</span>}
                      {m.isAllMention && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300">
                          @all
                        </span>
                      )}
                      {m.isPinned && (
                        <span className="text-[10px] font-semibold text-[#004AC6] dark:text-blue-400">
                          Sabitlendi
                        </span>
                      )}
                    </div>

                    {!m.isDeleted && (
                      <div className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity relative">
                        {activeChannel && (
                          <>
                            <button
                              type="button"
                              onClick={() => setThreadParent(m)}
                              className="p-1 text-[#434655] hover:text-[#1A1C1C] dark:hover:text-white rounded cursor-pointer"
                              title="Yanıt dizisi"
                            >
                              <CornerDownRight className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleTogglePin(m.id)}
                              className="p-1 text-[#434655] hover:text-[#004AC6] rounded cursor-pointer"
                              title="Sabitle / Kaldır"
                            >
                              <Pin className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setConvertMenuMsgId(convertMenuMsgId === m.id ? null : m.id)}
                          className="p-1 text-[#434655] hover:text-emerald-600 rounded cursor-pointer"
                          title="Mesajı aksiyona dönüştür (Görev / Takvim / Gündem / Karar / Belge)"
                        >
                          <CheckSquare className="w-3.5 h-3.5" />
                        </button>
                        {convertMenuMsgId === m.id && (
                          <div className="absolute right-0 top-7 z-20 w-48 rounded-xl bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-700 shadow-lg py-1 text-xs cmp-dropdown">
                            <button
                              type="button"
                              onClick={() => void handleConvertMessage(m, 'task')}
                              className="w-full px-3 py-1.5 text-left hover:bg-[#F3F3F3] dark:hover:bg-slate-800 flex items-center gap-2 text-[#1A1C1C] dark:text-slate-200 cursor-pointer"
                            >
                              <CheckSquare className="w-3.5 h-3.5 text-emerald-600" /> Göreve Dönüştür
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleConvertMessage(m, 'calendar')}
                              className="w-full px-3 py-1.5 text-left hover:bg-[#F3F3F3] dark:hover:bg-slate-800 flex items-center gap-2 text-[#1A1C1C] dark:text-slate-200 cursor-pointer"
                            >
                              <Calendar className="w-3.5 h-3.5 text-[#004AC6]" /> Takvime Ekle
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleConvertMessage(m, 'meeting_agenda')}
                              className="w-full px-3 py-1.5 text-left hover:bg-[#F3F3F3] dark:hover:bg-slate-800 flex items-center gap-2 text-[#1A1C1C] dark:text-slate-200 cursor-pointer"
                            >
                              <ClipboardList className="w-3.5 h-3.5 text-indigo-600" /> Toplantı Gündemine Ekle
                            </button>
                            {isExecutive && (
                              <button
                                type="button"
                                onClick={() => void handleConvertMessage(m, 'resolution')}
                                className="w-full px-3 py-1.5 text-left hover:bg-[#F3F3F3] dark:hover:bg-slate-800 flex items-center gap-2 text-[#1A1C1C] dark:text-slate-200 cursor-pointer"
                              >
                                <Scale className="w-3.5 h-3.5 text-amber-600" /> Karar Taslağı Oluştur
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleConvertMessage(m, 'document')}
                              className="w-full px-3 py-1.5 text-left hover:bg-[#F3F3F3] dark:hover:bg-slate-800 flex items-center gap-2 text-[#1A1C1C] dark:text-slate-200 cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5 text-slate-600" /> Belge Arşivine Kaydet
                            </button>
                          </div>
                        )}
                        {m.authorId === currentUser.id && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMsgId(m.id);
                                setEditingText(m.content);
                              }}
                              className="p-1 text-[#434655] hover:text-[#1A1C1C] dark:hover:text-white rounded cursor-pointer"
                              title="Düzenle"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteMessage(m.id)}
                              className="p-1 text-[#434655] hover:text-rose-600 rounded cursor-pointer"
                              title="Sil"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  {editingMsgId === m.id ? (
                    <div className="mt-2 flex gap-2">
                      <input
                        type="text"
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        className="flex-1 px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-lg text-[#1A1C1C] dark:text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() => void handleSaveEdit(m.id)}
                        className="px-3 py-1 text-xs rounded-lg bg-[#004AC6] text-white cursor-pointer"
                      >
                        Kaydet
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingMsgId(null)}
                        className="px-2 py-1 text-xs text-[#434655] cursor-pointer"
                      >
                        İptal
                      </button>
                    </div>
                  ) : (
                    <p
                      className={`mt-1 text-sm whitespace-pre-wrap leading-relaxed ${
                        m.isDeleted ? 'italic text-slate-400' : 'text-[#1A1C1C] dark:text-slate-100'
                      }`}
                    >
                      {m.content}
                    </p>
                  )}

                  {/* LIVE INTERACTIVE POLL CARD */}
                  {m.linkedPoll && !m.isDeleted && (
                    <div className="mt-3 p-4 rounded-xl bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-700 space-y-3 max-w-lg">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#004AC6] dark:text-blue-400">
                          <BarChart3 className="w-4 h-4" /> Canlı Anket
                        </span>
                        <span className="font-mono text-[11px] text-[#434655] dark:text-slate-400 tabular-nums">
                          {m.linkedPoll.responseCount} oy · {m.linkedPoll.status === 'active' ? 'Açık' : 'Kapalı'}
                        </span>
                      </div>
                      <h4 className="text-sm font-bold text-[#1A1C1C] dark:text-white">
                        {m.linkedPoll.title}
                      </h4>
                      {m.linkedPoll.questions.map((q) => {
                        const totalQVotes = Object.values(q.counts).reduce((a, b) => a + b, 0);
                        return (
                          <div key={q.id} className="space-y-2">
                            {q.options.map((opt) => {
                              const count = q.counts[opt] || 0;
                              const pct = totalQVotes > 0 ? Math.round((count / totalQVotes) * 100) : 0;
                              return (
                                <button
                                  key={opt}
                                  type="button"
                                  disabled={m.linkedPoll?.status !== 'active' || m.linkedPoll?.hasResponded}
                                  onClick={() => void handleVotePoll(m.linkedPoll!.id, q.id, opt)}
                                  className="w-full text-left p-2.5 rounded-xl border border-[#E8E8E8] dark:border-slate-700 hover:border-[#004AC6] disabled:cursor-default transition relative overflow-hidden cursor-pointer"
                                >
                                  <div
                                    className="absolute inset-y-0 left-0 bg-blue-500/12 dark:bg-blue-400/20 cmp-poll-bar"
                                    style={{ width: `${pct}%` }}
                                  />
                                  <div className="relative flex items-center justify-between gap-2 text-xs">
                                    <span className="font-medium text-[#1A1C1C] dark:text-slate-100">
                                      {opt}
                                    </span>
                                    <span className="font-mono text-[11px] text-[#434655] dark:text-slate-300 tabular-nums">
                                      {count} ({pct}%)
                                    </span>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        );
                      })}
                      {m.linkedPoll.hasResponded && (
                        <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                          ✓ Bu ankete oy verdiniz.
                        </p>
                      )}
                    </div>
                  )}

                  {/* SAFE LINK PREVIEW CARD */}
                  {m.linkPreview && !m.isDeleted && (
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <a
                        href={m.linkPreview.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 hover:border-[#004AC6] text-xs transition max-w-sm"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-[#004AC6] shrink-0" />
                        <div className="min-w-0">
                          <p className="font-semibold text-[#1A1C1C] dark:text-white truncate">
                            {m.linkPreview.label || m.linkPreview.host}
                          </p>
                          <p className="font-mono text-[10px] text-[#434655] dark:text-slate-400 truncate">
                            {m.linkPreview.host}
                          </p>
                        </div>
                      </a>
                    </div>
                  )}

                  {m.attachments.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {m.attachments.map((att) => (
                        <button
                          key={att.id}
                          type="button"
                          onClick={() =>
                            void downloadAuthenticatedFile(
                              `/connect/attachments/${att.id}/download`,
                              att.fileName,
                            )
                          }
                          className="px-2.5 py-1.5 rounded-lg border border-[#E8E8E8] dark:border-slate-700 bg-[#F9F9F9] dark:bg-slate-900 text-xs flex items-center gap-1.5 hover:border-[#004AC6] cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5 text-[#004AC6]" />
                          <span>{att.fileName}</span>
                          <span className="font-mono text-[10px] text-slate-400">
                            {formatFileSize(att.fileSize)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {!m.isDeleted && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {m.reactions.map((r) => (
                        <button
                          key={r.emoji}
                          type="button"
                          onClick={() => void handleToggleReaction(m.id, r.emoji)}
                          className={`px-2 py-0.5 rounded-md border text-xs flex items-center gap-1 cursor-pointer ${
                            r.userIds.includes(currentUser.id)
                              ? 'border-[#004AC6] bg-blue-50 dark:bg-blue-950/40'
                              : 'border-[#E8E8E8] dark:border-slate-700'
                          }`}
                        >
                          <span>{r.emoji}</span>
                          <span className="font-mono text-[10px]">{r.count}</span>
                        </button>
                      ))}
                      <div className="flex items-center gap-0.5 opacity-60 hover:opacity-100">
                        {QUICK_REACTIONS.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => void handleToggleReaction(m.id, emoji)}
                            className="px-1.5 py-0.5 text-[11px] hover:bg-[#F3F3F3] dark:hover:bg-slate-800 rounded cursor-pointer"
                            title={`Tepki: ${emoji}`}
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                      {m.replyCount > 0 && activeChannel && (
                        <button
                          type="button"
                          onClick={() => setThreadParent(m)}
                          className="ml-2 text-xs text-[#004AC6] dark:text-blue-400 hover:underline font-medium cursor-pointer"
                        >
                          {m.replyCount} yanıtı gör
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>

        {/* Bottom Rich Composer with True @mention Autocomplete */}
        <form
          onSubmit={handleSendMessage}
          className="p-3.5 sm:p-4 bg-white dark:bg-[#14171F] border-t border-[#E8E8E8] dark:border-slate-800 shrink-0 relative"
        >
          {/* @mention autocomplete dropdown */}
          {mentionQuery !== null && (mentionCandidates.length > 0 || canMentionAll) && (
            <div className="mb-2 rounded-xl bg-white dark:bg-[#161B22] border border-[#E8E8E8] dark:border-slate-700 shadow-lg p-1.5 max-h-48 overflow-y-auto cmp-dropdown">
              <p className="px-2 py-1 text-[10px] font-mono uppercase text-[#434655] dark:text-slate-400">
                Kişi veya Kanal Etiketle
              </p>
              {canMentionAll && (!mentionQuery || 'all'.startsWith(mentionQuery) || 'herkes'.startsWith(mentionQuery)) && (
                <button
                  type="button"
                  onClick={insertMentionAll}
                  className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs hover:bg-amber-50 dark:hover:bg-amber-950/40 flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="font-bold text-amber-800 dark:text-amber-300">@all</span>
                  <span className="text-[11px] text-[#434655] dark:text-slate-400">
                    Tüm kanal üyelerine bildirim gönder
                  </span>
                </button>
              )}
              {mentionCandidates.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => insertMentionUser(u)}
                  className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs hover:bg-[#F3F3F3] dark:hover:bg-slate-800 flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="font-semibold text-[#1A1C1C] dark:text-white truncate">
                    @{u.fullName}
                  </span>
                  <RoleBadge globalRole={u.globalRole} size="sm" />
                </button>
              ))}
            </div>
          )}

          {pendingFile && (
            <div className="mb-2 px-3 py-1.5 rounded-lg bg-[#F3F3F3] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-800 text-xs flex items-center justify-between">
              <span className="truncate font-medium text-[#1A1C1C] dark:text-slate-200">
                Ekli dosya: {pendingFile.fileName}
              </span>
              <button
                type="button"
                onClick={() => setPendingFile(null)}
                className="text-rose-600 ml-2 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {showEmojiPicker && (
            <div className="mb-2 flex flex-wrap items-center gap-1 px-2 py-1.5 rounded-xl bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-800 w-fit">
              {COMPOSER_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => {
                    handleDraftChange(`${draft}${em}`);
                    setShowEmojiPicker(false);
                  }}
                  className="px-1.5 py-0.5 text-sm hover:bg-[#F3F3F3] dark:hover:bg-slate-800 rounded cursor-pointer"
                >
                  {em}
                </button>
              ))}
            </div>
          )}

          <div className="border border-[#E8E8E8] dark:border-slate-700 rounded-xl shadow-xs bg-white dark:bg-slate-950 focus-within:border-[#004AC6] focus-within:ring-1 focus-within:ring-[#004AC6] transition">
            <textarea
              ref={textareaRef}
              rows={2}
              value={draft}
              onChange={(e) => handleDraftChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && mentionQuery !== null) {
                  setMentionQuery(null);
                  return;
                }
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSendMessage();
                }
              }}
              disabled={isReadOnlyChannel}
              placeholder={
                isReadOnlyChannel
                  ? `Bu kanalda yazma politikası aktif: ${POST_POLICY_LABELS[policy]}`
                  : 'Mesaj yazın... (@isim ile bahsedebilir veya dosya sürükleyip bırakabilirsiniz)'
              }
              className="w-full px-4 pt-3 pb-2 text-xs text-[#1A1C1C] dark:text-slate-100 placeholder-slate-400 bg-transparent border-none resize-none focus:ring-0 focus:outline-none"
            />
            <div className="px-3 pb-2 pt-1.5 flex items-center justify-between border-t border-[#F3F3F3] dark:border-slate-800">
              <div className="flex items-center space-x-1 text-slate-400">
                <input
                  ref={fileInputRef}
                  type="file"
                  onChange={handleFileSelect}
                  className="hidden"
                  accept=".pdf,.xml,.musicxml,.mid,.midi,.wav,.mp3,.txt,.docx,.png,.jpg,.jpeg,.webp,.brf,.brl"
                />
                <button
                  type="button"
                  onClick={() => wrapFormatting('**')}
                  className="p-1.5 hover:text-[#1A1C1C] dark:hover:text-white rounded transition cursor-pointer"
                  title="Kalın"
                >
                  <Bold className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => wrapFormatting('_')}
                  className="p-1.5 hover:text-[#1A1C1C] dark:hover:text-white rounded transition cursor-pointer"
                  title="İtalik"
                >
                  <Italic className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleDraftChange(`${draft}${draft && !draft.endsWith(' ') ? ' ' : ''}@`);
                    textareaRef.current?.focus();
                  }}
                  className="p-1.5 hover:text-[#004AC6] rounded transition cursor-pointer"
                  title="Kişi etiketle (@)"
                >
                  <AtSign className="w-4 h-4" />
                </button>
                {canMentionAll && activeChannel && (
                  <button
                    type="button"
                    onClick={insertMentionAll}
                    className="px-1.5 py-0.5 text-[10px] font-mono font-bold rounded border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                    title="Tüm kanal üyelerini etiketle (@all)"
                  >
                    @all
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="p-1.5 hover:text-[#1A1C1C] dark:hover:text-white rounded transition cursor-pointer"
                  title="Dosya Ekle"
                  aria-label="Dosya ekle"
                >
                  <Paperclip className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowEmojiPicker((v) => !v)}
                  className="p-1.5 hover:text-[#1A1C1C] dark:hover:text-white rounded transition cursor-pointer"
                  title="İfade / Emoji"
                >
                  <Smile className="w-4 h-4" />
                </button>
              </div>
              <button
                type="submit"
                disabled={isReadOnlyChannel || (!draft.trim() && !pendingFile)}
                className="inline-flex items-center space-x-1.5 bg-[#1A1C1C] dark:bg-white hover:bg-[#004AC6] dark:hover:bg-blue-100 text-white dark:text-[#1A1C1C] text-xs font-semibold px-3.5 py-1.5 rounded-lg transition shadow-xs disabled:opacity-40 cursor-pointer"
              >
                <span>Gönder</span>
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </form>
      </section>

      {/* Thread Side Pane */}
      {threadParent && (
        <aside className="w-full sm:w-80 border-l border-[#E8E8E8] dark:border-slate-800 bg-[#F9F9F9] dark:bg-[#0F131A] flex flex-col shrink-0">
          <div className="p-3.5 border-b border-[#E8E8E8] dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="font-semibold text-[#1A1C1C] dark:text-white">Yanıt Dizisi</span>
            <button
              type="button"
              onClick={() => setThreadParent(null)}
              className="p-1 text-[#434655] hover:text-[#1A1C1C] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="p-3.5 border-b border-[#E8E8E8] dark:border-slate-800 text-xs bg-white dark:bg-slate-900">
            <p className="font-semibold text-[#1A1C1C] dark:text-white">{threadParent.authorName}</p>
            <p className="mt-1 text-[#434655] dark:text-slate-300">{threadParent.content}</p>
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
            {threadReplies.map((r) => (
              <div
                key={r.id}
                className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-800"
              >
                <div className="flex justify-between text-[11px]">
                  <span className="font-semibold text-[#1A1C1C] dark:text-white">{r.authorName}</span>
                  <span className="font-mono text-slate-400">
                    {formatIstanbulDate(r.createdAt, true)}
                  </span>
                </div>
                <p className="mt-1 text-[#1A1C1C] dark:text-slate-200">{r.content}</p>
              </div>
            ))}
          </div>
          <form
            onSubmit={handleSendThreadReply}
            className="p-2.5 border-t border-[#E8E8E8] dark:border-slate-800 flex gap-1.5 bg-white dark:bg-slate-950"
          >
            <input
              type="text"
              value={threadDraft}
              onChange={(e) => setThreadDraft(e.target.value)}
              placeholder="Yanıt yazın..."
              className="flex-1 px-2.5 py-1.5 text-xs bg-[#F9F9F9] dark:bg-slate-900 border border-[#E8E8E8] dark:border-slate-700 rounded-lg text-[#1A1C1C] dark:text-slate-100"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-[#004AC6] text-white text-xs font-semibold hover:bg-[#003EA6] cursor-pointer"
            >
              Yanıtla
            </button>
          </form>
        </aside>
      )}
    </div>
  );
}
