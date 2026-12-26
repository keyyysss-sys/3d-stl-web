CREATE INDEX "designs_image_file_idx" ON "designs" USING btree ("image_file_id");--> statement-breakpoint
CREATE INDEX "portfolio_items_image_file_idx" ON "portfolio_items" USING btree ("image_file_id");--> statement-breakpoint
ALTER TABLE "files" DROP COLUMN "is_public";