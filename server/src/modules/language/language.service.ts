import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { BadGatewayException, BadRequestException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { and, desc, eq, ilike, lte, or, sql, type SQL } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import { DB } from '../../db';
import * as schema from '../../db/schema';
import { vocabularyDecks, vocabularyEntries, type VocabularyDeck, type VocabularyEntry } from '../../db/schema/language';
import { TranslateDto } from './dto/translate.dto';
import type {
  CreateDeckDto,
  ImportVocabularyDto,
  ImportVocabularyItemDto,
  ListVocabularyQueryDto,
  ReviewVocabularyDto,
  SaveVocabularyDto,
  SrsGrade,
  UpdateDeckDto,
} from './dto/vocabulary.dto';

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

  private get studioUrl(): string {
    const raw = process.env.TRANSLATION_STUDIO_URL?.trim();
    return (raw && raw.length > 0 ? raw : 'http://192.168.88.198:8100').replace(/\/+$/, '');
  }

  private get studioHeaders(): Record<string, string> {
    const token = process.env.STUDIO_INTERNAL_TOKEN?.trim();
    return token ? { 'X-Internal-Token': token } : {};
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
          target: [vocabularyEntries.userId, vocabularyEntries.deckId, vocabularyEntries.word, vocabularyEntries.targetLang],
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
        target: [vocabularyEntries.userId, vocabularyEntries.deckId, vocabularyEntries.word, vocabularyEntries.targetLang],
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
    if (query.deckId !== undefined) {
      conditions.push(eq(vocabularyEntries.deckId, query.deckId));
    }
    if (query.sourceLang?.trim()) {
      conditions.push(eq(vocabularyEntries.sourceLang, query.sourceLang.trim().toLowerCase()));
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
  const HOUR_MS = 3_600_000;

  if (grade === 'again') {
    return {
      easeFactor: Math.max(1.3, Number((prevEase - 0.2).toFixed(2))),
      intervalDays: 0,
      repetitions: 0,
      nextReviewAt: new Date(now + 2 * 60_000),
    };
  }

  let easeFactor = prevEase;
  let intervalDays: number;
  const repetitions = prevReps + 1;

  if (grade === 'hard') {
    easeFactor = Math.max(1.3, Number((prevEase - 0.15).toFixed(2)));
    intervalDays = 0;
    return {
      easeFactor,
      intervalDays,
      repetitions,
      nextReviewAt: new Date(now + 10 * 60_000),
    };
  }

  if (grade === 'good') {
    intervalDays = prevReps === 0 ? 1 : prevReps === 1 ? 6 : Math.round(prevInterval * prevEase);
    return {
      easeFactor,
      intervalDays,
      repetitions,
      nextReviewAt: new Date(now + 12 * HOUR_MS),
    };
  }

  easeFactor = Number((prevEase + 0.1).toFixed(2));
  const base = prevReps === 0 ? 3 : prevReps === 1 ? 6 : prevInterval * prevEase;
  intervalDays = Math.max(1, Math.round(base * 1.3));
  return {
    easeFactor,
    intervalDays,
    repetitions,
    nextReviewAt: new Date(now + 72 * HOUR_MS),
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
