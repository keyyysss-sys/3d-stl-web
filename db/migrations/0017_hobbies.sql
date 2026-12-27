ALTER TABLE "designers" ADD COLUMN "into" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "designers" ADD COLUMN "mat" text DEFAULT 'green' NOT NULL;--> statement-breakpoint
ALTER TABLE "designs" ADD COLUMN "into" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "makers" ADD COLUMN "into" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "makers" ADD COLUMN "mat" text DEFAULT 'green' NOT NULL;--> statement-breakpoint
UPDATE "designs" SET "into" = '{space}' WHERE "source_id" = 'nasa';
