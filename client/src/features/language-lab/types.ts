export type TranslateMode = 'auto' | 'fast' | 'deep'

export type LanguageProvider = 'deepl' | 'google' | 'lm_studio'

export interface LanguageTranslateRequest {
  text: string
  context?: string
  from?: string
  to?: string
  mode?: TranslateMode
}

export interface LanguageTranslateResponse {
  translation: string
  lemma?: string
  article?: string
  plural?: string
  grammar_note?: string
  provider: LanguageProvider
  cached: boolean
  fallback: boolean
}

export interface LanguageHealthResponse {
  status: string
  lmStudioOnline: boolean
  lmStudioModel?: string
  deeplConfigured: boolean
  cacheCount: number
}

export type SrsGrade = 'again' | 'hard' | 'good' | 'easy'

export type DeckKind = 'custom' | 'thematic'

export interface VocabularyDeck {
  id: number
  userId: number
  name: string
  description: string | null
  kind: DeckKind
  sourceLang: string
  targetLang: string
  isDefault: boolean
  totalCount: number
  dueCount: number
  createdAt: string
  updatedAt: string
}

export interface VocabularyDeckListResponse {
  decks: VocabularyDeck[]
  languages: string[]
}

export interface VocabularyEntry {
  id: number
  userId: number
  deckId: number | null
  bookId: number | null
  word: string
  lemma: string | null
  article: string | null
  plural: string | null
  translation: string
  grammarNote: string | null
  context: string | null
  sourceLang: string
  targetLang: string
  easeFactor: number
  intervalDays: number
  repetitions: number
  nextReviewAt: string
  lastReviewedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface SaveVocabularyRequest {
  word: string
  translation: string
  lemma?: string
  article?: string
  plural?: string
  grammarNote?: string
  context?: string
  sourceLang?: string
  targetLang?: string
  bookId?: number
  deckId?: number
}

export interface VocabularyListResponse {
  items: VocabularyEntry[]
  total: number
  dueCount: number
}
