CREATE TABLE IF NOT EXISTS "vocabulary_entries" (
  "id" serial PRIMARY KEY NOT NULL,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "book_id" integer REFERENCES "books"("id") ON DELETE SET NULL,
  "word" text NOT NULL,
  "lemma" text,
  "article" varchar(8),
  "plural" text,
  "translation" text NOT NULL,
  "grammar_note" text,
  "context" text,
  "source_lang" varchar(16) DEFAULT 'de' NOT NULL,
  "target_lang" varchar(16) DEFAULT 'uk' NOT NULL,
  "ease_factor" real DEFAULT 2.5 NOT NULL,
  "interval_days" integer DEFAULT 0 NOT NULL,
  "repetitions" integer DEFAULT 0 NOT NULL,
  "next_review_at" timestamp with time zone DEFAULT now() NOT NULL,
  "last_reviewed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "vocabulary_entries_user_word_target_uidx" ON "vocabulary_entries" ("user_id", "word", "target_lang");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "vocabulary_entries_user_due_idx" ON "vocabulary_entries" ("user_id", "next_review_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "vocabulary_entries_book_idx" ON "vocabulary_entries" ("book_id");
