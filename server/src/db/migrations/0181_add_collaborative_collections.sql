ALTER TABLE "collections" ADD COLUMN IF NOT EXISTS "is_collaborative" boolean DEFAULT false NOT NULL;
