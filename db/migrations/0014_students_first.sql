ALTER TABLE "designers" ADD COLUMN "course" text;--> statement-breakpoint
ALTER TABLE "designers" ADD COLUMN "school" text;--> statement-breakpoint
ALTER TABLE "designers" ADD COLUMN "school_email" text;--> statement-breakpoint
ALTER TABLE "designers" ADD COLUMN "school_confirmed_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "designers_school_email" ON "designers" USING btree ("school_email") WHERE "designers"."school_confirmed_at" is not null;