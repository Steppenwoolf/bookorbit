import { BadGatewayException, Injectable, ServiceUnavailableException } from '@nestjs/common';

import { TranslateDto } from './dto/translate.dto';

export interface GatewayTranslateResponse {
  translation: string;
  lemma?: string;
  article?: string;
  plural?: string;
  grammar_note?: string;
  provider: 'deepl' | 'google' | 'lm_studio';
  cached: boolean;
  fallback: boolean;
}

export interface GatewayHealthResponse {
  status: string;
  lmStudioOnline: boolean;
  lmStudioModel?: string;
  deeplConfigured: boolean;
  cacheCount: number;
}

@Injectable()
export class LanguageService {
  private get gatewayUrl(): string {
    const raw = process.env.TRANSLATION_GATEWAY_URL?.trim();
    return (raw && raw.length > 0 ? raw : 'http://192.168.88.198:8086').replace(/\/+$/, '');
  }

  async translate(dto: TranslateDto): Promise<GatewayTranslateResponse> {
    let response: Response;
    try {
      response = await fetch(`${this.gatewayUrl}/v1/translate`, {
        method: 'POST',
        signal: AbortSignal.timeout(60_000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: dto.text,
          context: dto.context,
          from: dto.from ?? 'auto',
          to: dto.to ?? 'uk',
          mode: dto.mode ?? 'auto',
        }),
      });
    } catch (err) {
      throw new ServiceUnavailableException(`Translation gateway unreachable: ${String(err)}`);
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      if (response.status === 503) {
        throw new ServiceUnavailableException(detail || 'All translation providers unavailable');
      }
      throw new BadGatewayException(`Translation gateway HTTP ${response.status}: ${detail}`);
    }

    return (await response.json()) as GatewayTranslateResponse;
  }

  async health(): Promise<GatewayHealthResponse> {
    let response: Response;
    try {
      response = await fetch(`${this.gatewayUrl}/v1/health`, {
        method: 'GET',
        signal: AbortSignal.timeout(3_000),
      });
    } catch (err) {
      throw new ServiceUnavailableException(`Translation gateway unreachable: ${String(err)}`);
    }

    if (!response.ok) {
      throw new BadGatewayException(`Translation gateway health HTTP ${response.status}`);
    }

    return (await response.json()) as GatewayHealthResponse;
  }
}
