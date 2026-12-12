DO $$ BEGIN
  CREATE TYPE "vocabulary_card_state" AS ENUM ('new', 'learning', 'review', 'relearning');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  CREATE TYPE "vocabulary_grade" AS ENUM ('again', 'hard', 'good', 'easy');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

ALTER TABLE "vocabulary_entries"
  ADD COLUMN IF NOT EXISTS "normalized_word" text,
  ADD COLUMN IF NOT EXISTS "explanation" text,
  ADD COLUMN IF NOT EXISTS "examples" jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "state" "vocabulary_card_state" NOT NULL DEFAULT 'new',
  ADD COLUMN IF NOT EXISTS "learning_step" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "lapses" integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "stability" real,
  ADD COLUMN IF NOT EXISTS "difficulty" real,
  ADD COLUMN IF NOT EXISTS "is_suspended" boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "enrichment_status" varchar(16) NOT NULL DEFAULT 'ready',
  ADD COLUMN IF NOT EXISTS "version" integer NOT NULL DEFAULT 1;

ALTER TABLE "vocabulary_entries" ALTER COLUMN "next_review_at" DROP NOT NULL;
ALTER TABLE "vocabulary_entries" ALTER COLUMN "next_review_at" DROP DEFAULT;

UPDATE "vocabulary_entries"
SET "normalized_word" = lower(trim("word"))
WHERE "normalized_word" IS NULL;

UPDATE "vocabulary_entries"
SET "state" = CASE
  WHEN "repetitions" > 0 OR "last_reviewed_at" IS NOT NULL THEN 'review'::"vocabulary_card_state"
  ELSE 'new'::"vocabulary_card_state"
END;

UPDATE "vocabulary_entries"
SET "next_review_at" = NULL
WHERE "state" = 'new';

ALTER TABLE "vocabulary_entries" ALTER COLUMN "normalized_word" SET NOT NULL;
ALTER TABLE "vocabulary_entries" ALTER COLUMN "deck_id" SET NOT NULL;

DROP INDEX IF EXISTS "vocabulary_entries_user_deck_word_target_uidx";
DROP INDEX IF EXISTS "vocabulary_entries_user_due_idx";

CREATE UNIQUE INDEX IF NOT EXISTS "vocabulary_entries_user_deck_norm_target_uidx"
  ON "vocabulary_entries" ("user_id", "deck_id", "normalized_word", "target_lang");
CREATE INDEX IF NOT EXISTS "vocab_study_queue_idx"
  ON "vocabulary_entries" ("user_id", "is_suspended", "state", "next_review_at");
CREATE INDEX IF NOT EXISTS "vocab_deck_state_idx"
  ON "vocabulary_entries" ("user_id", "deck_id", "state", "next_review_at");

CREATE TABLE IF NOT EXISTS "vocabulary_review_logs" (
  "id" serial PRIMARY KEY NOT NULL,
  "client_review_id" uuid NOT NULL,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "entry_id" integer NOT NULL REFERENCES "vocabulary_entries"("id") ON DELETE CASCADE,
  "grade" "vocabulary_grade" NOT NULL,
  "prev_state" "vocabulary_card_state" NOT NULL,
  "new_state" "vocabulary_card_state" NOT NULL,
  "prev_learning_step" integer NOT NULL DEFAULT 0,
  "new_learning_step" integer NOT NULL DEFAULT 0,
  "prev_interval_days" integer NOT NULL,
  "new_interval_days" integer NOT NULL,
  "prev_ease_factor" real NOT NULL,
  "new_ease_factor" real NOT NULL,
  "prev_repetitions" integer NOT NULL,
  "new_repetitions" integer NOT NULL,
  "prev_lapses" integer NOT NULL,
  "new_lapses" integer NOT NULL,
  "prev_next_review_at" timestamp with time zone,
  "new_next_review_at" timestamp with time zone,
  "prev_last_reviewed_at" timestamp with time zone,
  "duration_ms" integer,
  "reviewed_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "vocab_review_logs_client_id_uidx"
  ON "vocabulary_review_logs" ("user_id", "client_review_id");
CREATE INDEX IF NOT EXISTS "vocab_review_logs_user_date_idx"
  ON "vocabulary_review_logs" ("user_id", "reviewed_at");
CREATE INDEX IF NOT EXISTS "vocab_review_logs_entry_idx"
  ON "vocabulary_review_logs" ("entry_id", "reviewed_at", "id");

CREATE TABLE IF NOT EXISTS "vocabulary_settings" (
  "user_id" integer PRIMARY KEY NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "new_cards_per_day" integer NOT NULL DEFAULT 20,
  "max_reviews_per_day" integer NOT NULL DEFAULT 100,
  "learning_steps_minutes" jsonb NOT NULL DEFAULT '[1, 10]'::jsonb,
  "relearning_steps_minutes" jsonb NOT NULL DEFAULT '[10]'::jsonb,
  "learn_ahead_minutes" integer NOT NULL DEFAULT 20,
  "day_rollover_hour" integer NOT NULL DEFAULT 4,
  "timezone" varchar(64) NOT NULL DEFAULT 'Europe/Berlin',
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
