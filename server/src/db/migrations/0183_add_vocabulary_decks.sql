CREATE TABLE IF NOT EXISTS "vocabulary_decks" (
  "id" serial PRIMARY KEY NOT NULL,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" varchar(120) NOT NULL,
  "description" text,
  "kind" varchar(16) DEFAULT 'custom' NOT NULL,
  "source_lang" varchar(16) DEFAULT 'de' NOT NULL,
  "target_lang" varchar(16) DEFAULT 'uk' NOT NULL,
  "is_default" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "vocabulary_decks_user_name_lang_uidx" ON "vocabulary_decks" ("user_id", "name", "source_lang");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "vocabulary_decks_user_lang_idx" ON "vocabulary_decks" ("user_id", "source_lang");
--> statement-breakpoint
ALTER TABLE "vocabulary_entries" ADD COLUMN IF NOT EXISTS "deck_id" integer REFERENCES "vocabulary_decks"("id") ON DELETE CASCADE;
--> statement-breakpoint
DROP INDEX IF EXISTS "vocabulary_entries_user_word_target_uidx";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "vocabulary_entries_user_deck_word_target_uidx" ON "vocabulary_entries" ("user_id", "deck_id", "word", "target_lang");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "vocabulary_entries_deck_idx" ON "vocabulary_entries" ("deck_id");
