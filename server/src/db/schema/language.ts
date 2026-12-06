import { index, integer, pgTable, real, serial, text, timestamp, uniqueIndex, varchar } from 'drizzle-orm/pg-core';

import { users } from './auth';
import { books } from './books';

export const vocabularyEntries = pgTable(
  'vocabulary_entries',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    bookId: integer('book_id').references(() => books.id, { onDelete: 'set null' }),
    word: text('word').notNull(),
    lemma: text('lemma'),
    article: varchar('article', { length: 8 }),
    plural: text('plural'),
    translation: text('translation').notNull(),
    grammarNote: text('grammar_note'),
    context: text('context'),
    sourceLang: varchar('source_lang', { length: 16 }).notNull().default('de'),
    targetLang: varchar('target_lang', { length: 16 }).notNull().default('uk'),
    easeFactor: real('ease_factor').notNull().default(2.5),
    intervalDays: integer('interval_days').notNull().default(0),
    repetitions: integer('repetitions').notNull().default(0),
    nextReviewAt: timestamp('next_review_at', { withTimezone: true }).defaultNow().notNull(),
    lastReviewedAt: timestamp('last_reviewed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull()
      .$onUpdateFn(() => new Date()),
  },
  (t) => [
    uniqueIndex('vocabulary_entries_user_word_target_uidx').on(t.userId, t.word, t.targetLang),
    index('vocabulary_entries_user_due_idx').on(t.userId, t.nextReviewAt),
    index('vocabulary_entries_book_idx').on(t.bookId),
  ],
);

export type VocabularyEntry = typeof vocabularyEntries.$inferSelect;
export type NewVocabularyEntry = typeof vocabularyEntries.$inferInsert;
