ALTER TABLE "quotes" ADD COLUMN "ask_email" text;--> statement-breakpoint
ALTER TABLE "quotes" ADD COLUMN "ask_note" text DEFAULT '' NOT NULL;--> statement-breakpoint
-- The address and the note move onto the price they belong to, so they are deleted with it.
UPDATE "quotes" q SET "ask_email" = w."email" FROM (SELECT DISTINCT ON ("quote_id") "quote_id", "email" FROM "waitlist" WHERE "quote_id" IS NOT NULL ORDER BY "quote_id", "created_at" DESC) w WHERE w."quote_id" = q."id" AND q."status" <> 'ordered';--> statement-breakpoint
UPDATE "quotes" q SET "ask_note" = m."note" FROM (SELECT DISTINCT ON ("quote_id") "quote_id", "note" FROM "manual_quotes" WHERE "answered_at" IS NULL AND "note" <> '' ORDER BY "quote_id", "created_at") m WHERE m."quote_id" = q."id";--> statement-breakpoint
UPDATE "manual_quotes" SET "note" = '' WHERE "answered_at" IS NULL;--> statement-breakpoint
-- These asked when there was nobody to ask. Now we keep looking for them.
UPDATE "quotes" q SET "status" = 'manual_requested' FROM "waitlist" w WHERE w."quote_id" = q."id" AND w."notified_at" IS NULL AND q."status" = 'needs_manual' AND q."expires_at" > now();--> statement-breakpoint
DROP TABLE "waitlist" CASCADE;
