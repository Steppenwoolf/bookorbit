export const TRANSLATION_CHAR_LIMIT = 500
export const LINGUA_HUB_CHAR_LIMIT = 20000

export interface TranslationResult {
  translatedText: string
  detectedSourceLang: string
  provider: 'Google' | 'Azure' | 'LinguaHub'
}

export interface SupportedLanguage {
  code: string
  name: string
}

export const SUPPORTED_LANGUAGES: SupportedLanguage[] = [
  { code: 'uk', name: 'Ukrainian' },
  { code: 'en', name: 'English' },
  { code: 'es', name: 'Spanish' },
  { code: 'fr', name: 'French' },
  { code: 'de', name: 'German' },
  { code: 'zh', name: 'Chinese' },
  { code: 'ja', name: 'Japanese' },
  { code: 'ko', name: 'Korean' },
  { code: 'ar', name: 'Arabic' },
  { code: 'hi', name: 'Hindi' },
  { code: 'pt', name: 'Portuguese' },
]
