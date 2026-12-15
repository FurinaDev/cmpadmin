export type GlobalRole =
  | 'general_artistic_director'
  | 'secretary_general'
  | 'member'
  | 'ensemble_only'
  | 'advisory_board'
  | 'external_collaborator';

export type TaskStatus =
  | 'backlog'
  | 'planned'
  | 'in_progress'
  | 'under_review'
  | 'waiting'
  | 'blocked'
  | 'completed'
  | 'cancelled';

export type TaskPriority = 'low' | 'normal' | 'high' | 'critical';

export type ResolutionStatus =
  | 'draft'
  | 'under_review'
  | 'adopted'
  | 'in_progress'
  | 'completed'
  | 'deferred'
  | 'cancelled';

export type ApprovalStatus =
  | 'draft'
  | 'submitted'
  | 'under_review'
  | 'revision_requested'
  | 'approved'
  | 'rejected'
  | 'cancelled';

export type ScoreApprovalStatus =
  | 'draft'
  | 'submitted'
  | 'under_review'
  | 'revision_requested'
  | 'approved'
  | 'distributed'
  | 'superseded'
  | 'archived';

export type BrailleStatus =
  | 'not_required'
  | 'pending'
  | 'preparing'
  | 'review'
  | 'printed'
  | 'distributed';

export type EnsembleRole =
  | 'performer'
  | 'composer'
  | 'conductor'
  | 'librarian'
  | 'coordinator';

export type DelegatedPermissionKey =
  | 'view_tasks'
  | 'create_tasks'
  | 'assign_tasks'
  | 'edit_tasks'
  | 'view_calendar'
  | 'create_calendar'
  | 'create_meetings'
  | 'edit_minutes'
  | 'upload_documents'
  | 'manage_folders'
  | 'view_members'
  | 'publish_announcements'
  | 'prepare_reports';

export const ALL_DELEGATED_PERMISSIONS: { key: DelegatedPermissionKey; label: string; group: string }[] = [
  { key: 'view_tasks', label: 'Birim görevlerini görüntüle', group: 'Görevler' },
  { key: 'create_tasks', label: 'Yeni görev oluştur', group: 'Görevler' },
  { key: 'assign_tasks', label: 'Üyelere görev ata', group: 'Görevler' },
  { key: 'edit_tasks', label: 'Görevleri düzenle ve güncelle', group: 'Görevler' },
  { key: 'view_calendar', label: 'Birim takvimini görüntüle', group: 'Takvim & Toplantı' },
  { key: 'create_calendar', label: 'Takvim kaydı ekle', group: 'Takvim & Toplantı' },
  { key: 'create_meetings', label: 'Birim toplantısı planla', group: 'Takvim & Toplantı' },
  { key: 'edit_minutes', label: 'Toplantı tutanaklarını düzenle', group: 'Takvim & Toplantı' },
  { key: 'upload_documents', label: 'Belge yükle', group: 'Belge & İletişim' },
  { key: 'manage_folders', label: 'Belge klasörlerini yönet', group: 'Belge & İletişim' },
  { key: 'view_members', label: 'Birim üyelerini görüntüle', group: 'Belge & İletişim' },
  { key: 'publish_announcements', label: 'Birim duyurusu yayınla', group: 'Belge & İletişim' },
  { key: 'prepare_reports', label: 'Birim raporu hazırla', group: 'Raporlama' },
];

export const DEFAULT_RESPONSIBLE_PERMISSIONS: DelegatedPermissionKey[] = [
  'view_tasks',
  'create_tasks',
  'assign_tasks',
  'edit_tasks',
  'view_calendar',
  'create_calendar',
  'view_members',
  'prepare_reports',
];

export const GLOBAL_ROLE_LABELS: Record<GlobalRole, string> = {
  general_artistic_director: 'Genel Sanat Yönetmeni',
  secretary_general: 'Genel Sekreter',
  member: 'Kurumsal Üye',
  ensemble_only: 'Ensemble Consensus Üyesi',
  advisory_board: 'Bağımsız Danışma Kurulu',
  external_collaborator: 'Proje İşbirlikçisi',
};

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  backlog: 'Birikim (Backlog)',
  planned: 'Planlandı',
  in_progress: 'Devam Ediyor',
  under_review: 'İncelemede',
  waiting: 'Beklemede',
  blocked: 'Engellendi',
  completed: 'Tamamlandı',
  cancelled: 'İptal',
};

export const TASK_PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: 'Düşük',
  normal: 'Normal',
  high: 'Yüksek',
  critical: 'Kritik',
};

export const RESOLUTION_STATUS_LABELS: Record<ResolutionStatus, string> = {
  draft: 'Taslak',
  under_review: 'İncelemede',
  adopted: 'Kabul Edildi',
  in_progress: 'Uygulamada',
  completed: 'Tamamlandı',
  deferred: 'Ertelendi',
  cancelled: 'İptal',
};

export const SCORE_APPROVAL_LABELS: Record<ScoreApprovalStatus, string> = {
  draft: 'Taslak',
  submitted: 'Gönderildi',
  under_review: 'Sanat İncelemesinde',
  revision_requested: 'Revizyon İstendi',
  approved: 'Onaylandı',
  distributed: 'Dağıtıldı',
  superseded: 'Eski Sürüm',
  archived: 'Arşivlendi',
};

export const BRAILLE_STATUS_LABELS: Record<BrailleStatus, string> = {
  not_required: 'Gerekli Değil',
  pending: 'Bekliyor',
  preparing: 'Hazırlanıyor',
  review: 'Kontrolde',
  printed: 'Basıldı',
  distributed: 'Teslim Edildi',
};

export const ENSEMBLE_ROLE_LABELS: Record<EnsembleRole, string> = {
  performer: 'İcracı',
  composer: 'Besteci',
  conductor: 'Şef',
  librarian: 'Nota Kütüphanecisi',
  coordinator: 'Sanat Koordinatörü',
};

export type DashboardPersona =
  | 'general_artistic_director'
  | 'secretary_general'
  | 'unit_coordinator'
  | 'unit_responsible'
  | 'unit_member'
  | 'executive_board_member'
  | 'ensemble_member'
  | 'advisory_board'
  | 'external_artist'
  | 'legal_counsel'
  | 'venture_lead'
  | 'venture_member';

export type UnitOperationalStatus =
  | 'active_production'
  | 'planning'
  | 'awaiting_assignment'
  | 'needs_support'
  | 'quiet';

export const UNIT_OPERATIONAL_STATUS_LABELS: Record<UnitOperationalStatus, string> = {
  active_production: 'Aktif üretim',
  planning: 'Planlama',
  awaiting_assignment: 'Atama bekliyor',
  needs_support: 'Desteğe ihtiyaç var',
  quiet: 'Sakin dönem',
};

export type TaskWorkflowStage =
  | 'inbox'
  | 'awaiting_assignment'
  | 'assigned'
  | 'in_progress'
  | 'feedback_requested'
  | 'blocked'
  | 'pending_approval'
  | 'completed';

export const TASK_WORKFLOW_STAGE_LABELS: Record<TaskWorkflowStage, string> = {
  inbox: 'Gelen kutusunda',
  awaiting_assignment: 'Atama bekliyor',
  assigned: 'Atandı',
  in_progress: 'Üzerinde çalışılıyor',
  feedback_requested: 'Geri bildirim bekleniyor',
  blocked: 'Engellendi',
  pending_approval: 'Onay bekliyor',
  completed: 'Tamamlandı',
};

export type AccountStatus = 'active' | 'frozen' | 'archived';

export interface UserSummary {
  id: number;
  email: string;
  fullName: string;
  globalRole: GlobalRole;
  title: string;
  phone?: string;
  linkedinUrl?: string;
  isActive: boolean;
  accountStatus?: AccountStatus;
  emailVerified?: boolean;
  mustResetPassword?: boolean;
  frozenAt?: string | null;
  archivedAt?: string | null;
  unitIds?: number[];
  coordinatorUnitIds?: number[];
  responsibleUnitIds?: number[];
  isExecutiveBoardMember?: boolean;
  isAppointedBoardMember?: boolean;
  isBoardChair?: boolean;
  boardSeatTitle?: string;
  skills: string[];
  createdAt: string;
}

export interface UnitOfficeAssignment {
  unitId: number;
  userId: number;
  userName?: string;
  userEmail?: string;
  assignedAt: string;
  delegatedPermissions?: DelegatedPermissionKey[];
}

export interface UnitRecord {
  id: number;
  slug: string;
  name: string;
  description: string;
  officialEmail: string;
  mailboxModel: 'independent' | 'alias' | 'forwarder';
  isActive: boolean;
  isFutureTemplate: boolean;
  enabledModules: string[];
  sortOrder: number;
  operationalStatus?: UnitOperationalStatus;
  operationalStatusNote?: string;
  coordinator: UnitOfficeAssignment | null;
  responsible: UnitOfficeAssignment | null;
  memberCount: number;
  memberIds: number[];
}

export interface TaskChecklistItem {
  id: number;
  taskId: number;
  title: string;
  isDone: boolean;
  sortOrder: number;
}

export interface TaskCommentItem {
  id: number;
  taskId: number;
  authorId: number;
  authorName: string;
  content: string;
  createdAt: string;
}

export interface TaskRecord {
  id: number;
  code: string;
  title: string;
  description: string;
  status: TaskStatus;
  workflowStage?: TaskWorkflowStage;
  sourceRole?: string;
  delegatedBy?: number | null;
  delegatedByName?: string | null;
  feedbackRequestedAt?: string;
  feedbackRequestNote?: string;
  feedbackSubmittedAt?: string;
  feedbackResponse?: string;
  entitySlug?: string;
  visibilityScope?: 'institutional' | 'team' | 'private';
  priority: TaskPriority;
  unitId: number | null;
  unitName?: string | null;
  unitSlug?: string | null;
  projectId?: number | null;
  projectCode?: string | null;
  projectTitle?: string | null;
  projectName: string;
  meetingId?: number | null;
  meetingTitle?: string | null;
  meetingScheduledAt?: string | null;
  eventName: string;
  creatorId: number;
  creatorName?: string;
  assigneeId: number | null;
  assigneeName?: string | null;
  startDate: string | null;
  dueDate: string | null;
  completedAt: string | null;
  labels: string[];
  isCrossUnit: boolean;
  checklistCount?: number;
  checklistDoneCount?: number;
  commentCount?: number;
  checklists?: TaskChecklistItem[];
  comments?: TaskCommentItem[];
  createdAt: string;
  updatedAt: string;
}

export type ExecutiveBoardChairpersonSource = 'secretary_general_default' | 'assigned';

export interface ExecutiveBoardMemberSnapshot {
  userId: number;
  seatTitle: string;
  membershipType: 'appointed' | 'ex_officio';
}

export interface ExecutiveBoardRosterMember {
  userId: number;
  fullName: string;
  email?: string;
  title: string;
  globalRole: GlobalRole;
  boardRole: string;
  seatTitle: string;
  membershipSources: ('general_artistic_director' | 'secretary_general' | 'unit_coordinator' | 'appointed')[];
  isAppointedMember: boolean;
  isNaturalMember: boolean;
  isChair: boolean;
  coordinatedUnits: { unitId: number; unitName: string; unitSlug: string }[];
  // Backwards-compatible fields for primary/first unit
  unitId: number | null;
  unitName: string | null;
  unitSlug: string | null;
}

export interface GovernanceSnapshot {
  activeCoordinators: { unitId: number; userId: number }[];
  activeResponsibles: { unitId: number; userId: number; delegatedPermissions: DelegatedPermissionKey[] }[];
  memberships: { unitId: number; userId: number }[];
  executiveBoardMembers?: ExecutiveBoardMemberSnapshot[];
  boardChairpersonUserId?: number | null;
}

// ============================================================================
// CMP CONNECT (Channels, DMs, Threads, Reactions, Attachments)
// ============================================================================

export type ChannelType =
  | 'organization'
  | 'announcements'
  | 'unit'
  | 'project'
  | 'event'
  | 'ensemble'
  | 'executive';

export type ChannelPostPolicy = 'all_members' | 'selected_writers' | 'admins_only';

export interface ConnectChannel {
  id: number;
  slug: string;
  name: string;
  description: string;
  channelType: ChannelType;
  unitId: number | null;
  projectId: number | null;
  eventId: number | null;
  productionId: number | null;
  isReadOnlyForMembers: boolean;
  postPolicy?: ChannelPostPolicy;
  allowedWriterIds?: number[];
  adminUserIds?: number[];
  canPost?: boolean;
  canManage?: boolean;
  isArchived: boolean;
  unreadCount: number;
  mentionCount?: number;
  lastMessageAt: string | null;
  createdAt: string;
}

export interface ConnectConversation {
  id: number;
  title: string;
  isGroup: boolean;
  participants: { userId: number; fullName: string; title: string; globalRole?: GlobalRole }[];
  unreadCount: number;
  mentionCount?: number;
  lastMessagePreview: string;
  lastMessageAt: string | null;
  createdAt: string;
}

export interface ConnectMessageAttachment {
  id: number;
  fileName: string;
  mimeType: string;
  fileSize: number;
}

export interface ConnectMessageReaction {
  emoji: string;
  count: number;
  userIds: number[];
}

export interface ConnectLinkPreview {
  url: string;
  host: string;
  label: string;
}

export interface ConnectPollQuestionResult {
  id: number;
  prompt: string;
  questionType: SurveyQuestionType;
  options: string[];
  counts: Record<string, number>;
  totalVotes: number;
}

export interface ConnectLinkedPoll {
  id: number;
  title: string;
  description: string;
  isAnonymous: boolean;
  status: 'draft' | 'active' | 'closed';
  closesAt: string | null;
  responseCount: number;
  hasResponded: boolean;
  questions: ConnectPollQuestionResult[];
}

export interface ConnectMessage {
  id: number;
  channelId: number | null;
  conversationId: number | null;
  parentMessageId: number | null;
  authorId: number;
  authorName: string;
  authorTitle: string;
  authorGlobalRole?: GlobalRole;
  authorUnitRole?: 'coordinator' | 'responsible' | 'member' | null;
  content: string;
  mentions: number[];
  mentionedUsers?: { id: number; fullName: string }[];
  isAllMention?: boolean;
  linkedSurveyId?: number | null;
  linkedPoll?: ConnectLinkedPoll | null;
  linkPreview?: ConnectLinkPreview | null;
  isEdited: boolean;
  isDeleted: boolean;
  isPinned: boolean;
  replyCount: number;
  reactions: ConnectMessageReaction[];
  attachments: ConnectMessageAttachment[];
  createdAt: string;
  updatedAt: string;
}

// ============================================================================
// PROJECTS, EVENTS & SURVEYS
// ============================================================================

export type ProjectStatus = 'planning' | 'active' | 'grant_submitted' | 'reporting' | 'completed' | 'archived';

export interface ProjectMilestone {
  id: number;
  projectId: number;
  title: string;
  ownerName: string;
  startDate: string;
  dueDate: string;
  progress: number;
  status: 'planned' | 'in_progress' | 'completed' | 'delayed';
}

export interface ProjectUpdateRecord {
  id: number;
  projectId: number;
  entryType: 'progress' | 'decision' | 'addition' | 'risk';
  content: string;
  entryDate: string;
  authorId: number | null;
  authorName: string;
  createdAt: string;
}

export interface ProjectRecord {
  id: number;
  code: string;
  title: string;
  summary: string;
  unitId: number | null;
  unitName: string | null;
  status: ProjectStatus;
  funderName: string;
  grantProgram: string;
  budgetTotal: number;
  budgetSpent: number;
  currency: string;
  startDate: string;
  endDate: string;
  impactNotes: string;
  evidenceSummary: string;
  milestones: ProjectMilestone[];
  updates?: ProjectUpdateRecord[];
  openTaskCount: number;
  createdAt: string;
}

export type EventStatus = 'draft' | 'planning' | 'confirmed' | 'rehearsal' | 'live' | 'completed' | 'cancelled';

export interface EventRunOfShowItem {
  id: number;
  eventId: number;
  timeSlot: string;
  durationMin: number;
  title: string;
  responsibleName: string;
  technicalCue: string;
  status: 'pending' | 'ready' | 'done';
  sortOrder: number;
}

export interface EventAccessibilityItem {
  id: number;
  eventId: number;
  category: string;
  requirement: string;
  isCompleted: boolean;
  notes: string;
}

export interface EventRecord {
  id: number;
  title: string;
  eventType: 'concert' | 'workshop' | 'panel' | 'festival' | 'rehearsal' | 'internal';
  status: EventStatus;
  unitId: number | null;
  unitName: string | null;
  eventDate: string;
  venue: string;
  capacity: number;
  registeredCount: number;
  technicalRider: string;
  accessibilitySummary: string;
  runOfShow: EventRunOfShowItem[];
  accessibilityItems: EventAccessibilityItem[];
  createdAt: string;
}

export type SurveyQuestionType = 'single_choice' | 'multiple_choice' | 'text' | 'rating' | 'availability';

export interface SurveyQuestion {
  id: number;
  prompt: string;
  questionType: SurveyQuestionType;
  options: string[];
  required: boolean;
  sortOrder: number;
}

export interface SurveyRecord {
  id: number;
  title: string;
  description: string;
  audienceType: 'organization' | 'unit' | 'ensemble' | 'executive_board';
  unitId: number | null;
  unitName: string | null;
  isAnonymous: boolean;
  status: 'draft' | 'active' | 'closed';
  closesAt: string | null;
  createdBy: number;
  creatorName: string;
  questions: SurveyQuestion[];
  responseCount: number;
  hasResponded: boolean;
  createdAt: string;
}

// ============================================================================
// UNIT-SPECIFIC MODULE ENTITIES (Comms, HR, Art)
// ============================================================================

export type ContentStage = 'idea' | 'draft' | 'review' | 'approved' | 'scheduled' | 'published';

export interface CommContentItem {
  id: number;
  unitId: number;
  title: string;
  channel: 'instagram' | 'linkedin' | 'press_release' | 'website' | 'newsletter' | 'youtube';
  stage: ContentStage;
  scheduledFor: string | null;
  campaignName: string;
  copyText: string;
  ownerId: number | null;
  ownerName: string | null;
  projectId?: number | null;
  projectTitle?: string | null;
  eventId?: number | null;
  eventTitle?: string | null;
  requestId?: number | null;
  approvalStatus?: 'not_required' | 'pending' | 'approved' | 'rejected';
  approverId?: number | null;
  approverName?: string | null;
  approvedAt?: string | null;
  createdAt: string;
}

export type HrApplicationStage = 'received' | 'screening' | 'interview' | 'onboarding' | 'accepted' | 'archived';

export interface HrApplicationRecord {
  id: number;
  unitId: number;
  applicantName: string;
  applicantEmail: string;
  targetUnitSlug: string;
  roleInterest: string;
  stage: HrApplicationStage;
  skills: string[];
  kvkkConsent: boolean;
  onboardingChecklist: { label: string; done: boolean }[];
  notes: string;
  assignedTo?: number | null;
  assignedName?: string | null;
  onboardedUserId?: number | null;
  onboardedAt?: string | null;
  decisionNotes?: string;
  createdAt: string;
}

export type CrossUnitRequestStatus = 'open' | 'in_progress' | 'completed' | 'declined';
export type CrossUnitRequestType = 'general' | 'comms_content' | 'hr_volunteer' | 'event_info' | 'logistics';

export interface CrossUnitRequestRecord {
  id: number;
  code: string;
  requesterUnitId: number | null;
  requesterUnitName: string | null;
  targetUnitId: number;
  targetUnitName: string;
  targetUnitSlug: string;
  projectId: number | null;
  projectTitle: string | null;
  eventId: number | null;
  eventTitle: string | null;
  title: string;
  description: string;
  requestType: CrossUnitRequestType;
  status: CrossUnitRequestStatus;
  priority: TaskPriority;
  requesterId: number;
  requesterName: string;
  assigneeId: number | null;
  assigneeName: string | null;
  dueDate: string | null;
  responseNote: string;
  linkedTaskId: number | null;
  linkedContentId: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ArtisticRepertoireItem {
  id: number;
  unitId: number;
  workTitle: string;
  composerName: string;
  yearComposed: string;
  durationMin: number;
  instrumentation: string;
  seasonTag: string;
  reviewStatus: 'proposed' | 'artistic_board_review' | 'selected' | 'performed' | 'archived';
  notes: string;
  createdAt: string;
}

export interface ArtisticOpenCall {
  id: number;
  unitId: number;
  title: string;
  category: 'composer_call' | 'performer_call' | 'residency' | 'collaboration';
  deadline: string;
  status: 'draft' | 'open' | 'jury_review' | 'closed';
  submissionCount: number;
  summary: string;
  createdAt: string;
}

// ============================================================================
// MAIL CENTER
// ============================================================================

export interface MailMessageRecord {
  id: number;
  mailboxEmail: string;
  unitId: number | null;
  direction: 'inbound' | 'outbound' | 'draft';
  folder: 'inbox' | 'sent' | 'drafts' | 'archived';
  fromAddress: string;
  toAddress: string;
  subject: string;
  bodyText: string;
  labels: string[];
  assignedTo: number | null;
  assignedName: string | null;
  internalNotes: string;
  linkedTaskId: number | null;
  approvalStatus: 'not_required' | 'pending_approval' | 'approved' | 'sent';
  approvedByName: string | null;
  imapUid?: string;
  messageId?: string;
  inReplyTo?: string;
  attachments?: { filename: string; contentType: string; size?: number; partId?: string }[];
  createdAt: string;
}

// ============================================================================
// AI ORCHESTRATOR PERSONAS (10 institutional roles)
// ============================================================================

export type AiPersonaKey =
  | 'executive_briefing'
  | 'secretary_minutes'
  | 'task_decomposer'
  | 'comms_copy'
  | 'grant_writer'
  | 'event_runsheet'
  | 'artistic_notes'
  | 'hr_onboarding'
  | 'mail_reply_draft'
  | 'knowledge_search';

export const AI_PERSONA_LABELS: Record<AiPersonaKey, { label: string; description: string }> = {
  executive_briefing: {
    label: 'Yürütme Özeti Asistanı',
    description: 'Yetkiniz dahilindeki açık görevler, riskler ve birim ilerlemelerinden kısa brifing taslağı hazırlar.',
  },
  secretary_minutes: {
    label: 'Genel Sekreterlik Tutanak & Karar Taslağı',
    description: 'Ham toplantı notlarından yapılandırılmış gündem, karar maddeleri ve aksiyon listesi çıkarır.',
  },
  task_decomposer: {
    label: 'Görev Ayrıştırıcı',
    description: 'Büyük hedefleri alt görevlere, kontrol listelerine ve teslim adımlarına böler.',
  },
  comms_copy: {
    label: 'Kurumsal İletişim Editörü',
    description: 'Basın bülteni, sosyal medya paylaşımı ve resmi kurumsal duyuru taslakları yazar.',
  },
  grant_writer: {
    label: 'Proje & Hibe Metin Taslağı',
    description: 'Kültür-sanat fon başvuruları için gerekçe, hedef ve sosyal etki taslakları üretir.',
  },
  event_runsheet: {
    label: 'Etkinlik & Run of Show Planlayıcı',
    description: 'Konser akışı, teknik kontrol listesi ve erişilebilirlik hazırlık taslakları oluşturur.',
  },
  artistic_notes: {
    label: 'Sanatsal Program Notu Taslağı',
    description: 'Çağdaş müzik eserleri ve konser temaları için kurumsal program kitapçığı taslağı hazırlar.',
  },
  hr_onboarding: {
    label: 'İK & Gönüllü Oryantasyon Taslağı',
    description: 'Gönüllü karşılama mesajları, oryantasyon planları ve rol tanım taslakları üretir.',
  },
  mail_reply_draft: {
    label: 'Resmi E-posta Yanıt Taslağı',
    description: 'Gelen kurumsal e-postalara onay öncesi resmi yanıt taslağı oluşturur.',
  },
  knowledge_search: {
    label: 'Yetkili Bilgi & Belge Özeti',
    description: 'Yalnızca erişim yetkinizin bulunduğu kurumsal kayıtlara dayanarak özet yanıt verir.',
  },
};

export type JourneyCategory =
  | 'founding'
  | 'event_concert'
  | 'project'
  | 'artistic_production'
  | 'new_unit'
  | 'meeting_decision'
  | 'collaboration'
  | 'milestone';

export type JourneyVisibility =
  | 'public_all'
  | 'internal_all'
  | 'board_and_coordinators'
  | 'executives_only';

export type JourneyDatePrecision = 'day' | 'month' | 'year';

export interface JourneyEventRecord {
  id: number;
  eventDate: string;
  datePrecision: JourneyDatePrecision;
  title: string;
  category: JourneyCategory;
  shortSummary: string;
  detailedDescription: string;
  relatedProjectId: number | null;
  relatedProjectTitle?: string | null;
  relatedEventId: number | null;
  relatedEventTitle?: string | null;
  relatedUnitId: number | null;
  relatedUnitName?: string | null;
  documentUrl: string;
  documentLabel: string;
  visibility: JourneyVisibility;
  isFuturePlan: boolean;
  isArchived: boolean;
  createdBy?: number | null;
  createdByName?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type RoadmapStatus = 'planned' | 'in_progress' | 'completed' | 'deferred' | 'blocked';

export interface RoadmapItemRecord {
  id: number;
  phaseCode: string;
  phaseOrder: number;
  milestoneLabel: string;
  title: string;
  shortDescription: string;
  technicalDetails?: string | null;
  plannedDate: string | null;
  completedDate: string | null;
  status: RoadmapStatus;
  ownerLabel: string;
  progressNote: string;
  progressPct: number | null;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

