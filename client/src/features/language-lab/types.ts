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
