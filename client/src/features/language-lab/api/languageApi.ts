import { api } from '@/lib/api'
import type {
  DeckKind,
  LanguageHealthResponse,
  LanguageTranslateRequest,
  LanguageTranslateResponse,
  SaveVocabularyRequest,
  SrsGrade,
  VocabularyDeck,
  VocabularyDeckListResponse,
  VocabularyEntry,
  VocabularyListResponse,
} from '../types'

export async function translateWithHub(payload: LanguageTranslateRequest): Promise<LanguageTranslateResponse> {
  const response = await api('/api/v1/language/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: payload.text,
      context: payload.context,
      from: payload.from ?? 'auto',
      to: payload.to ?? 'uk',
      mode: payload.mode ?? 'auto',
    }),
  })

  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(detail || `Translation failed (${response.status})`)
  }

  return (await response.json()) as LanguageTranslateResponse
}

export async function fetchLanguageHealth(): Promise<LanguageHealthResponse> {
  const response = await api('/api/v1/language/health')
  if (!response.ok) {
    throw new Error(`Language gateway health check failed (${response.status})`)
  }
  return (await response.json()) as LanguageHealthResponse
}

export async function listVocabularyDecks(sourceLang?: string): Promise<VocabularyDeckListResponse> {
  const suffix = sourceLang?.trim() ? `?sourceLang=${encodeURIComponent(sourceLang.trim())}` : ''
  const response = await api(`/api/v1/language/decks${suffix}`)
  if (!response.ok) {
    throw new Error(`Failed to load decks (${response.status})`)
  }
  return (await response.json()) as VocabularyDeckListResponse
}

export async function createVocabularyDeck(payload: {
  name: string
  description?: string
  kind?: DeckKind
  sourceLang?: string
  targetLang?: string
}): Promise<VocabularyDeck> {
  const response = await api('/api/v1/language/decks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(detail || `Failed to create deck (${response.status})`)
  }
  return (await response.json()) as VocabularyDeck
}

export async function deleteVocabularyDeck(id: number): Promise<void> {
  const response = await api(`/api/v1/language/decks/${id}`, { method: 'DELETE' })
  if (!response.ok) {
    throw new Error(`Failed to delete deck (${response.status})`)
  }
}

export async function importVocabularyDeck(id: number, rawText: string): Promise<{ imported: number }> {
  const response = await api(`/api/v1/language/decks/${id}/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rawText }),
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(detail || `Failed to import vocabulary (${response.status})`)
  }
  return (await response.json()) as { imported: number }
}

export async function saveVocabularyEntry(payload: SaveVocabularyRequest): Promise<VocabularyEntry> {
  const response = await api('/api/v1/language/vocabulary', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new Error(detail || `Failed to save vocabulary (${response.status})`)
  }
  return (await response.json()) as VocabularyEntry
}

export async function listVocabularyEntries(params?: {
  dueOnly?: boolean
  deckId?: number
  sourceLang?: string
  bookId?: number
  search?: string
  limit?: number
  offset?: number
}): Promise<VocabularyListResponse> {
  const qs = new URLSearchParams()
  if (params?.dueOnly) qs.set('dueOnly', 'true')
  if (params?.deckId !== undefined) qs.set('deckId', String(params.deckId))
  if (params?.sourceLang?.trim()) qs.set('sourceLang', params.sourceLang.trim())
  if (params?.bookId !== undefined) qs.set('bookId', String(params.bookId))
  if (params?.search?.trim()) qs.set('search', params.search.trim())
  if (params?.limit !== undefined) qs.set('limit', String(params.limit))
  if (params?.offset !== undefined) qs.set('offset', String(params.offset))

  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  const response = await api(`/api/v1/language/vocabulary${suffix}`)
  if (!response.ok) {
    throw new Error(`Failed to load vocabulary (${response.status})`)
  }
  return (await response.json()) as VocabularyListResponse
}

export type VocabularyCardState = 'new' | 'learning' | 'review' | 'relearning'

export interface StudyQueueCounts {
  learning: number
  review: number
  newRemaining: number
  doneToday: number
}

export interface VocabularySettings {
  userId: number
  newCardsPerDay: number
  maxReviewsPerDay: number
  learningStepsMinutes: number[]
  relearningStepsMinutes: number[]
  learnAheadMinutes: number
  dayRolloverHour: number
  timezone: string
}

export interface StudyQueueResponse {
  items: VocabularyEntry[]
  counts: StudyQueueCounts
  settings: VocabularySettings
  intervalPreviews: Record<SrsGrade, string> | null
}

export interface ReviewResponse extends StudyQueueResponse {
  entry: VocabularyEntry
  reviewLogId: number
  idempotentReplay: boolean
}

export async function getStudyQueue(params?: {
  deckId?: number
  sourceLang?: string
  bookId?: number
  limit?: number
  extraNew?: number
}): Promise<StudyQueueResponse> {
  const qs = new URLSearchParams()
  if (params?.deckId !== undefined) qs.set('deckId', String(params.deckId))
  if (params?.sourceLang?.trim()) qs.set('sourceLang', params.sourceLang.trim())
  if (params?.bookId !== undefined) qs.set('bookId', String(params.bookId))
  if (params?.limit !== undefined) qs.set('limit', String(params.limit))
  if (params?.extraNew !== undefined) qs.set('extraNew', String(params.extraNew))

  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  const response = await api(`/api/v1/language/vocabulary/study-queue${suffix}`)
  if (!response.ok) {
    throw new Error(`Failed to load study queue (${response.status})`)
  }
  return (await response.json()) as StudyQueueResponse
}

export async function reviewVocabularyEntry(
  id: number,
  payload:
    | SrsGrade
    | {
        grade: SrsGrade
        clientReviewId?: string
        expectedVersion?: number
        durationMs?: number
        deckId?: number
        sourceLang?: string
        bookId?: number
        extraNew?: number
      },
): Promise<ReviewResponse> {
  const body = typeof payload === 'string' ? { grade: payload } : payload
  const response = await api(`/api/v1/language/vocabulary/${id}/review`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    const err = new Error(`Failed to review vocabulary (${response.status})`) as Error & { status?: number }
    err.status = response.status
    throw err
  }
  return (await response.json()) as ReviewResponse
}

export async function undoVocabularyReview(
  logId: number,
  params?: { deckId?: number; sourceLang?: string; bookId?: number; extraNew?: number },
): Promise<{ entry: VocabularyEntry } & StudyQueueResponse> {
  const qs = new URLSearchParams()
  if (params?.deckId !== undefined) qs.set('deckId', String(params.deckId))
  if (params?.sourceLang?.trim()) qs.set('sourceLang', params.sourceLang.trim())
  if (params?.bookId !== undefined) qs.set('bookId', String(params.bookId))
  if (params?.extraNew !== undefined) qs.set('extraNew', String(params.extraNew))
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  const response = await api(`/api/v1/language/vocabulary/reviews/${logId}/undo${suffix}`, {
    method: 'POST',
  })
  if (!response.ok) {
    throw new Error(`Failed to undo review (${response.status})`)
  }
  return (await response.json()) as { entry: VocabularyEntry } & StudyQueueResponse
}

export async function enrichVocabularyEntry(id: number): Promise<VocabularyEntry> {
  const response = await api(`/api/v1/language/vocabulary/${id}/enrich`, {
    method: 'POST',
  })
  if (!response.ok) {
    throw new Error(`Failed to enrich vocabulary (${response.status})`)
  }
  return (await response.json()) as VocabularyEntry
}

export async function deleteVocabularyEntry(id: number): Promise<void> {
  const response = await api(`/api/v1/language/vocabulary/${id}`, {
    method: 'DELETE',
  })
  if (!response.ok) {
    throw new Error(`Failed to delete vocabulary (${response.status})`)
  }
}
