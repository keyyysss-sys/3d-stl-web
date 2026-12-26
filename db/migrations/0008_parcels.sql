ALTER TABLE "orders" ADD COLUMN "parcel_id" uuid;--> statement-breakpoint
CREATE INDEX "orders_parcel_idx" ON "orders" USING btree ("parcel_id") WHERE "orders"."parcel_id" is not null;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_parcel_is_posted" CHECK ("orders"."parcel_id" is null or ("orders"."kind" = 'print' and "orders"."delivery" = 'ship'));