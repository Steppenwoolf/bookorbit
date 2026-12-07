import type { LanguageProvider, TranslateMode } from '../types'

const PREFS_STORAGE_KEY = 'bookorbit.language.prefs'

export interface LanguagePrefs {
  targetLang: string
  mode: TranslateMode
  selectedDeckId?: number
}

const DEFAULT_PREFS: LanguagePrefs = {
  targetLang: 'uk',
  mode: 'auto',
}

export function loadLanguagePrefs(): LanguagePrefs {
  if (typeof window === 'undefined') return { ...DEFAULT_PREFS }
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_PREFS }
    const parsed = JSON.parse(raw) as Partial<LanguagePrefs>
    const targetLang = typeof parsed.targetLang === 'string' && parsed.targetLang.trim() ? parsed.targetLang.trim() : 'uk'
    const mode: TranslateMode = parsed.mode === 'auto' || parsed.mode === 'fast' || parsed.mode === 'deep' ? parsed.mode : 'auto'
    const selectedDeckId = typeof parsed.selectedDeckId === 'number' && parsed.selectedDeckId > 0 ? parsed.selectedDeckId : undefined
    return { targetLang, mode, selectedDeckId }
  } catch {
    return { ...DEFAULT_PREFS }
  }
}

export function saveLanguagePrefs(patch: Partial<LanguagePrefs>): LanguagePrefs {
  const next = { ...loadLanguagePrefs(), ...patch }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next))
    } catch {
      // Ignore storage quota errors
    }
  }
  return next
}

export function formatProviderLabel(provider: LanguageProvider | undefined): string {
  switch (provider) {
    case 'lm_studio':
      return 'LM Studio (hy-mt3-7b)'
    case 'deepl':
      return 'DeepL'
    case 'google':
      return 'Google'
    default:
      return ''
  }
}
