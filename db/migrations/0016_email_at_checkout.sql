ALTER TABLE "design_requests" ALTER COLUMN "email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "saved_items" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "saved_items" ADD COLUMN "visitor_id" text;--> statement-breakpoint
CREATE INDEX "orders_visitor_idx" ON "orders" USING btree ("visitor_id");--> statement-breakpoint
CREATE INDEX "saved_visitor_idx" ON "saved_items" USING btree ("visitor_id");--> statement-breakpoint
CREATE UNIQUE INDEX "saved_visitor_design_uq" ON "saved_items" USING btree ("visitor_id","design_id") WHERE "saved_items"."design_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "saved_visitor_designer_uq" ON "saved_items" USING btree ("visitor_id","designer_id") WHERE "saved_items"."designer_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "saved_visitor_printer_uq" ON "saved_items" USING btree ("visitor_id","printer_id") WHERE "saved_items"."printer_id" is not null;--> statement-breakpoint
ALTER TABLE "saved_items" ADD CONSTRAINT "saved_one_owner" CHECK (num_nonnulls("saved_items"."user_id", "saved_items"."visitor_id") = 1);