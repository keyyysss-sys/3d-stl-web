-- No code ever wrote to this table. If somebody did by hand, stop here and let a person decide.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM addresses) THEN RAISE EXCEPTION 'the addresses table is not empty'; END IF;
END $$;
--> statement-breakpoint
DROP TABLE "addresses";
--> statement-breakpoint
ALTER TABLE "checkouts" DROP CONSTRAINT "checkouts_total_ck";
--> statement-breakpoint
ALTER TABLE "design_requests" DROP CONSTRAINT "design_requests_budget_ck";
--> statement-breakpoint
ALTER TABLE "designer_services" DROP CONSTRAINT "designer_services_ck";
--> statement-breakpoint
ALTER TABLE "files" DROP CONSTRAINT "files_bytes_ck";
--> statement-breakpoint
ALTER TABLE "files" DROP CONSTRAINT "files_stored_has_hash";
--> statement-breakpoint
ALTER TABLE "maker_shipping_rates" DROP CONSTRAINT "maker_shipping_rates_ck";
--> statement-breakpoint
ALTER TABLE "makers" DROP CONSTRAINT "makers_abn_ck";
--> statement-breakpoint
ALTER TABLE "makers" DROP CONSTRAINT "makers_gst_needs_abn";
--> statement-breakpoint
ALTER TABLE "makers" DROP CONSTRAINT "makers_hours_ck";
--> statement-breakpoint
ALTER TABLE "makers" DROP CONSTRAINT "makers_timing_ck";
--> statement-breakpoint
ALTER TABLE "makers" DROP CONSTRAINT "makers_active_is_located";
--> statement-breakpoint
ALTER TABLE "makers" DROP CONSTRAINT "makers_offers_something";
--> statement-breakpoint
ALTER TABLE "makers" DROP CONSTRAINT "makers_workdays_ck";
--> statement-breakpoint
ALTER TABLE "manual_quotes" DROP CONSTRAINT "manual_quotes_ck";
--> statement-breakpoint
ALTER TABLE "model_analyses" DROP CONSTRAINT "model_analyses_ready_has_size";
--> statement-breakpoint
ALTER TABLE "orders" DROP CONSTRAINT "orders_kind_shape";
--> statement-breakpoint
ALTER TABLE "orders" DROP CONSTRAINT "orders_money_ck";
--> statement-breakpoint
ALTER TABLE "orders" DROP CONSTRAINT "orders_parcel_is_posted";
--> statement-breakpoint
ALTER TABLE "orders" DROP CONSTRAINT "orders_ship_has_address";
--> statement-breakpoint
ALTER TABLE "orders" DROP CONSTRAINT "orders_in_production_has_maker";
--> statement-breakpoint
ALTER TABLE "payments" DROP CONSTRAINT "payments_amount_ck";
--> statement-breakpoint
ALTER TABLE "printer_materials" DROP CONSTRAINT "printer_materials_price_ck";
--> statement-breakpoint
ALTER TABLE "printers" DROP CONSTRAINT "printers_prices_ck";
--> statement-breakpoint
ALTER TABLE "printers" DROP CONSTRAINT "printers_nozzle_ck";
--> statement-breakpoint
ALTER TABLE "projects" DROP CONSTRAINT "projects_approved_ck";
--> statement-breakpoint
ALTER TABLE "proposals" DROP CONSTRAINT "proposals_ck";
--> statement-breakpoint
ALTER TABLE "quotes" DROP CONSTRAINT "quotes_quantity_ck";
--> statement-breakpoint
ALTER TABLE "quotes" DROP CONSTRAINT "quotes_priced_is_complete";
--> statement-breakpoint
ALTER TABLE "quotes" DROP CONSTRAINT "quotes_sliced_has_slice";
--> statement-breakpoint
ALTER TABLE "refunds" DROP CONSTRAINT "refunds_amount_ck";
--> statement-breakpoint
ALTER TABLE "reports" DROP CONSTRAINT "reports_one_subject";
--> statement-breakpoint
ALTER TABLE "reviews" DROP CONSTRAINT "reviews_rating_ck";
--> statement-breakpoint
ALTER TABLE "reviews" DROP CONSTRAINT "reviews_one_subject";
--> statement-breakpoint
ALTER TABLE "saved_items" DROP CONSTRAINT "saved_one_owner";
--> statement-breakpoint
ALTER TABLE "saved_items" DROP CONSTRAINT "saved_one_subject";
--> statement-breakpoint
ALTER TABLE "slicer_profiles" DROP CONSTRAINT "slicer_profiles_shape";
--> statement-breakpoint
ALTER TABLE "slices" DROP CONSTRAINT "slices_done_has_numbers";
--> statement-breakpoint
ALTER TABLE "threads" DROP CONSTRAINT "threads_shape";
--> statement-breakpoint
ALTER TABLE "transfers" DROP CONSTRAINT "transfers_amount_ck";
--> statement-breakpoint
ALTER TABLE "assignments" DROP CONSTRAINT "assignments_printer_id_printers_id_fk";
--> statement-breakpoint
ALTER TABLE "orders" DROP CONSTRAINT "orders_printer_id_printers_id_fk";
--> statement-breakpoint
ALTER TABLE "projects" DROP CONSTRAINT "projects_proposal_id_proposals_id_fk";
--> statement-breakpoint
DROP INDEX "saved_design_uq";
--> statement-breakpoint
DROP INDEX "saved_designer_uq";
--> statement-breakpoint
DROP INDEX "saved_printer_uq";
--> statement-breakpoint
DROP INDEX "saved_visitor_design_uq";
--> statement-breakpoint
DROP INDEX "saved_visitor_designer_uq";
--> statement-breakpoint
DROP INDEX "saved_visitor_printer_uq";
--> statement-breakpoint
ALTER TABLE "files" ALTER COLUMN "bytes" SET DATA TYPE bigint;
--> statement-breakpoint
ALTER TABLE "orders" ALTER COLUMN "dispatch_by" SET DATA TYPE date USING "dispatch_by"::date;
--> statement-breakpoint
ALTER TABLE "orders" ALTER COLUMN "arrive_from" SET DATA TYPE date USING "arrive_from"::date;
--> statement-breakpoint
ALTER TABLE "orders" ALTER COLUMN "arrive_to" SET DATA TYPE date USING "arrive_to"::date;
--> statement-breakpoint
ALTER TABLE "payouts" ALTER COLUMN "arrival_date" SET DATA TYPE date USING "arrival_date"::date;
--> statement-breakpoint
ALTER TABLE "printer_model_facts" ALTER COLUMN "checked_on" SET DATA TYPE date USING "checked_on"::date;
--> statement-breakpoint
ALTER TABLE "printer_models" ALTER COLUMN "verified_on" SET DATA TYPE date USING "verified_on"::date;
--> statement-breakpoint
ALTER TABLE "projects" ALTER COLUMN "due_on" SET DATA TYPE date USING "due_on"::date;
--> statement-breakpoint
ALTER TABLE "webhook_events" ALTER COLUMN "provider" SET DATA TYPE "public"."payment_provider" USING "provider"::"public"."payment_provider";
--> statement-breakpoint
ALTER TABLE "printers" ADD CONSTRAINT "printers_of_maker_uq" UNIQUE("id","maker_id");
--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_whose_uq" UNIQUE("id","request_id","designer_id");
--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_printer_is_the_makers" FOREIGN KEY ("printer_id","maker_id") REFERENCES "public"."printers"("id","maker_id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_printer_is_the_makers" FOREIGN KEY ("printer_id","maker_id") REFERENCES "public"."printers"("id","maker_id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_follow_the_quote" FOREIGN KEY ("proposal_id","request_id","designer_id") REFERENCES "public"."proposals"("id","request_id","designer_id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "audit_log_actor_idx" ON "audit_log" USING btree ("actor_user_id");
--> statement-breakpoint
CREATE INDEX "disputes_decided_idx" ON "disputes" USING btree ("decided_by");
--> statement-breakpoint
CREATE INDEX "messages_sender_idx" ON "messages" USING btree ("sender_user_id");
--> statement-breakpoint
CREATE INDEX "order_events_actor_idx" ON "order_events" USING btree ("actor_user_id");
--> statement-breakpoint
CREATE INDEX "orders_quote_idx" ON "orders" USING btree ("quote_id");
--> statement-breakpoint
CREATE INDEX "orders_project_idx" ON "orders" USING btree ("project_id");
--> statement-breakpoint
CREATE INDEX "proposals_request_idx" ON "proposals" USING btree ("request_id");
--> statement-breakpoint
CREATE INDEX "refunds_decided_idx" ON "refunds" USING btree ("decided_by");
--> statement-breakpoint
CREATE INDEX "reports_reporter_idx" ON "reports" USING btree ("reporter_user_id");
--> statement-breakpoint
CREATE INDEX "saved_design_idx" ON "saved_items" USING btree ("design_id");
--> statement-breakpoint
CREATE INDEX "saved_designer_idx" ON "saved_items" USING btree ("designer_id");
--> statement-breakpoint
CREATE INDEX "saved_printer_idx" ON "saved_items" USING btree ("printer_id");
--> statement-breakpoint
-- A postage price that was switched off must not come back when the switch goes.
DELETE FROM "maker_shipping_rates" WHERE NOT "active";
--> statement-breakpoint
ALTER TABLE "maker_shipping_rates" DROP COLUMN "active";
--> statement-breakpoint
ALTER TABLE "saved_items" ADD CONSTRAINT "saved_once_uq" UNIQUE NULLS NOT DISTINCT("user_id","visitor_id","design_id","designer_id","printer_id");
--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_ck" CHECK (("assignments"."attempt" > 0 and "assignments"."earnings_cents" >= 0 and ("assignments"."distance_km" is null or ("assignments"."distance_km" >= 0 and "assignments"."distance_km" < 'Infinity'))) is true);
--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_answered" CHECK ((("assignments"."status" = 'offered') = ("assignments"."responded_at" is null)) is true);
--> statement-breakpoint
ALTER TABLE "checkouts" ADD CONSTRAINT "checkouts_total_ck" CHECK (("checkouts"."total_cents" > 0) is true);
--> statement-breakpoint
ALTER TABLE "design_requests" ADD CONSTRAINT "design_requests_budget_ck" CHECK (("design_requests"."budget_cents" is null or "design_requests"."budget_cents" > 0) is true);
--> statement-breakpoint
ALTER TABLE "designer_services" ADD CONSTRAINT "designer_services_ck" CHECK (("designer_services"."price_cents" > 0 and "designer_services"."delivery_days" > 0) is true);
--> statement-breakpoint
ALTER TABLE "designers" ADD CONSTRAINT "designers_prices_ck" CHECK ((("designers"."hourly_rate_cents" is null or "designers"."hourly_rate_cents" > 0) and "designers"."minimum_project_cents" >= 0 and "designers"."years_experience" >= 0) is true);
--> statement-breakpoint
ALTER TABLE "designers" ADD CONSTRAINT "designers_rating_ck" CHECK (("designers"."rating_count" >= 0 and "designers"."rating_sum" between "designers"."rating_count" and "designers"."rating_count" * 5) is true);
--> statement-breakpoint
ALTER TABLE "designers" ADD CONSTRAINT "designers_school_ck" CHECK ((num_nonnulls("designers"."course", "designers"."school", "designers"."school_email") in (0, 3) and ("designers"."school_confirmed_at" is null or "designers"."school_email" is not null)) is true);
--> statement-breakpoint
ALTER TABLE "designs" ADD CONSTRAINT "designs_live_has_date" CHECK (("designs"."status" <> 'published' or "designs"."published_at" is not null) is true);
--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_decision_ck" CHECK ((num_nonnulls("disputes"."decision", "disputes"."decided_at") = 0 or ("disputes"."decision" in ('pay', 'withhold') and "disputes"."decided_at" is not null)) is true);
--> statement-breakpoint
ALTER TABLE "emails" ADD CONSTRAINT "emails_sent_has_date" CHECK (("emails"."status" not in ('sent', 'delivered') or "emails"."sent_at" is not null) is true);
--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_scale_ck" CHECK ((("files"."scale" is null and "files"."resized_from" is null) or ("files"."scale" > 0 and "files"."scale" < 'Infinity')) is true);
--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_bytes_ck" CHECK (("files"."bytes" >= 0) is true);
--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_stored_has_hash" CHECK (("files"."status" <> 'stored' or "files"."sha256" is not null) is true);
--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_status_has_its_time" CHECK ((("jobs"."status" <> 'running' or "jobs"."locked_at" is not null) and ("jobs"."status" not in ('done', 'dead') or "jobs"."finished_at" is not null)) is true);
--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_tries_ck" CHECK (("jobs"."attempts" >= 0 and "jobs"."max_attempts" > 0) is true);
--> statement-breakpoint
ALTER TABLE "maker_shipping_rates" ADD CONSTRAINT "maker_shipping_rates_ck" CHECK (("maker_shipping_rates"."price_cents" >= 0 and "maker_shipping_rates"."max_grams" > 0 and "maker_shipping_rates"."max_longest_mm" > 0 and "maker_shipping_rates"."transit_days_min" >= 0 and "maker_shipping_rates"."transit_days_max" >= "maker_shipping_rates"."transit_days_min") is true);
--> statement-breakpoint
ALTER TABLE "makers" ADD CONSTRAINT "makers_place_ck" CHECK (((num_nonnulls("makers"."lat", "makers"."lng") = 0 or ("makers"."lat" between -90 and 90 and "makers"."lng" between -180 and 180)) and (num_nonnulls("makers"."public_lat", "makers"."public_lng") = 0 or ("makers"."public_lat" between -90 and 90 and "makers"."public_lng" between -180 and 180))) is true);
--> statement-breakpoint
ALTER TABLE "makers" ADD CONSTRAINT "makers_rating_ck" CHECK (("makers"."rating_count" >= 0 and "makers"."rating_sum" between "makers"."rating_count" and "makers"."rating_count" * 5) is true);
--> statement-breakpoint
ALTER TABLE "makers" ADD CONSTRAINT "makers_abn_ck" CHECK (("makers"."abn" is null or "makers"."abn" ~ '^[0-9]{11}$') is true);
--> statement-breakpoint
ALTER TABLE "makers" ADD CONSTRAINT "makers_gst_needs_abn" CHECK ((not "makers"."gst_registered" or "makers"."abn" is not null) is true);
--> statement-breakpoint
ALTER TABLE "makers" ADD CONSTRAINT "makers_hours_ck" CHECK (("makers"."daily_print_hours" > 0 and "makers"."daily_print_hours" <= 24) is true);
--> statement-breakpoint
ALTER TABLE "makers" ADD CONSTRAINT "makers_timing_ck" CHECK (("makers"."handling_days" between 0 and 30 and "makers"."cutoff_hour" between 0 and 23 and "makers"."max_open_jobs" between 1 and 200) is true);
--> statement-breakpoint
ALTER TABLE "makers" ADD CONSTRAINT "makers_active_is_located" CHECK (("makers"."status" <> 'active' or ("makers"."lat" is not null and "makers"."lng" is not null and "makers"."public_lat" is not null and "makers"."public_lng" is not null)) is true);
--> statement-breakpoint
ALTER TABLE "makers" ADD CONSTRAINT "makers_offers_something" CHECK (("makers"."offers_shipping" or "makers"."offers_collection") is true);
--> statement-breakpoint
ALTER TABLE "makers" ADD CONSTRAINT "makers_workdays_ck" CHECK ((cardinality("makers"."workdays") > 0 and "makers"."workdays" <@ '{0,1,2,3,4,5,6}'::smallint[]) is true);
--> statement-breakpoint
ALTER TABLE "manual_quotes" ADD CONSTRAINT "manual_quotes_ck" CHECK ((("manual_quotes"."answered_at" is null and num_nonnulls("manual_quotes"."items_cents", "manual_quotes"."shipping_cents", "manual_quotes"."production_days") = 0) or ("manual_quotes"."answered_at" is not null and "manual_quotes"."declined_at" is null and "manual_quotes"."items_cents" > 0 and "manual_quotes"."shipping_cents" >= 0 and "manual_quotes"."production_days" > 0)) is true);
--> statement-breakpoint
ALTER TABLE "model_analyses" ADD CONSTRAINT "model_analyses_format_ck" CHECK (("model_analyses"."format" in ('stl', '3mf', 'obj', 'step')) is true);
--> statement-breakpoint
ALTER TABLE "model_analyses" ADD CONSTRAINT "model_analyses_ready_has_size" CHECK (("model_analyses"."status" <> 'ready' or ("model_analyses"."triangles" > 0 and ("model_analyses"."size_x" > 0 and "model_analyses"."size_x" < 'Infinity') and ("model_analyses"."size_y" > 0 and "model_analyses"."size_y" < 'Infinity') and ("model_analyses"."size_z" > 0 and "model_analyses"."size_z" < 'Infinity'))) is true);
--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_price_adds_up" CHECK ((("orders"."price" ->> 'totalCents')::int = "orders"."total_cents" and ("orders"."price" ->> 'platformFeeCents')::int = "orders"."platform_fee_cents" and ("orders"."price" ->> 'itemsCents')::int + ("orders"."price" ->> 'shippingCents')::int = "orders"."total_cents" and ("orders"."price" ->> 'earningsCents')::int = "orders"."total_cents" - "orders"."platform_fee_cents") is true);
--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_maker_and_printer" CHECK ((num_nonnulls("orders"."maker_id", "orders"."printer_id") in (0, 2)) is true);
--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_place_ck" CHECK (((num_nonnulls("orders"."dest_lat", "orders"."dest_lng") = 0 or ("orders"."dest_lat" between -90 and 90 and "orders"."dest_lng" between -180 and 180))) is true);
--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_dates_in_order" CHECK ((num_nonnulls("orders"."arrive_from", "orders"."arrive_to") = 0 or ("orders"."dispatch_by" <= "orders"."arrive_from" and "orders"."arrive_from" <= "orders"."arrive_to")) is true);
--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_stage_has_its_date" CHECK ((("orders"."status" = 'cancelled' or ("orders"."status" = 'awaiting_payment') = ("orders"."placed_at" is null)) and ("orders"."status" <> 'dispatched' or "orders"."dispatched_at" is not null) and ("orders"."status" not in ('delivered', 'completed') or "orders"."delivered_at" is not null) and ("orders"."status" <> 'completed' or "orders"."completed_at" is not null)) is true);
--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_kind_shape" CHECK ((("orders"."kind" = 'print' and "orders"."quote_id" is not null and "orders"."delivery" is not null and num_nonnulls("orders"."project_id", "orders"."designer_id") = 0) or ("orders"."kind" = 'design' and "orders"."project_id" is not null and "orders"."designer_id" is not null and num_nonnulls("orders"."quote_id", "orders"."maker_id", "orders"."delivery") = 0)) is true);
--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_money_ck" CHECK (("orders"."total_cents" > 0 and "orders"."platform_fee_cents" >= 0 and "orders"."platform_fee_cents" <= "orders"."total_cents") is true);
--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_parcel_is_posted" CHECK (("orders"."parcel_id" is null or ("orders"."kind" = 'print' and "orders"."delivery" = 'ship')) is true);
--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_ship_has_address" CHECK (("orders"."delivery" is distinct from 'ship' or ("orders"."ship_to" ?& array['name', 'line1', 'suburb'] and "orders"."ship_to" ->> 'state' in ('NSW', 'VIC', 'QLD', 'SA', 'WA', 'TAS', 'NT', 'ACT') and "orders"."ship_to" ->> 'postcode' ~ '^[0-9]{4}$')) is true);
--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_in_production_has_maker" CHECK (("orders"."kind" <> 'print' or "orders"."status" not in ('accepted','printing','ready','dispatched','delivered','completed') or "orders"."maker_id" is not null) is true);
--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_status_fits" CHECK ((case "payments"."status" when 'refunded' then "payments"."refunded_cents" = "payments"."amount_cents" when 'partially_refunded' then "payments"."refunded_cents" > 0 and "payments"."refunded_cents" < "payments"."amount_cents" else "payments"."refunded_cents" = 0 end) is true);
--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_paid_has_date" CHECK (("payments"."status" not in ('succeeded', 'partially_refunded', 'refunded') or ("payments"."paid_at" is not null and "payments"."payment_intent_id" is not null)) is true);
--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_ck" CHECK (("payments"."amount_cents" > 0 and "payments"."refunded_cents" between 0 and "payments"."amount_cents") is true);
--> statement-breakpoint
ALTER TABLE "printer_materials" ADD CONSTRAINT "printer_materials_price_ck" CHECK (("printer_materials"."price_per_kg_cents" > 0) is true);
--> statement-breakpoint
ALTER TABLE "printer_models" ADD CONSTRAINT "printer_models_ck" CHECK (("printer_models"."usable_x" between 1 and "printer_models"."build_x" and "printer_models"."usable_y" between 1 and "printer_models"."build_y" and "printer_models"."usable_z" between 1 and "printer_models"."build_z" and "printer_models"."max_nozzle_c" > 0 and "printer_models"."max_bed_c" >= 0) is true);
--> statement-breakpoint
ALTER TABLE "printers" ADD CONSTRAINT "printers_prices_ck" CHECK (("printers"."hourly_rate_cents" >= 0 and "printers"."setup_fee_cents" >= 0 and "printers"."minimum_job_cents" >= 0) is true);
--> statement-breakpoint
ALTER TABLE "printers" ADD CONSTRAINT "printers_nozzle_ck" CHECK (("printers"."nozzle_mm" between 0.1 and 2) is true);
--> statement-breakpoint
ALTER TABLE "project_deliveries" ADD CONSTRAINT "project_deliveries_version_ck" CHECK (("project_deliveries"."version" > 0) is true);
--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_revisions_ck" CHECK (("projects"."revisions_used" >= 0) is true);
--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_has_due_day" CHECK (("projects"."stage" in ('awaiting_payment', 'cancelled') or "projects"."due_on" is not null) is true);
--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_approved_ck" CHECK (("projects"."stage" not in ('approved','settled') or "projects"."approved_at" is not null) is true);
--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_ck" CHECK (("proposals"."price_cents" >= 1000 and "proposals"."delivery_days" between 1 and 365 and "proposals"."revisions" between 0 and 20) is true);
--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_place_ck" CHECK (((num_nonnulls("quotes"."dest_lat", "quotes"."dest_lng") = 0 or ("quotes"."dest_lat" between -90 and 90 and "quotes"."dest_lng" between -180 and 180))) is true);
--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_quantity_ck" CHECK (("quotes"."quantity" between 1 and 500) is true);
--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_priced_is_complete" CHECK (("quotes"."status" not in ('priced','ordered') or ("quotes"."price" is not null and "quotes"."basis" is not null)) is true);
--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_sliced_has_slice" CHECK (("quotes"."basis" is distinct from 'sliced' or "quotes"."slice_id" is not null) is true);
--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_amount_ck" CHECK (("refunds"."amount_cents" > 0) is true);
--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_one_subject" CHECK ((num_nonnulls("reports"."review_id", "reports"."design_id", "reports"."order_id") = 1) is true);
--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_rating_ck" CHECK (("reviews"."rating" between 1 and 5) is true);
--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_one_subject" CHECK ((("reviews"."maker_id" is null) <> ("reviews"."designer_id" is null)) is true);
--> statement-breakpoint
ALTER TABLE "saved_items" ADD CONSTRAINT "saved_one_owner" CHECK ((num_nonnulls("saved_items"."user_id", "saved_items"."visitor_id") = 1) is true);
--> statement-breakpoint
ALTER TABLE "saved_items" ADD CONSTRAINT "saved_one_subject" CHECK ((num_nonnulls("saved_items"."design_id", "saved_items"."designer_id", "saved_items"."printer_id") = 1) is true);
--> statement-breakpoint
ALTER TABLE "slicer_profiles" ADD CONSTRAINT "slicer_profiles_nozzle_ck" CHECK (("slicer_profiles"."nozzle_mm" between 0.1 and 2) is true);
--> statement-breakpoint
ALTER TABLE "slicer_profiles" ADD CONSTRAINT "slicer_profiles_shape" CHECK ((("slicer_profiles"."kind" = 'process') = ("slicer_profiles"."quality" is not null) and ("slicer_profiles"."kind" = 'filament') = ("slicer_profiles"."material_id" is not null)) is true);
--> statement-breakpoint
ALTER TABLE "slices" ADD CONSTRAINT "slices_done_has_numbers" CHECK (("slices"."status" <> 'done' or ("slices"."print_seconds" > 0 and ("slices"."filament_grams" > 0 and "slices"."filament_grams" < 'Infinity') and "slices"."slicer_version" is not null)) is true);
--> statement-breakpoint
ALTER TABLE "threads" ADD CONSTRAINT "threads_shape" CHECK ((("threads"."order_id" is not null and "threads"."maker_id" is not null and "threads"."request_id" is null and "threads"."designer_id" is null) or ("threads"."request_id" is not null and "threads"."designer_id" is not null and "threads"."order_id" is null and "threads"."maker_id" is null)) is true);
--> statement-breakpoint
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_paid_is_proven" CHECK ((("transfers"."status" <> 'paid' and "transfers"."sent_cents" = 0) or ("transfers"."provider_transfer_id" is not null and "transfers"."paid_at" is not null)) is true);
--> statement-breakpoint
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_amount_ck" CHECK (("transfers"."amount_cents" >= 0 and "transfers"."commission_cents" >= 0 and "transfers"."sent_cents" >= 0) is true);
--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_email_is_lower" CHECK (("users"."email" = lower("users"."email")) is true);
--> statement-breakpoint
-- From here on: rules that need more than one row to check. Every message starts with what it is about.

-- Where an order may go from where it is. It is the list in orders/state.ts, which also says who may do it. A test compares the two.
CREATE FUNCTION order_may_move(kind order_kind, was order_status, becomes order_status) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE kind WHEN 'print' THEN CASE was
    WHEN 'awaiting_payment' THEN becomes IN ('finding_maker', 'cancelled')
    WHEN 'finding_maker' THEN becomes IN ('accepted', 'needs_customer', 'waitlisted', 'cancelled', 'refunded')
    WHEN 'needs_customer' THEN becomes IN ('finding_maker', 'waitlisted', 'cancelled', 'refunded')
    WHEN 'waitlisted' THEN becomes IN ('finding_maker', 'needs_customer', 'cancelled', 'refunded')
    WHEN 'accepted' THEN becomes IN ('printing', 'finding_maker', 'cancelled', 'refunded')
    WHEN 'printing' THEN becomes IN ('ready', 'dispatched', 'finding_maker', 'cancelled', 'refunded')
    WHEN 'ready' THEN becomes IN ('completed', 'delivered', 'refunded')
    WHEN 'dispatched' THEN becomes IN ('delivered', 'completed', 'refunded')
    WHEN 'delivered' THEN becomes IN ('completed', 'refunded')
    WHEN 'completed' THEN becomes = 'refunded'
    WHEN 'cancelled' THEN becomes = 'refunded'
    ELSE false END
  ELSE CASE was
    WHEN 'awaiting_payment' THEN becomes IN ('in_progress', 'cancelled')
    WHEN 'in_progress' THEN becomes IN ('delivered', 'cancelled', 'refunded')
    WHEN 'delivered' THEN becomes IN ('in_progress', 'completed', 'refunded')
    WHEN 'completed' THEN becomes = 'refunded'
    WHEN 'cancelled' THEN becomes = 'refunded'
    ELSE false END
  END
$$;
--> statement-breakpoint
CREATE FUNCTION order_keeps_to_the_rules() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'awaiting_payment' THEN
      RAISE EXCEPTION 'order % has to start at the payment page, not at %', NEW.code, NEW.status USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.kind = 'design' THEN
      -- Held until this is written, so that nobody else is chosen in the meantime.
      PERFORM 1 FROM projects WHERE id = NEW.project_id AND designer_id = NEW.designer_id FOR SHARE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'order % is for a designer who was not chosen', NEW.code USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.kind, NEW.code, NEW.checkout_id, NEW.quote_id, NEW.project_id, NEW.designer_id) IS DISTINCT FROM (OLD.kind, OLD.code, OLD.checkout_id, OLD.quote_id, OLD.project_id, OLD.designer_id) THEN
    RAISE EXCEPTION 'order % cannot turn into an order for something else', OLD.code USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status <> OLD.status THEN
    IF NOT order_may_move(OLD.kind, OLD.status, NEW.status) THEN
      RAISE EXCEPTION 'order % cannot go from % to %', OLD.code, OLD.status, NEW.status USING ERRCODE = 'check_violation';
    END IF;
    IF OLD.status = 'awaiting_payment' AND NEW.status <> 'cancelled' AND NOT EXISTS (SELECT 1 FROM payments WHERE checkout_id = NEW.checkout_id AND status = 'succeeded') THEN
      RAISE EXCEPTION 'order % has not been paid for', OLD.code USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  -- Somebody has it once they accept it, until it goes back to be offered to others. Whoever has it at the end is who gets paid.
  IF (NEW.maker_id, NEW.printer_id) IS DISTINCT FROM (OLD.maker_id, OLD.printer_id)
    AND NOT (OLD.status = 'finding_maker' AND NEW.status = 'accepted') AND NOT (NEW.status = 'finding_maker' AND NEW.maker_id IS NULL) THEN
    RAISE EXCEPTION 'order % only gets a maker when one accepts it', OLD.code USING ERRCODE = 'check_violation';
  END IF;
  -- Postage moves between the prints in a parcel until it is posted. After that, what it cost is what everybody is paid and refunded from.
  IF (NEW.total_cents, NEW.platform_fee_cents) IS DISTINCT FROM (OLD.total_cents, OLD.platform_fee_cents) THEN
    IF OLD.status NOT IN ('finding_maker', 'needs_customer', 'waitlisted', 'accepted', 'printing') THEN
      RAISE EXCEPTION 'order % cannot change its price any more', OLD.code USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.total_cents < (SELECT coalesce(sum(amount_cents), 0) FROM refunds WHERE order_id = NEW.id AND status IN ('approved', 'processing', 'succeeded')) THEN
      RAISE EXCEPTION 'order % cannot cost less than was already returned', OLD.code USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER orders_keep_to_the_rules BEFORE INSERT OR UPDATE ON orders
  FOR EACH ROW EXECUTE FUNCTION order_keeps_to_the_rules();
--> statement-breakpoint
-- What somebody pays is the sum of what they get. Looked at when everything is written, because a parcel moves its postage in two steps.
CREATE FUNCTION checkout_adds_up() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE page uuid; asked bigint; parts bigint;
BEGIN
  IF TG_TABLE_NAME = 'checkouts' THEN page := NEW.id;
  ELSIF TG_OP = 'DELETE' THEN page := OLD.checkout_id;
  ELSE page := NEW.checkout_id;
  END IF;
  SELECT total_cents INTO asked FROM checkouts WHERE id = page;
  SELECT sum(total_cents) INTO parts FROM orders WHERE checkout_id = page;
  IF asked IS DISTINCT FROM parts THEN
    RAISE EXCEPTION 'checkout % asks for % cents and its orders cost %', page, asked, coalesce(parts, 0) USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER orders_add_up_to_the_checkout AFTER INSERT OR DELETE OR UPDATE OF total_cents ON orders
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION checkout_adds_up();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER checkouts_have_orders AFTER INSERT ON checkouts
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION checkout_adds_up();
--> statement-breakpoint
CREATE FUNCTION stays_as_it_was() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% keeps %', TG_ARGV[0], TG_ARGV[1] USING ERRCODE = 'check_violation';
END $$;
--> statement-breakpoint
CREATE FUNCTION checkout_is_paid_for() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status = 'paid' THEN
    RAISE EXCEPTION 'checkout % was paid for and stays so', NEW.id USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status = 'paid' AND NOT EXISTS (SELECT 1 FROM payments WHERE checkout_id = NEW.id AND status = 'succeeded') THEN
    RAISE EXCEPTION 'checkout % has not been paid for', NEW.id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER checkouts_start_unpaid BEFORE INSERT ON checkouts
  FOR EACH ROW EXECUTE FUNCTION checkout_is_paid_for();
--> statement-breakpoint
CREATE TRIGGER checkouts_are_paid_for BEFORE UPDATE OF status ON checkouts
  FOR EACH ROW WHEN (NEW.status <> OLD.status) EXECUTE FUNCTION checkout_is_paid_for();
--> statement-breakpoint
CREATE TRIGGER checkouts_keep_their_total BEFORE UPDATE OF total_cents ON checkouts
  FOR EACH ROW WHEN (NEW.total_cents <> OLD.total_cents) EXECUTE FUNCTION stays_as_it_was('a checkout', 'its total');
--> statement-breakpoint
CREATE TRIGGER payments_keep_their_amount BEFORE UPDATE OF amount_cents, checkout_id, provider ON payments
  FOR EACH ROW WHEN ((NEW.amount_cents, NEW.checkout_id, NEW.provider) IS DISTINCT FROM (OLD.amount_cents, OLD.checkout_id, OLD.provider)) EXECUTE FUNCTION stays_as_it_was('a payment', 'its amount, its checkout and its company');
--> statement-breakpoint
CREATE TRIGGER payments_that_arrived_have_arrived BEFORE UPDATE OF status ON payments
  FOR EACH ROW WHEN (OLD.status IN ('succeeded', 'partially_refunded', 'refunded') AND NEW.status NOT IN ('succeeded', 'partially_refunded', 'refunded')) EXECUTE FUNCTION stays_as_it_was('a payment', 'having arrived');
--> statement-breakpoint
CREATE FUNCTION payment_is_for_the_checkout() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.amount_cents IS DISTINCT FROM (SELECT total_cents FROM checkouts WHERE id = NEW.checkout_id) THEN
    RAISE EXCEPTION 'payment % asks for something other than its checkout costs', NEW.id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER payments_are_for_the_checkout BEFORE INSERT ON payments
  FOR EACH ROW EXECUTE FUNCTION payment_is_for_the_checkout();
--> statement-breakpoint
-- Money goes back out of the payment it came from, and never more than the order cost. The limit holds while we can still say no: a refund
-- that Stripe tells us it has made is written down whatever it comes to, because the money has gone.
CREATE FUNCTION refund_fits_the_order() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o record; others bigint;
BEGIN
  SELECT code, total_cents, checkout_id INTO o FROM orders WHERE id = NEW.order_id;
  IF NOT EXISTS (SELECT 1 FROM payments WHERE id = NEW.payment_id AND checkout_id = o.checkout_id) THEN
    RAISE EXCEPTION 'refund % is out of a payment for something other than order %', NEW.id, o.code USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status IN ('requested', 'approved') THEN
    IF NOT EXISTS (SELECT 1 FROM payments WHERE id = NEW.payment_id AND status IN ('succeeded', 'partially_refunded', 'refunded')) THEN
      RAISE EXCEPTION 'refund % is out of a payment that never arrived', NEW.id USING ERRCODE = 'check_violation';
    END IF;
    SELECT coalesce(sum(amount_cents), 0) INTO others FROM refunds WHERE order_id = NEW.order_id AND id <> NEW.id AND status IN ('requested', 'approved', 'processing', 'succeeded');
    IF others + NEW.amount_cents > o.total_cents THEN
      RAISE EXCEPTION 'refund % makes % cents back on order %, which cost %', NEW.id, others + NEW.amount_cents, o.code, o.total_cents USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER refunds_fit_the_order BEFORE INSERT OR UPDATE OF order_id, payment_id, amount_cents, status ON refunds
  FOR EACH ROW EXECUTE FUNCTION refund_fits_the_order();
--> statement-breakpoint
-- Whoever did the work is owed for it, nobody else, and never more than the customer paid.
CREATE FUNCTION transfer_fits_the_order() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o record;
BEGIN
  SELECT x.code, x.status, x.total_cents, coalesce(m.user_id, d.user_id) AS worker INTO o
    FROM orders x LEFT JOIN makers m ON m.id = x.maker_id LEFT JOIN designers d ON d.id = x.designer_id WHERE x.id = NEW.order_id;
  IF TG_OP = 'INSERT' AND o.status <> 'completed' THEN
    RAISE EXCEPTION 'transfer % is for order %, which is not finished', NEW.id, o.code USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.payee_user_id IS DISTINCT FROM o.worker THEN
    RAISE EXCEPTION 'transfer % is to somebody who did not do order %', NEW.id, o.code USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.amount_cents::bigint + NEW.commission_cents > o.total_cents THEN
    RAISE EXCEPTION 'transfer % shares out more than the % cents order % cost', NEW.id, o.total_cents, o.code USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER transfers_fit_the_order BEFORE INSERT OR UPDATE OF order_id, payee_user_id, amount_cents, commission_cents ON transfers
  FOR EACH ROW EXECUTE FUNCTION transfer_fits_the_order();
--> statement-breakpoint
-- Choosing another quote is fine until somebody is paying for this one. Looked at last, so that the site can say so in better words first.
CREATE FUNCTION project_keeps_its_designer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM orders o JOIN projects p ON p.id = o.project_id WHERE p.id = NEW.id AND o.status <> 'cancelled' AND o.designer_id <> p.designer_id) THEN
    RAISE EXCEPTION 'project % is being paid for with another designer', NEW.id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER projects_keep_their_designer AFTER UPDATE OF designer_id ON projects
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION project_keeps_its_designer();
--> statement-breakpoint
-- Being earned was only checked when a review was written. Moved to somebody else later, it left the stars of the first one wrong as well.
CREATE TRIGGER reviews_keep_their_subject BEFORE UPDATE OF order_id, maker_id, designer_id ON reviews
  FOR EACH ROW WHEN ((NEW.order_id, NEW.maker_id, NEW.designer_id) IS DISTINCT FROM (OLD.order_id, OLD.maker_id, OLD.designer_id)) EXECUTE FUNCTION stays_as_it_was('a review', 'its order and who it is about');
