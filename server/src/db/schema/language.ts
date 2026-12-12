import { boolean, index, integer, jsonb, pgEnum, pgTable, real, serial, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';

import { users } from './auth';
import { books } from './books';

export const vocabularyCardStateEnum = pgEnum('vocabulary_card_state', ['new', 'learning', 'review', 'relearning']);
export const vocabularyGradeEnum = pgEnum('vocabulary_grade', ['again', 'hard', 'good', 'easy']);

export const vocabularyDecks = pgTable(
  'vocabulary_decks',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 120 }).notNull(),
    description: text('description'),
    kind: varchar('kind', { length: 16 }).notNull().default('custom'),
    sourceLang: varchar('source_lang', { length: 16 }).notNull().default('de'),
    targetLang: varchar('target_lang', { length: 16 }).notNull().default('uk'),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull()
      .$onUpdateFn(() => new Date()),
  },
  (t) => [
    uniqueIndex('vocabulary_decks_user_name_lang_uidx').on(t.userId, t.name, t.sourceLang),
    index('vocabulary_decks_user_lang_idx').on(t.userId, t.sourceLang),
  ],
);

export const vocabularyEntries = pgTable(
  'vocabulary_entries',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    deckId: integer('deck_id')
      .notNull()
      .references(() => vocabularyDecks.id, { onDelete: 'cascade' }),
    bookId: integer('book_id').references(() => books.id, { onDelete: 'set null' }),
    word: text('word').notNull(),
    normalizedWord: text('normalized_word').notNull(),
    lemma: text('lemma'),
    article: varchar('article', { length: 8 }),
    plural: text('plural'),
    translation: text('translation').notNull(),
    grammarNote: text('grammar_note'),
    explanation: text('explanation'),
    examples: jsonb('examples').$type<Array<{ sentence: string; translation: string }>>().default([]).notNull(),
    context: text('context'),
    sourceLang: varchar('source_lang', { length: 16 }).notNull().default('de'),
    targetLang: varchar('target_lang', { length: 16 }).notNull().default('uk'),
    state: vocabularyCardStateEnum('state').notNull().default('new'),
    learningStep: integer('learning_step').notNull().default(0),
    lapses: integer('lapses').notNull().default(0),
    easeFactor: real('ease_factor').notNull().default(2.5),
    intervalDays: integer('interval_days').notNull().default(0),
    repetitions: integer('repetitions').notNull().default(0),
    stability: real('stability'),
    difficulty: real('difficulty'),
    isSuspended: boolean('is_suspended').notNull().default(false),
    enrichmentStatus: varchar('enrichment_status', { length: 16 }).notNull().default('ready'),
    version: integer('version').notNull().default(1),
    nextReviewAt: timestamp('next_review_at', { withTimezone: true }),
    lastReviewedAt: timestamp('last_reviewed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull()
      .$onUpdateFn(() => new Date()),
  },
  (t) => [
    uniqueIndex('vocabulary_entries_user_deck_norm_target_uidx').on(t.userId, t.deckId, t.normalizedWord, t.targetLang),
    index('vocab_study_queue_idx').on(t.userId, t.isSuspended, t.state, t.nextReviewAt),
    index('vocab_deck_state_idx').on(t.userId, t.deckId, t.state, t.nextReviewAt),
    index('vocabulary_entries_deck_idx').on(t.deckId),
    index('vocabulary_entries_book_idx').on(t.bookId),
  ],
);

export const vocabularyReviewLogs = pgTable(
  'vocabulary_review_logs',
  {
    id: serial('id').primaryKey(),
    clientReviewId: uuid('client_review_id').notNull(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    entryId: integer('entry_id')
      .notNull()
      .references(() => vocabularyEntries.id, { onDelete: 'cascade' }),
    grade: vocabularyGradeEnum('grade').notNull(),
    prevState: vocabularyCardStateEnum('prev_state').notNull(),
    newState: vocabularyCardStateEnum('new_state').notNull(),
    prevLearningStep: integer('prev_learning_step').notNull().default(0),
    newLearningStep: integer('new_learning_step').notNull().default(0),
    prevIntervalDays: integer('prev_interval_days').notNull(),
    newIntervalDays: integer('new_interval_days').notNull(),
    prevEaseFactor: real('prev_ease_factor').notNull(),
    newEaseFactor: real('new_ease_factor').notNull(),
    prevRepetitions: integer('prev_repetitions').notNull(),
    newRepetitions: integer('new_repetitions').notNull(),
    prevLapses: integer('prev_lapses').notNull(),
    newLapses: integer('new_lapses').notNull(),
    prevNextReviewAt: timestamp('prev_next_review_at', { withTimezone: true }),
    newNextReviewAt: timestamp('new_next_review_at', { withTimezone: true }),
    prevLastReviewedAt: timestamp('prev_last_reviewed_at', { withTimezone: true }),
    durationMs: integer('duration_ms'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('vocab_review_logs_client_id_uidx').on(t.userId, t.clientReviewId),
    index('vocab_review_logs_user_date_idx').on(t.userId, t.reviewedAt),
    index('vocab_review_logs_entry_idx').on(t.entryId, t.reviewedAt, t.id),
  ],
);

export const vocabularySettings = pgTable('vocabulary_settings', {
  userId: integer('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  newCardsPerDay: integer('new_cards_per_day').notNull().default(20),
  maxReviewsPerDay: integer('max_reviews_per_day').notNull().default(100),
  learningStepsMinutes: jsonb('learning_steps_minutes').$type<number[]>().default([1, 10]).notNull(),
  relearningStepsMinutes: jsonb('relearning_steps_minutes').$type<number[]>().default([10]).notNull(),
  learnAheadMinutes: integer('learn_ahead_minutes').notNull().default(20),
  dayRolloverHour: integer('day_rollover_hour').notNull().default(4),
  timezone: varchar('timezone', { length: 64 }).notNull().default('Europe/Berlin'),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .notNull()
    .$onUpdateFn(() => new Date()),
});

export type VocabularyCardState = (typeof vocabularyCardStateEnum.enumValues)[number];
export type SrsGrade = (typeof vocabularyGradeEnum.enumValues)[number];
export type VocabularyDeck = typeof vocabularyDecks.$inferSelect;
export type NewVocabularyDeck = typeof vocabularyDecks.$inferInsert;
export type VocabularyEntry = typeof vocabularyEntries.$inferSelect;
export type NewVocabularyEntry = typeof vocabularyEntries.$inferInsert;
export type VocabularyReviewLog = typeof vocabularyReviewLogs.$inferSelect;
export type NewVocabularyReviewLog = typeof vocabularyReviewLogs.$inferInsert;
export type VocabularySettings = typeof vocabularySettings.$inferSelect;
