import { api } from '@/lib/api'
import type { LanguageHealthResponse, LanguageTranslateRequest, LanguageTranslateResponse } from '../types'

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
