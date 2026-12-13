/**
 * CMP OS v4.0.0 — Doğal Dil Hızlı Yakalama & Kurucu Direktif Ayrıştırıcı (Deterministic Fallback + Yardımcılar)
 *
 * Gemini API tanımlı değilse veya erişilemezse şeffaf kural tabanlı ayrıştırma sağlar.
 * Asla sahte yapay zeka yanıtı üretmez; kaynak bilgisini (`deterministic` vs `gemini`) açıkça belirtir.
 */

export type QuickCaptureKind =
  | 'directive'
  | 'task'
  | 'note'
  | 'idea'
  | 'reminder'
  | 'event'
  | 'meeting'
  | 'decision_proposal';

export interface QuickCaptureDirectoryPerson {
  id: number;
  fullName: string;
}

export interface QuickCaptureUnitRef {
  id: number;
  slug: string;
  name: string;
}

export interface QuickCaptureAnalysis {
  rawText: string;
  detectedKind: QuickCaptureKind;
  title: string;
  entitySlug: string;
  suggestedUnitId: number | null;
  suggestedUnitName: string | null;
  suggestedAssigneeId: number | null;
  relatedPersonName: string;
  dueDate: string;
  priority: 'low' | 'normal' | 'high' | 'critical';
  expectedOutput: string;
  routeToSgDesk: boolean;
  needsClarification: boolean;
  clarificationQuestion: string | null;
  confidence: number;
  source: 'gemini' | 'deterministic';
}

const UNIT_KEYWORDS: { slugMatches: string[]; keywords: string[] }[] = [
  {
    slugMatches: ['kurumsal-iletisim', 'iletisim'],
    keywords: ['iletişim', 'iletisim', 'reels', 'instagram', 'sosyal medya', 'basın', 'afiş', 'video', 'içerik', 'tasarım', 'duyuru'],
  },
  {
    slugMatches: ['insan-kaynaklari', 'ik'],
    keywords: ['insan kaynakları', 'gönüllü', 'gonullu', 'başvuru', 'oryantasyon', 'ekip üyesi', 'ik ', ' ik'],
  },
  {
    slugMatches: ['sanat', 'sanat-yonetimi'],
    keywords: ['sanat', 'repertuvar', 'besteci', 'nota', 'ensemble', 'konser programı', 'açık çağrı', 'şef', 'prova'],
  },
  {
    slugMatches: ['etkinlik-yonetimi', 'etkinlik'],
    keywords: ['etkinlik', 'salon', 'sahne', 'teknik rider', 'rider', 'bilet', 'mobilet', 'akış', 'run of show', 'konser'],
  },
  {
    slugMatches: ['proje-yonetimi', 'proje'],
    keywords: ['proje', 'hibe', 'fon', 'sponsor', 'bütçe', 'bütce', 'başvuru dosyası', 'zaman çizelgesi'],
  },
];

function normalizeTr(text: string): string {
  return text
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c');
}

function addDaysIso(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function extractDate(text: string, todayIso: string): string {
  const isoMatch = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (isoMatch) return isoMatch[1];

  const trDateMatch = text.match(/\b(\d{1,2})\.(\d{1,2})\.(20\d{2})\b/);
  if (trDateMatch) {
    const d = trDateMatch[1].padStart(2, '0');
    const m = trDateMatch[2].padStart(2, '0');
    return `${trDateMatch[3]}-${m}-${d}`;
  }

  const lower = normalizeTr(text);
  if (lower.includes('bugun')) return todayIso;
  if (lower.includes('yarin')) return addDaysIso(todayIso, 1);
  if (lower.includes('gelecek hafta') || lower.includes('haftaya')) return addDaysIso(todayIso, 7);
  if (lower.includes('bu hafta')) return addDaysIso(todayIso, 3);
  return '';
}

export function parseQuickCaptureDeterministic(params: {
  rawText: string;
  actorRole: string;
  units: QuickCaptureUnitRef[];
  people: QuickCaptureDirectoryPerson[];
  todayIso?: string;
}): QuickCaptureAnalysis {
  const raw = params.rawText.trim();
  const lower = normalizeTr(raw);
  const todayIso = params.todayIso || new Date().toISOString().slice(0, 10);

  // 1. Detect Entity
  let entitySlug = 'cmp';
  if (lower.includes('parantez') || lower.includes('dernek') || lower.includes('tuzuk')) {
    entitySlug = 'parantez';
  } else if (lower.includes('sanatsahnede') || lower.includes('sanat sahnede')) {
    entitySlug = 'sanatsahnede';
  } else if (lower.includes('oyunekipman') || lower.includes('oyun ekipman')) {
    entitySlug = 'oyunekipman';
  }

  // 2. Detect Kind
  let detectedKind: QuickCaptureKind = 'task';
  let confidence = 0.72;

  if (
    lower.includes('karar onerisi') ||
    lower.includes('yk gundem') ||
    lower.includes('yurutme kurulu') ||
    lower.includes('oylamaya sun')
  ) {
    detectedKind = 'decision_proposal';
    confidence = 0.86;
  } else if (lower.includes('toplanti') || lower.includes('gorusme planla')) {
    detectedKind = 'meeting';
    confidence = 0.85;
  } else if (lower.includes('hatirlat') || lower.includes('unutma')) {
    detectedKind = 'reminder';
    confidence = 0.86;
  } else if (lower.includes('fikir:') || lower.includes('fikir ') || lower.includes('onerim')) {
    detectedKind = 'idea';
    confidence = 0.84;
  } else if (lower.includes('not:') || lower.includes('not al') || lower.startsWith('not ')) {
    detectedKind = 'note';
    confidence = 0.84;
  } else if (lower.includes('etkinlik') && (lower.includes('konser') || lower.includes('salon') || lower.includes('tarih'))) {
    detectedKind = 'event';
    confidence = 0.78;
  } else if (
    params.actorRole === 'general_artistic_director' &&
    (lower.includes('pinar') ||
      lower.includes('genel sekreter') ||
      lower.includes('talimat') ||
      lower.includes('koordine et') ||
      lower.includes('takip et') ||
      lower.includes('ilet') ||
      lower.includes('hazirlat'))
  ) {
    detectedKind = 'directive';
    confidence = 0.88;
  } else if (params.actorRole === 'general_artistic_director' && raw.length > 20) {
    // Founder instructions often route cleanly to SG Desk for operational triage
    detectedKind = 'directive';
    confidence = 0.74;
  }

  // 3. Detect Priority
  let priority: 'low' | 'normal' | 'high' | 'critical' = 'normal';
  if (lower.includes('acil') || lower.includes('kritik') || lower.includes('hemen')) {
    priority = 'critical';
  } else if (lower.includes('onemli') || lower.includes('oncelikli') || lower.includes('yuksek')) {
    priority = 'high';
  } else if (lower.includes('dusuk') || lower.includes('vakit olunca')) {
    priority = 'low';
  }

  // 4. Detect Unit
  let suggestedUnit: QuickCaptureUnitRef | null = null;
  for (const rule of UNIT_KEYWORDS) {
    if (rule.keywords.some((kw) => lower.includes(normalizeTr(kw)))) {
      const match = params.units.find((u) =>
        rule.slugMatches.some((s) => normalizeTr(u.slug).includes(s) || normalizeTr(u.name).includes(s)),
      );
      if (match) {
        suggestedUnit = match;
        break;
      }
    }
  }

  // 5. Detect Person from real directory
  let suggestedAssigneeId: number | null = null;
  let relatedPersonName = '';
  for (const person of params.people) {
    const normFull = normalizeTr(person.fullName);
    const firstName = normFull.split(/\s+/)[0] || '';
    if (normFull.length >= 3 && (lower.includes(normFull) || (firstName.length >= 4 && lower.includes(firstName)))) {
      suggestedAssigneeId = person.id;
      relatedPersonName = person.fullName;
      break;
    }
  }

  const dueDate = extractDate(raw, todayIso);
  const cleanedTitle = raw
    .replace(/^(not|fikir|talimat|hatırlatma|hatirlatma|görev|gorev)\s*:\s*/i, '')
    .trim()
    .slice(0, 140);

  const routeToSgDesk =
    detectedKind === 'directive' ||
    (params.actorRole === 'general_artistic_director' && detectedKind === 'decision_proposal');

  const needsClarification =
    raw.length < 10 ||
    (detectedKind === 'task' && !suggestedUnit && !suggestedAssigneeId && entitySlug === 'cmp');

  const clarificationQuestion = needsClarification
    ? 'Bu kaydı hangi koordinatörlüğe veya sorumluya yönlendirmek istersiniz?'
    : null;

  return {
    rawText: raw,
    detectedKind,
    title: cleanedTitle || raw.slice(0, 120),
    entitySlug,
    suggestedUnitId: suggestedUnit?.id ?? null,
    suggestedUnitName: suggestedUnit?.name ?? null,
    suggestedAssigneeId,
    relatedPersonName,
    dueDate,
    priority,
    expectedOutput:
      detectedKind === 'directive'
        ? 'Genel Sekreterlik tarafından değerlendirilip ilgili birime yönlendirilmesi veya takip edilmesi.'
        : '',
    routeToSgDesk,
    needsClarification,
    clarificationQuestion,
    confidence,
    source: 'deterministic',
  };
}
