ALTER TABLE "files" ADD COLUMN "resized_from" uuid;--> statement-breakpoint
ALTER TABLE "files" ADD COLUMN "scale" double precision;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_resized_from_files_id_fk" FOREIGN KEY ("resized_from") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "files_resized_idx" ON "files" USING btree ("resized_from");