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

export async function reviewVocabularyEntry(id: number, grade: SrsGrade): Promise<VocabularyEntry> {
  const response = await api(`/api/v1/language/vocabulary/${id}/review`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ grade }),
  })
  if (!response.ok) {
    throw new Error(`Failed to review vocabulary (${response.status})`)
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
