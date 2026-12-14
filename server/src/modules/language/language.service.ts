import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { basename } from 'node:path';
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { and, asc, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { DB } from '../../db';
import * as schema from '../../db/schema';
import {
  vocabularyDecks,
  vocabularyEntries,
  vocabularyReviewLogs,
  vocabularySettings,
  type VocabularyCardState,
  type VocabularyDeck,
  type VocabularyEntry,
  type VocabularySettings,
} from '../../db/schema/language';
import { TranslateDto } from './dto/translate.dto';
import type {
  CreateDeckDto,
  ImportVocabularyDto,
  ImportVocabularyItemDto,
  ListVocabularyQueryDto,
  ReviewVocabularyDto,
  SaveVocabularyDto,
  SrsGrade,
  StudyQueueQueryDto,
  UndoReviewQueryDto,
  UpdateDeckDto,
  UpdateVocabularySettingsDto,
} from './dto/vocabulary.dto';

export interface GatewayTranslateResponse {
  translation: string;
  lemma?: string;
  article?: string;
  plural?: string;
  grammar_note?: string;
  explanation?: string;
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

  private get studioUrl(): string {
    const raw = process.env.TRANSLATION_STUDIO_URL?.trim();
    return (raw && raw.length > 0 ? raw : 'http://192.168.88.198:8100').replace(/\/+$/, '');
  }

  private get studioHeaders(): Record<string, string> {
    const token = process.env.STUDIO_INTERNAL_TOKEN?.trim();
    return token ? { 'X-Internal-Token': token } : {};
  }

  async getStudioProfiles() {
    try {
      const res = await fetch(`${this.studioUrl}/api/profiles`, {
        signal: AbortSignal.timeout(5_000),
      });
      if (res.ok) return res.json();
    } catch {
      // Fallback if Studio is unreachable
    }
    return { default_profile: 'local_hybrid', items: [] };
  }

  async sendToStudio(fileId: number, body: Record<string, unknown>) {
    const [row] = await this.db
      .select({
        fileId: schema.bookFiles.id,
        absolutePath: schema.bookFiles.absolutePath,
      })
      .from(schema.bookFiles)
      .where(eq(schema.bookFiles.id, fileId))
      .limit(1);

    if (!row) {
      throw new NotFoundException(`Book file #${fileId} not found`);
    }

    const externalRef = `bookorbit:${fileId}`;
    const fallbackTitle = basename(row.absolutePath, '.pdf') || `BookOrbit #${fileId}`;
    const issueTitle = typeof body.issueTitle === 'string' && body.issueTitle.trim() ? body.issueTitle.trim() : fallbackTitle;
    const basePayload = {
      external_ref: externalRef,
      issue_title: issueTitle,
      source_lang: typeof body.sourceLang === 'string' ? body.sourceLang : 'de',
      target_lang: typeof body.targetLang === 'string' ? body.targetLang : 'uk',
      genre: typeof body.genre === 'string' ? body.genre : 'journalism',
      separate_project: Boolean(body.separateProject),
      auto_start: Boolean(body.autoStart),
      ...(typeof body.modelProfile === 'string' && body.modelProfile.trim() ? { model_profile: body.modelProfile.trim() } : {}),
    };

    if (typeof body.text === 'string' && body.text.trim().length > 0) {
      const res = await fetch(`${this.studioUrl}/api/internal/text-clips`, {
        method: 'POST',
        signal: AbortSignal.timeout(30_000),
        headers: { 'Content-Type': 'application/json', ...this.studioHeaders },
        body: JSON.stringify({ ...basePayload, text: body.text, title: body.title }),
      });
      if (!res.ok) {
        throw new BadGatewayException(`Translation Studio HTTP ${res.status}: ${await res.text().catch(() => '')}`);
      }
      return res.json();
    }

    const articles = Array.isArray(body.articles) ? body.articles : [];
    if (articles.length === 0) {
      throw new BadRequestException('Either text or articles must be provided');
    }

    const sendClips = () =>
      fetch(`${this.studioUrl}/api/internal/pdf-clips`, {
        method: 'POST',
        signal: AbortSignal.timeout(60_000),
        headers: { 'Content-Type': 'application/json', ...this.studioHeaders },
        body: JSON.stringify({ ...basePayload, articles }),
      });

    let res = await sendClips();
    if (res.status === 409) {
      const pdfBytes = await readFile(row.absolutePath);
      const form = new FormData();
      form.append('file', new Blob([pdfBytes], { type: 'application/pdf' }), `${fileId}.pdf`);
      const upRes = await fetch(`${this.studioUrl}/api/internal/projects/${encodeURIComponent(externalRef)}/source-pdf`, {
        method: 'POST',
        signal: AbortSignal.timeout(120_000),
        headers: this.studioHeaders,
        body: form,
      });
      if (!upRes.ok) {
        throw new BadGatewayException(`Translation Studio PDF upload HTTP ${upRes.status}: ${await upRes.text().catch(() => '')}`);
      }
      res = await sendClips();
    }

    if (!res.ok) {
      throw new BadGatewayException(`Translation Studio HTTP ${res.status}: ${await res.text().catch(() => '')}`);
    }
    return res.json();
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

  async ensureDefaultDeck(userId: number, sourceLang = 'de', targetLang = 'uk'): Promise<VocabularyDeck> {
    const normSource = sourceLang.trim().toLowerCase() || 'de';
    const normTarget = targetLang.trim().toLowerCase() || 'uk';
    const [existing] = await this.db
      .select()
      .from(vocabularyDecks)
      .where(and(eq(vocabularyDecks.userId, userId), eq(vocabularyDecks.sourceLang, normSource), eq(vocabularyDecks.isDefault, true)))
      .limit(1);

    if (existing) return existing;

    const [created] = await this.db
      .insert(vocabularyDecks)
      .values({
        userId,
        name: 'З книг',
        description: 'Слова, збережені під час читання книг',
        kind: 'custom',
        sourceLang: normSource,
        targetLang: normTarget,
        isDefault: true,
      })
      .onConflictDoUpdate({
        target: [vocabularyDecks.userId, vocabularyDecks.name, vocabularyDecks.sourceLang],
        set: { isDefault: true, updatedAt: new Date() },
      })
      .returning();

    return created;
  }

  async listDecks(
    userId: number,
    sourceLang?: string,
  ): Promise<{
    decks: Array<VocabularyDeck & { totalCount: number; dueCount: number }>;
    languages: string[];
  }> {
    await this.ensureDefaultDeck(userId, sourceLang || 'de', 'uk');

    const now = new Date();
    const deckConditions: SQL[] = [eq(vocabularyDecks.userId, userId)];
    if (sourceLang?.trim()) {
      deckConditions.push(eq(vocabularyDecks.sourceLang, sourceLang.trim().toLowerCase()));
    }

    const [decks, counts, langRows] = await Promise.all([
      this.db
        .select()
        .from(vocabularyDecks)
        .where(and(...deckConditions))
        .orderBy(desc(vocabularyDecks.isDefault), vocabularyDecks.kind, vocabularyDecks.name),
      this.db
        .select({
          deckId: vocabularyEntries.deckId,
          totalCount: sql<number>`count(*)::int`,
          dueCount: sql<number>`count(*) filter (where ${vocabularyEntries.nextReviewAt} <= ${now})::int`,
        })
        .from(vocabularyEntries)
        .where(eq(vocabularyEntries.userId, userId))
        .groupBy(vocabularyEntries.deckId),
      this.db.selectDistinct({ sourceLang: vocabularyDecks.sourceLang }).from(vocabularyDecks).where(eq(vocabularyDecks.userId, userId)),
    ]);

    const countMap = new Map(counts.map((c) => [c.deckId, c]));
    return {
      decks: decks.map((d) => ({
        ...d,
        totalCount: countMap.get(d.id)?.totalCount ?? 0,
        dueCount: countMap.get(d.id)?.dueCount ?? 0,
      })),
      languages: langRows.map((r) => r.sourceLang).sort(),
    };
  }

  async createDeck(userId: number, dto: CreateDeckDto): Promise<VocabularyDeck> {
    const [created] = await this.db
      .insert(vocabularyDecks)
      .values({
        userId,
        name: dto.name.trim(),
        description: dto.description?.trim() || null,
        kind: dto.kind ?? 'custom',
        sourceLang: (dto.sourceLang ?? 'de').trim().toLowerCase(),
        targetLang: (dto.targetLang ?? 'uk').trim().toLowerCase(),
        isDefault: false,
      })
      .returning();
    return created;
  }

  async updateDeck(userId: number, id: number, dto: UpdateDeckDto): Promise<VocabularyDeck> {
    const [updated] = await this.db
      .update(vocabularyDecks)
      .set({
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description.trim() || null } : {}),
        ...(dto.kind !== undefined ? { kind: dto.kind } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(vocabularyDecks.id, id), eq(vocabularyDecks.userId, userId)))
      .returning();

    if (!updated) {
      throw new NotFoundException(`Deck ${id} not found`);
    }
    return updated;
  }

  async deleteDeck(userId: number, id: number): Promise<{ deleted: true }> {
    const deleted = await this.db
      .delete(vocabularyDecks)
      .where(and(eq(vocabularyDecks.id, id), eq(vocabularyDecks.userId, userId), eq(vocabularyDecks.isDefault, false)))
      .returning({ id: vocabularyDecks.id });

    if (deleted.length === 0) {
      throw new NotFoundException(`Deck ${id} not found or is default`);
    }
    return { deleted: true };
  }

  async importDeckEntries(userId: number, deckId: number, dto: ImportVocabularyDto): Promise<{ imported: number }> {
    const [deck] = await this.db
      .select()
      .from(vocabularyDecks)
      .where(and(eq(vocabularyDecks.id, deckId), eq(vocabularyDecks.userId, userId)))
      .limit(1);

    if (!deck) {
      throw new NotFoundException(`Deck ${deckId} not found`);
    }

    const items = dto.items?.length ? dto.items : parseImportText(dto.rawText ?? '');
    if (items.length === 0) {
      throw new BadRequestException('No valid vocabulary entries found to import');
    }

    let imported = 0;
    for (const item of items) {
      const word = item.word.trim();
      const translation = item.translation.trim();
      if (!word || !translation) continue;

      await this.db
        .insert(vocabularyEntries)
        .values({
          userId,
          deckId: deck.id,
          word,
          normalizedWord: normalizeWord(word),
          lemma: item.lemma?.trim() || null,
          article: item.article?.trim().toLowerCase() || null,
          plural: item.plural?.trim() || null,
          translation,
          grammarNote: item.grammarNote?.trim() || null,
          context: item.context?.trim() || null,
          sourceLang: deck.sourceLang,
          targetLang: deck.targetLang,
        })
        .onConflictDoUpdate({
          target: [vocabularyEntries.userId, vocabularyEntries.deckId, vocabularyEntries.normalizedWord, vocabularyEntries.targetLang],
          set: {
            lemma: item.lemma?.trim() || null,
            article: item.article?.trim().toLowerCase() || null,
            plural: item.plural?.trim() || null,
            translation,
            grammarNote: item.grammarNote?.trim() || null,
            context: item.context?.trim() || null,
            updatedAt: new Date(),
          },
        });
      imported++;
    }

    return { imported };
  }

  async saveVocabulary(userId: number, dto: SaveVocabularyDto): Promise<VocabularyEntry> {
    const word = dto.word.trim();
    const targetLang = (dto.targetLang ?? 'uk').trim().toLowerCase();
    const sourceLang = (dto.sourceLang ?? 'de').trim().toLowerCase();

    let deckId = dto.deckId;
    if (deckId !== undefined) {
      const [deck] = await this.db
        .select({ id: vocabularyDecks.id })
        .from(vocabularyDecks)
        .where(and(eq(vocabularyDecks.id, deckId), eq(vocabularyDecks.userId, userId)))
        .limit(1);
      if (!deck) {
        throw new NotFoundException(`Deck ${deckId} not found`);
      }
    } else {
      const defaultDeck = await this.ensureDefaultDeck(userId, sourceLang, targetLang);
      deckId = defaultDeck.id;
    }

    const [entry] = await this.db
      .insert(vocabularyEntries)
      .values({
        userId,
        deckId,
        bookId: dto.bookId ?? null,
        word,
        normalizedWord: normalizeWord(word),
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
        target: [vocabularyEntries.userId, vocabularyEntries.deckId, vocabularyEntries.normalizedWord, vocabularyEntries.targetLang],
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
    const baseConditions: SQL[] = [eq(vocabularyEntries.userId, userId)];
    if (!query.includeSuspended) {
      baseConditions.push(eq(vocabularyEntries.isSuspended, false));
    }
    if (query.deckId !== undefined) {
      baseConditions.push(eq(vocabularyEntries.deckId, query.deckId));
    }
    if (query.sourceLang?.trim()) {
      baseConditions.push(eq(vocabularyEntries.sourceLang, query.sourceLang.trim().toLowerCase()));
    }
    if (query.bookId !== undefined) {
      baseConditions.push(eq(vocabularyEntries.bookId, query.bookId));
    }

    const listConditions: SQL[] = [...baseConditions];
    if (query.state) {
      listConditions.push(eq(vocabularyEntries.state, query.state));
    }
    if (query.dueOnly) {
      listConditions.push(lte(vocabularyEntries.nextReviewAt, now));
    }
    if (query.search?.trim()) {
      const pattern = `%${query.search.trim()}%`;
      listConditions.push(
        or(ilike(vocabularyEntries.word, pattern), ilike(vocabularyEntries.lemma, pattern), ilike(vocabularyEntries.translation, pattern))!,
      );
    }

    const whereClause = and(...listConditions);
    const dueWhereClause = and(...baseConditions, lte(vocabularyEntries.nextReviewAt, now));
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;

    const [items, totalRows, dueRows] = await Promise.all([
      this.db
        .select()
        .from(vocabularyEntries)
        .where(whereClause)
        .orderBy(query.dueOnly ? asc(vocabularyEntries.nextReviewAt) : desc(vocabularyEntries.createdAt))
        .limit(limit)
        .offset(offset),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(vocabularyEntries)
        .where(whereClause),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(vocabularyEntries)
        .where(dueWhereClause),
    ]);

    return {
      items,
      total: totalRows[0]?.count ?? 0,
      dueCount: dueRows[0]?.count ?? 0,
    };
  }

  async getVocabularySettings(userId: number): Promise<VocabularySettings> {
    const [existing] = await this.db.select().from(vocabularySettings).where(eq(vocabularySettings.userId, userId)).limit(1);

    if (existing) return existing;

    const [created] = await this.db.insert(vocabularySettings).values({ userId }).onConflictDoNothing().returning();

    if (created) return created;

    const [reloaded] = await this.db.select().from(vocabularySettings).where(eq(vocabularySettings.userId, userId)).limit(1);
    return reloaded;
  }

  async updateVocabularySettings(userId: number, dto: UpdateVocabularySettingsDto): Promise<VocabularySettings> {
    await this.getVocabularySettings(userId);
    const [updated] = await this.db
      .update(vocabularySettings)
      .set({
        ...(dto.newCardsPerDay !== undefined ? { newCardsPerDay: dto.newCardsPerDay } : {}),
        ...(dto.maxReviewsPerDay !== undefined ? { maxReviewsPerDay: dto.maxReviewsPerDay } : {}),
        ...(dto.learningStepsMinutes !== undefined ? { learningStepsMinutes: dto.learningStepsMinutes } : {}),
        ...(dto.relearningStepsMinutes !== undefined ? { relearningStepsMinutes: dto.relearningStepsMinutes } : {}),
        ...(dto.learnAheadMinutes !== undefined ? { learnAheadMinutes: dto.learnAheadMinutes } : {}),
        ...(dto.dayRolloverHour !== undefined ? { dayRolloverHour: dto.dayRolloverHour } : {}),
        ...(dto.timezone !== undefined ? { timezone: dto.timezone.trim() || 'Europe/Berlin' } : {}),
        updatedAt: new Date(),
      })
      .where(eq(vocabularySettings.userId, userId))
      .returning();
    return updated;
  }

  private async buildStudyQueueState(
    db: NodePgDatabase<typeof schema>,
    userId: number,
    scope: { deckId?: number; sourceLang?: string; bookId?: number; extraNew?: number; limit?: number },
  ) {
    const now = new Date();
    const settings = await this.getVocabularySettings(userId);
    const dayStart = getStudyDayStart(now, settings.dayRolloverHour, settings.timezone);
    const learnAheadEnd = new Date(now.getTime() + settings.learnAheadMinutes * 60_000);

    const scopeConds: SQL[] = [eq(vocabularyEntries.userId, userId), eq(vocabularyEntries.isSuspended, false)];
    if (scope.deckId !== undefined) scopeConds.push(eq(vocabularyEntries.deckId, scope.deckId));
    if (scope.sourceLang?.trim()) scopeConds.push(eq(vocabularyEntries.sourceLang, scope.sourceLang.trim().toLowerCase()));
    if (scope.bookId !== undefined) scopeConds.push(eq(vocabularyEntries.bookId, scope.bookId));

    const [doneNewRows, doneReviewRows, doneTotalRows, learningItems, reviewItems, newItemsAll, learningCntRows, reviewCntRows, newCntRows] =
      await Promise.all([
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(vocabularyReviewLogs)
          .where(
            and(eq(vocabularyReviewLogs.userId, userId), eq(vocabularyReviewLogs.prevState, 'new'), gte(vocabularyReviewLogs.reviewedAt, dayStart)),
          ),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(vocabularyReviewLogs)
          .where(
            and(
              eq(vocabularyReviewLogs.userId, userId),
              eq(vocabularyReviewLogs.prevState, 'review'),
              gte(vocabularyReviewLogs.reviewedAt, dayStart),
            ),
          ),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(vocabularyReviewLogs)
          .where(and(eq(vocabularyReviewLogs.userId, userId), gte(vocabularyReviewLogs.reviewedAt, dayStart))),
        db
          .select()
          .from(vocabularyEntries)
          .where(and(...scopeConds, inArray(vocabularyEntries.state, ['learning', 'relearning']), lte(vocabularyEntries.nextReviewAt, learnAheadEnd)))
          .orderBy(asc(vocabularyEntries.nextReviewAt), asc(vocabularyEntries.id))
          .limit(scope.limit ?? 50),
        db
          .select()
          .from(vocabularyEntries)
          .where(and(...scopeConds, eq(vocabularyEntries.state, 'review'), lte(vocabularyEntries.nextReviewAt, now)))
          .orderBy(asc(vocabularyEntries.nextReviewAt), asc(vocabularyEntries.id))
          .limit(scope.limit ?? 50),
        db
          .select()
          .from(vocabularyEntries)
          .where(and(...scopeConds, eq(vocabularyEntries.state, 'new')))
          .orderBy(asc(vocabularyEntries.id))
          .limit(scope.limit ?? 50),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(vocabularyEntries)
          .where(
            and(...scopeConds, inArray(vocabularyEntries.state, ['learning', 'relearning']), lte(vocabularyEntries.nextReviewAt, learnAheadEnd)),
          ),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(vocabularyEntries)
          .where(and(...scopeConds, eq(vocabularyEntries.state, 'review'), lte(vocabularyEntries.nextReviewAt, now))),
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(vocabularyEntries)
          .where(and(...scopeConds, eq(vocabularyEntries.state, 'new'))),
      ]);

    const doneNewToday = doneNewRows[0]?.count ?? 0;
    const doneReviewToday = doneReviewRows[0]?.count ?? 0;
    const doneToday = doneTotalRows[0]?.count ?? 0;

    const newQuota = Math.max(0, settings.newCardsPerDay + (scope.extraNew ?? 0) - doneNewToday);
    const reviewQuota = Math.max(0, settings.maxReviewsPerDay - doneReviewToday);

    const cappedReview = reviewItems.slice(0, reviewQuota);
    const cappedNew = newItemsAll.slice(0, newQuota);

    const items = [...learningItems, ...cappedReview, ...cappedNew].slice(0, scope.limit ?? 50);
    const counts = {
      learning: learningCntRows[0]?.count ?? 0,
      review: Math.min(reviewCntRows[0]?.count ?? 0, reviewQuota),
      newRemaining: Math.min(newCntRows[0]?.count ?? 0, newQuota),
      doneToday,
    };

    const first = items[0];
    const intervalPreviews = first ? buildIntervalPreviews(first, settings, now) : null;

    return { items, counts, settings, intervalPreviews };
  }

  async getStudyQueue(userId: number, query: StudyQueueQueryDto) {
    return this.buildStudyQueueState(this.db, userId, query);
  }

  async reviewVocabulary(userId: number, id: number, dto: ReviewVocabularyDto) {
    const settings = await this.getVocabularySettings(userId);
    const clientReviewId = dto.clientReviewId ?? randomUUID();

    return this.db.transaction(async (tx) => {
      const [existingLog] = await tx
        .select()
        .from(vocabularyReviewLogs)
        .where(and(eq(vocabularyReviewLogs.userId, userId), eq(vocabularyReviewLogs.clientReviewId, clientReviewId)))
        .limit(1);

      if (existingLog) {
        const [entry] = await tx
          .select()
          .from(vocabularyEntries)
          .where(and(eq(vocabularyEntries.id, existingLog.entryId), eq(vocabularyEntries.userId, userId)))
          .limit(1);
        const queueState = await this.buildStudyQueueState(tx, userId, dto);
        return { entry, reviewLogId: existingLog.id, idempotentReplay: true, ...queueState };
      }

      const [existing] = await tx
        .select()
        .from(vocabularyEntries)
        .where(and(eq(vocabularyEntries.id, id), eq(vocabularyEntries.userId, userId)))
        .limit(1);

      if (!existing) {
        throw new NotFoundException(`Vocabulary entry ${id} not found`);
      }

      if (dto.expectedVersion !== undefined && existing.version !== dto.expectedVersion) {
        throw new ConflictException(`Version mismatch for vocabulary entry ${id}`);
      }

      const now = new Date();
      const next = computeSrsSchedule(existing, dto.grade, settings, now);

      const [updated] = await tx
        .update(vocabularyEntries)
        .set({
          state: next.state,
          learningStep: next.learningStep,
          lapses: next.lapses,
          easeFactor: next.easeFactor,
          intervalDays: next.intervalDays,
          repetitions: next.repetitions,
          nextReviewAt: next.nextReviewAt,
          lastReviewedAt: now,
          version: existing.version + 1,
          updatedAt: now,
        })
        .where(and(eq(vocabularyEntries.id, id), eq(vocabularyEntries.userId, userId)))
        .returning();

      const [log] = await tx
        .insert(vocabularyReviewLogs)
        .values({
          clientReviewId,
          userId,
          entryId: id,
          grade: dto.grade,
          prevState: existing.state,
          newState: next.state,
          prevLearningStep: existing.learningStep,
          newLearningStep: next.learningStep,
          prevIntervalDays: existing.intervalDays,
          newIntervalDays: next.intervalDays,
          prevEaseFactor: existing.easeFactor,
          newEaseFactor: next.easeFactor,
          prevRepetitions: existing.repetitions,
          newRepetitions: next.repetitions,
          prevLapses: existing.lapses,
          newLapses: next.lapses,
          prevNextReviewAt: existing.nextReviewAt,
          newNextReviewAt: next.nextReviewAt,
          prevLastReviewedAt: existing.lastReviewedAt,
          durationMs: dto.durationMs ?? null,
          reviewedAt: now,
        })
        .returning({ id: vocabularyReviewLogs.id });

      const queueState = await this.buildStudyQueueState(tx, userId, dto);
      return { entry: updated, reviewLogId: log.id, idempotentReplay: false, ...queueState };
    });
  }

  async undoReview(userId: number, logId: number, query: UndoReviewQueryDto) {
    return this.db.transaction(async (tx) => {
      const [log] = await tx
        .select()
        .from(vocabularyReviewLogs)
        .where(and(eq(vocabularyReviewLogs.id, logId), eq(vocabularyReviewLogs.userId, userId)))
        .limit(1);

      if (!log) {
        throw new NotFoundException(`Review log ${logId} not found`);
      }

      const [restored] = await tx
        .update(vocabularyEntries)
        .set({
          state: log.prevState,
          learningStep: log.prevLearningStep,
          intervalDays: log.prevIntervalDays,
          easeFactor: log.prevEaseFactor,
          repetitions: log.prevRepetitions,
          lapses: log.prevLapses,
          nextReviewAt: log.prevNextReviewAt,
          lastReviewedAt: log.prevLastReviewedAt,
          version: sql`${vocabularyEntries.version} + 1`,
          updatedAt: new Date(),
        })
        .where(and(eq(vocabularyEntries.id, log.entryId), eq(vocabularyEntries.userId, userId)))
        .returning();

      await tx.delete(vocabularyReviewLogs).where(eq(vocabularyReviewLogs.id, logId));
      const queueState = await this.buildStudyQueueState(tx, userId, query);
      return { entry: restored, ...queueState };
    });
  }

  async enrichVocabulary(userId: number, id: number): Promise<VocabularyEntry> {
    const [existing] = await this.db
      .select()
      .from(vocabularyEntries)
      .where(and(eq(vocabularyEntries.id, id), eq(vocabularyEntries.userId, userId)))
      .limit(1);

    if (!existing) {
      throw new NotFoundException(`Vocabulary entry ${id} not found`);
    }

    const res = await this.translate({
      text: existing.word,
      context: existing.context ?? undefined,
      from: existing.sourceLang,
      to: existing.targetLang,
      mode: 'deep',
    });

    const [updated] = await this.db
      .update(vocabularyEntries)
      .set({
        explanation: res.explanation?.trim() || existing.explanation,
        grammarNote: existing.grammarNote || res.grammar_note?.trim() || null,
        article: existing.article || res.article?.trim().toLowerCase() || null,
        lemma: existing.lemma || res.lemma?.trim() || null,
        plural: existing.plural || res.plural?.trim() || null,
        enrichmentStatus: 'ready',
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

function normalizeWord(word: string): string {
  return word.trim().replace(/\s+/g, ' ').toLowerCase();
}

function getStudyDayStart(now: Date, rolloverHour: number, _timezone: string): Date {
  const d = new Date(now);
  if (d.getHours() < rolloverHour) {
    d.setDate(d.getDate() - 1);
  }
  d.setHours(rolloverHour, 0, 0, 0);
  return d;
}

interface SrsScheduleResult {
  state: VocabularyCardState;
  learningStep: number;
  lapses: number;
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
  nextReviewAt: Date;
}

function computeSrsSchedule(
  card: Pick<VocabularyEntry, 'state' | 'learningStep' | 'lapses' | 'easeFactor' | 'intervalDays' | 'repetitions'>,
  grade: SrsGrade,
  settings: Pick<VocabularySettings, 'learningStepsMinutes' | 'relearningStepsMinutes'>,
  now: Date,
): SrsScheduleResult {
  const DAY_MS = 86_400_000;
  const MIN_MS = 60_000;
  const nowMs = now.getTime();
  const learningSteps = settings.learningStepsMinutes.length ? settings.learningStepsMinutes : [1, 10];
  const relearningSteps = settings.relearningStepsMinutes.length ? settings.relearningStepsMinutes : [10];

  if (card.state === 'new' || card.state === 'learning') {
    const step = card.state === 'new' ? 0 : card.learningStep;
    if (grade === 'again') {
      const mins = learningSteps[0] ?? 1;
      return {
        state: 'learning',
        learningStep: 0,
        lapses: card.lapses,
        easeFactor: card.easeFactor,
        intervalDays: 0,
        repetitions: card.repetitions,
        nextReviewAt: new Date(nowMs + mins * MIN_MS),
      };
    }
    if (grade === 'hard') {
      const cur = learningSteps[step] ?? learningSteps[0] ?? 1;
      const nxt = learningSteps[Math.min(step + 1, learningSteps.length - 1)] ?? cur;
      const mins = Math.max(1, Math.round((cur + nxt) / 2));
      return {
        state: 'learning',
        learningStep: step,
        lapses: card.lapses,
        easeFactor: card.easeFactor,
        intervalDays: 0,
        repetitions: card.repetitions,
        nextReviewAt: new Date(nowMs + mins * MIN_MS),
      };
    }
    if (grade === 'good') {
      const nextStep = step + 1;
      if (nextStep < learningSteps.length) {
        return {
          state: 'learning',
          learningStep: nextStep,
          lapses: card.lapses,
          easeFactor: card.easeFactor,
          intervalDays: 0,
          repetitions: card.repetitions,
          nextReviewAt: new Date(nowMs + learningSteps[nextStep] * MIN_MS),
        };
      }
      return {
        state: 'review',
        learningStep: 0,
        lapses: card.lapses,
        easeFactor: card.easeFactor,
        intervalDays: 1,
        repetitions: card.repetitions + 1,
        nextReviewAt: new Date(nowMs + 1 * DAY_MS),
      };
    }
    // easy -> graduate immediately to 4 days
    return {
      state: 'review',
      learningStep: 0,
      lapses: card.lapses,
      easeFactor: Number((card.easeFactor + 0.15).toFixed(2)),
      intervalDays: 4,
      repetitions: card.repetitions + 1,
      nextReviewAt: new Date(nowMs + 4 * DAY_MS),
    };
  }

  if (card.state === 'relearning') {
    const step = card.learningStep;
    if (grade === 'again') {
      const mins = relearningSteps[0] ?? 10;
      return {
        state: 'relearning',
        learningStep: 0,
        lapses: card.lapses,
        easeFactor: card.easeFactor,
        intervalDays: card.intervalDays,
        repetitions: card.repetitions,
        nextReviewAt: new Date(nowMs + mins * MIN_MS),
      };
    }
    if (grade === 'hard') {
      const mins = Math.max(1, Math.round((relearningSteps[step] ?? 10) * 1.5));
      return {
        state: 'relearning',
        learningStep: step,
        lapses: card.lapses,
        easeFactor: card.easeFactor,
        intervalDays: card.intervalDays,
        repetitions: card.repetitions,
        nextReviewAt: new Date(nowMs + mins * MIN_MS),
      };
    }
    const nextStep = step + 1;
    if (grade === 'good' && nextStep < relearningSteps.length) {
      return {
        state: 'relearning',
        learningStep: nextStep,
        lapses: card.lapses,
        easeFactor: card.easeFactor,
        intervalDays: card.intervalDays,
        repetitions: card.repetitions,
        nextReviewAt: new Date(nowMs + relearningSteps[nextStep] * MIN_MS),
      };
    }
    const gradDays = Math.max(1, Math.round(card.intervalDays * (grade === 'easy' ? 0.75 : 0.5)));
    return {
      state: 'review',
      learningStep: 0,
      lapses: card.lapses,
      easeFactor: card.easeFactor,
      intervalDays: gradDays,
      repetitions: card.repetitions + 1,
      nextReviewAt: new Date(nowMs + gradDays * DAY_MS),
    };
  }

  // state === 'review'
  if (grade === 'again') {
    const mins = relearningSteps[0] ?? 10;
    return {
      state: 'relearning',
      learningStep: 0,
      lapses: card.lapses + 1,
      easeFactor: Math.max(1.3, Number((card.easeFactor - 0.2).toFixed(2))),
      intervalDays: Math.max(1, Math.round(card.intervalDays * 0.5)),
      repetitions: card.repetitions,
      nextReviewAt: new Date(nowMs + mins * MIN_MS),
    };
  }

  const prevInt = Math.max(1, card.intervalDays);
  if (grade === 'hard') {
    const intervalDays = Math.max(prevInt + 1, Math.round(prevInt * 1.2));
    return {
      state: 'review',
      learningStep: 0,
      lapses: card.lapses,
      easeFactor: Math.max(1.3, Number((card.easeFactor - 0.15).toFixed(2))),
      intervalDays,
      repetitions: card.repetitions + 1,
      nextReviewAt: new Date(nowMs + intervalDays * DAY_MS),
    };
  }
  if (grade === 'good') {
    const intervalDays = Math.max(prevInt + 1, Math.round(prevInt * card.easeFactor));
    return {
      state: 'review',
      learningStep: 0,
      lapses: card.lapses,
      easeFactor: card.easeFactor,
      intervalDays,
      repetitions: card.repetitions + 1,
      nextReviewAt: new Date(nowMs + intervalDays * DAY_MS),
    };
  }
  const intervalDays = Math.max(4, Math.round(prevInt * card.easeFactor * 1.3));
  return {
    state: 'review',
    learningStep: 0,
    lapses: card.lapses,
    easeFactor: Number((card.easeFactor + 0.15).toFixed(2)),
    intervalDays,
    repetitions: card.repetitions + 1,
    nextReviewAt: new Date(nowMs + intervalDays * DAY_MS),
  };
}

function formatIntervalLabel(nextReviewAt: Date, now: Date): string {
  const diffMin = Math.max(1, Math.round((nextReviewAt.getTime() - now.getTime()) / 60_000));
  if (diffMin < 60) return `${diffMin} хв`;
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) return `${diffHours} год`;
  const diffDays = Math.round(diffHours / 24);
  return `${diffDays} дн`;
}

function buildIntervalPreviews(
  card: Pick<VocabularyEntry, 'state' | 'learningStep' | 'lapses' | 'easeFactor' | 'intervalDays' | 'repetitions'>,
  settings: Pick<VocabularySettings, 'learningStepsMinutes' | 'relearningStepsMinutes'>,
  now: Date,
): Record<SrsGrade, string> {
  return {
    again: formatIntervalLabel(computeSrsSchedule(card, 'again', settings, now).nextReviewAt, now),
    hard: formatIntervalLabel(computeSrsSchedule(card, 'hard', settings, now).nextReviewAt, now),
    good: formatIntervalLabel(computeSrsSchedule(card, 'good', settings, now).nextReviewAt, now),
    easy: formatIntervalLabel(computeSrsSchedule(card, 'easy', settings, now).nextReviewAt, now),
  };
}

function parseImportText(rawText: string): ImportVocabularyItemDto[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as Array<Record<string, unknown>>;
      if (Array.isArray(parsed)) {
        return parsed
          .filter((item) => typeof item.word === 'string' && typeof item.translation === 'string')
          .map((item) => ({
            word: String(item.word),
            translation: String(item.translation),
            article: typeof item.article === 'string' ? item.article : undefined,
            lemma: typeof item.lemma === 'string' ? item.lemma : undefined,
            plural: typeof item.plural === 'string' ? item.plural : undefined,
            grammarNote: typeof item.grammarNote === 'string' ? item.grammarNote : undefined,
            context: typeof item.context === 'string' ? item.context : undefined,
          }));
      }
    } catch {
      // Fall through to line-based parsing
    }
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

  const result: ImportVocabularyItemDto[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const sep = line.includes('\t') ? '\t' : line.includes(';') ? ';' : ',';
    const cols = line.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
    if (cols.length < 2) continue;
    if (i === 0 && cols[0].toLowerCase() === 'word' && cols[1].toLowerCase() === 'translation') continue;
    result.push({
      word: cols[0],
      translation: cols[1],
      article: cols[2] || undefined,
      lemma: cols[3] || undefined,
      plural: cols[4] || undefined,
      grammarNote: cols[5] || undefined,
      context: cols[6] || undefined,
    });
  }
  return result;
}
