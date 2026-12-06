import { BadGatewayException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { and, desc, eq, ilike, lte, or, sql, type SQL } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { DB } from '../../db';
import * as schema from '../../db/schema';
import { vocabularyEntries, type VocabularyEntry } from '../../db/schema/language';
import { TranslateDto } from './dto/translate.dto';
import type { ListVocabularyQueryDto, ReviewVocabularyDto, SaveVocabularyDto, SrsGrade } from './dto/vocabulary.dto';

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
  constructor(@Inject(DB) private readonly db: NodePgDatabase<typeof schema>) {}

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

  async saveVocabulary(userId: number, dto: SaveVocabularyDto): Promise<VocabularyEntry> {
    const word = dto.word.trim();
    const targetLang = (dto.targetLang ?? 'uk').trim().toLowerCase();
    const sourceLang = (dto.sourceLang ?? 'de').trim().toLowerCase();

    const [entry] = await this.db
      .insert(vocabularyEntries)
      .values({
        userId,
        bookId: dto.bookId ?? null,
        word,
        lemma: dto.lemma?.trim() || null,
        article: dto.article?.trim().toLowerCase() || null,
        plural: dto.plural?.trim() || null,
        translation: dto.translation.trim(),
        grammarNote: dto.grammarNote?.trim() || null,
        context: dto.context?.trim() || null,
        sourceLang,
        targetLang,
      })
      .onConflictDoUpdate({
        target: [vocabularyEntries.userId, vocabularyEntries.word, vocabularyEntries.targetLang],
        set: {
          bookId: dto.bookId ?? undefined,
          lemma: dto.lemma?.trim() || null,
          article: dto.article?.trim().toLowerCase() || null,
          plural: dto.plural?.trim() || null,
          translation: dto.translation.trim(),
          grammarNote: dto.grammarNote?.trim() || null,
          context: dto.context?.trim() || null,
          updatedAt: new Date(),
        },
      })
      .returning();

    return entry;
  }

  async listVocabulary(userId: number, query: ListVocabularyQueryDto): Promise<{ items: VocabularyEntry[]; total: number; dueCount: number }> {
    const now = new Date();
    const conditions: SQL[] = [eq(vocabularyEntries.userId, userId)];

    if (query.dueOnly) {
      conditions.push(lte(vocabularyEntries.nextReviewAt, now));
    }
    if (query.bookId !== undefined) {
      conditions.push(eq(vocabularyEntries.bookId, query.bookId));
    }
    if (query.search?.trim()) {
      const pattern = `%${query.search.trim()}%`;
      conditions.push(
        or(ilike(vocabularyEntries.word, pattern), ilike(vocabularyEntries.lemma, pattern), ilike(vocabularyEntries.translation, pattern))!,
      );
    }

    const whereClause = and(...conditions);
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;

    const [items, totalRows, dueRows] = await Promise.all([
      this.db
        .select()
        .from(vocabularyEntries)
        .where(whereClause)
        .orderBy(query.dueOnly ? vocabularyEntries.nextReviewAt : desc(vocabularyEntries.createdAt))
        .limit(limit)
        .offset(offset),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(vocabularyEntries)
        .where(whereClause),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(vocabularyEntries)
        .where(and(eq(vocabularyEntries.userId, userId), lte(vocabularyEntries.nextReviewAt, now))),
    ]);

    return {
      items,
      total: totalRows[0]?.count ?? 0,
      dueCount: dueRows[0]?.count ?? 0,
    };
  }

  async reviewVocabulary(userId: number, id: number, dto: ReviewVocabularyDto): Promise<VocabularyEntry> {
    const [existing] = await this.db
      .select()
      .from(vocabularyEntries)
      .where(and(eq(vocabularyEntries.id, id), eq(vocabularyEntries.userId, userId)))
      .limit(1);

    if (!existing) {
      throw new NotFoundException(`Vocabulary entry ${id} not found`);
    }

    const { easeFactor, intervalDays, repetitions, nextReviewAt } = computeSm2(
      existing.easeFactor,
      existing.intervalDays,
      existing.repetitions,
      dto.grade,
    );

    const [updated] = await this.db
      .update(vocabularyEntries)
      .set({
        easeFactor,
        intervalDays,
        repetitions,
        nextReviewAt,
        lastReviewedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(vocabularyEntries.id, id), eq(vocabularyEntries.userId, userId)))
      .returning();

    return updated;
  }

  async deleteVocabulary(userId: number, id: number): Promise<{ deleted: true }> {
    const deleted = await this.db
      .delete(vocabularyEntries)
      .where(and(eq(vocabularyEntries.id, id), eq(vocabularyEntries.userId, userId)))
      .returning({ id: vocabularyEntries.id });

    if (deleted.length === 0) {
      throw new NotFoundException(`Vocabulary entry ${id} not found`);
    }

    return { deleted: true };
  }
}

function computeSm2(
  prevEase: number,
  prevInterval: number,
  prevReps: number,
  grade: SrsGrade,
): { easeFactor: number; intervalDays: number; repetitions: number; nextReviewAt: Date } {
  const now = Date.now();
  const DAY_MS = 86_400_000;

  if (grade === 'again') {
    return {
      easeFactor: Math.max(1.3, Number((prevEase - 0.2).toFixed(2))),
      intervalDays: 0,
      repetitions: 0,
      nextReviewAt: new Date(now + 10 * 60_000),
    };
  }

  let easeFactor = prevEase;
  let intervalDays: number;
  const repetitions = prevReps + 1;

  if (grade === 'hard') {
    easeFactor = Math.max(1.3, Number((prevEase - 0.15).toFixed(2)));
    intervalDays = prevReps === 0 ? 1 : Math.max(1, Math.round(prevInterval * 1.2));
  } else if (grade === 'good') {
    intervalDays = prevReps === 0 ? 1 : prevReps === 1 ? 6 : Math.round(prevInterval * prevEase);
  } else {
    easeFactor = Number((prevEase + 0.1).toFixed(2));
    const base = prevReps === 0 ? 3 : prevReps === 1 ? 6 : prevInterval * prevEase;
    intervalDays = Math.max(1, Math.round(base * 1.3));
  }

  return {
    easeFactor,
    intervalDays,
    repetitions,
    nextReviewAt: new Date(now + intervalDays * DAY_MS),
  };
}
