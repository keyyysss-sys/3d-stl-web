ALTER TABLE "transfers" DROP CONSTRAINT "transfers_amount_ck";--> statement-breakpoint
ALTER TABLE "refunds" ADD COLUMN "tries" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "transfers" ADD COLUMN "sent_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "transfers" ADD COLUMN "error" text;--> statement-breakpoint
ALTER TABLE "transfers" ADD COLUMN "tries" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_amount_ck" CHECK ("transfers"."amount_cents" >= 0 and "transfers"."commission_cents" >= 0 and "transfers"."sent_cents" >= 0);--> statement-breakpoint
-- Until now a payment that was sent, and not taken back, had reached them in full.
UPDATE "transfers" SET "sent_cents" = "amount_cents" WHERE "provider_transfer_id" IS NOT NULL AND "status" = 'paid';
