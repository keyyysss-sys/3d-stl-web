CREATE TYPE "public"."actor_type" AS ENUM('customer', 'maker', 'designer', 'staff', 'system');--> statement-breakpoint
CREATE TYPE "public"."analysis_status" AS ENUM('queued', 'running', 'ready', 'failed');--> statement-breakpoint
CREATE TYPE "public"."assignment_status" AS ENUM('offered', 'accepted', 'declined', 'expired', 'withdrawn', 'cancelled_by_maker', 'fulfilled');--> statement-breakpoint
CREATE TYPE "public"."au_state" AS ENUM('NSW', 'VIC', 'QLD', 'SA', 'WA', 'TAS', 'NT', 'ACT');--> statement-breakpoint
CREATE TYPE "public"."availability" AS ENUM('now', 'two_weeks', 'booked');--> statement-breakpoint
CREATE TYPE "public"."checkout_status" AS ENUM('open', 'paid', 'expired');--> statement-breakpoint
CREATE TYPE "public"."delivery_method" AS ENUM('ship', 'collect');--> statement-breakpoint
CREATE TYPE "public"."design_status" AS ENUM('draft', 'pending_review', 'published', 'hidden');--> statement-breakpoint
CREATE TYPE "public"."email_status" AS ENUM('queued', 'held', 'sent', 'delivered', 'bounced', 'failed');--> statement-breakpoint
CREATE TYPE "public"."enclosure_kind" AS ENUM('open', 'optional', 'enclosed');--> statement-breakpoint
CREATE TYPE "public"."fact_source" AS ENUM('manufacturer_spec', 'manufacturer_support', 'manufacturer_store', 'slicer_profile');--> statement-breakpoint
CREATE TYPE "public"."file_purpose" AS ENUM('model', 'photo', 'portfolio', 'attachment', 'delivery', 'derived');--> statement-breakpoint
CREATE TYPE "public"."file_status" AS ENUM('pending', 'stored', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."filtration_kind" AS ENUM('none', 'optional', 'carbon', 'unconfirmed');--> statement-breakpoint
CREATE TYPE "public"."geo_precision" AS ENUM('address', 'device', 'locality');--> statement-breakpoint
CREATE TYPE "public"."job_status" AS ENUM('queued', 'running', 'done', 'dead');--> statement-breakpoint
CREATE TYPE "public"."material_support" AS ENUM('stock', 'needs_upgrade', 'not_supported');--> statement-breakpoint
CREATE TYPE "public"."order_kind" AS ENUM('print', 'design');--> statement-breakpoint
CREATE TYPE "public"."order_status" AS ENUM('awaiting_payment', 'finding_maker', 'accepted', 'printing', 'ready', 'dispatched', 'delivered', 'in_progress', 'completed', 'needs_customer', 'waitlisted', 'cancelled', 'refunded');--> statement-breakpoint
CREATE TYPE "public"."payment_provider" AS ENUM('stripe', 'simulated');--> statement-breakpoint
CREATE TYPE "public"."payment_status" AS ENUM('pending', 'succeeded', 'failed', 'expired', 'partially_refunded', 'refunded');--> statement-breakpoint
CREATE TYPE "public"."payout_status" AS ENUM('pending', 'in_transit', 'paid', 'failed', 'canceled');--> statement-breakpoint
CREATE TYPE "public"."pricing_type" AS ENUM('fixed', 'hourly');--> statement-breakpoint
CREATE TYPE "public"."printer_status" AS ENUM('active', 'paused', 'retired');--> statement-breakpoint
CREATE TYPE "public"."profile_kind" AS ENUM('machine', 'process', 'filament');--> statement-breakpoint
CREATE TYPE "public"."project_stage" AS ENUM('awaiting_payment', 'in_progress', 'delivered', 'changes_requested', 'approved', 'settled', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."proposal_status" AS ENUM('submitted', 'accepted', 'declined', 'withdrawn');--> statement-breakpoint
CREATE TYPE "public"."provider_status" AS ENUM('draft', 'pending_review', 'active', 'suspended');--> statement-breakpoint
CREATE TYPE "public"."print_quality" AS ENUM('fast', 'standard', 'fine');--> statement-breakpoint
CREATE TYPE "public"."quote_basis" AS ENUM('sliced', 'manual');--> statement-breakpoint
CREATE TYPE "public"."quote_status" AS ENUM('analysing', 'slicing', 'priced', 'needs_manual', 'manual_requested', 'ordered', 'expired');--> statement-breakpoint
CREATE TYPE "public"."refund_status" AS ENUM('requested', 'approved', 'processing', 'succeeded', 'failed', 'declined');--> statement-breakpoint
CREATE TYPE "public"."report_status" AS ENUM('open', 'actioned', 'dismissed');--> statement-breakpoint
CREATE TYPE "public"."request_kind" AS ENUM('design', 'modify', 'repair', 'reverse_engineer');--> statement-breakpoint
CREATE TYPE "public"."request_status" AS ENUM('open', 'hired', 'closed');--> statement-breakpoint
CREATE TYPE "public"."review_status" AS ENUM('published', 'hidden');--> statement-breakpoint
CREATE TYPE "public"."slice_status" AS ENUM('queued', 'running', 'done', 'failed');--> statement-breakpoint
CREATE TYPE "public"."source_kind" AS ENUM('first_party', 'creator', 'git', 'api', 'link_only');--> statement-breakpoint
CREATE TYPE "public"."print_strength" AS ENUM('display', 'everyday', 'strong');--> statement-breakpoint
CREATE TYPE "public"."sync_status" AS ENUM('running', 'succeeded', 'failed');--> statement-breakpoint
CREATE TYPE "public"."transfer_status" AS ENUM('pending', 'blocked', 'paid', 'failed', 'reversed');--> statement-breakpoint
CREATE TYPE "public"."urgency" AS ENUM('flexible', 'month', 'week', 'urgent');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('member', 'support', 'admin');--> statement-breakpoint
CREATE TYPE "public"."verification" AS ENUM('unverified', 'pending', 'verified', 'rejected');--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "addresses" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid,
	"name" text NOT NULL,
	"line1" text NOT NULL,
	"line2" text,
	"suburb" text NOT NULL,
	"state" "au_state" NOT NULL,
	"postcode" text NOT NULL,
	"lat" double precision,
	"lng" double precision,
	"precision" "geo_precision",
	"is_default" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "addresses_postcode_ck" CHECK ("addresses"."postcode" ~ '^[0-9]{4}$')
);
--> statement-breakpoint
CREATE TABLE "assignments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" uuid NOT NULL,
	"maker_id" uuid NOT NULL,
	"printer_id" uuid NOT NULL,
	"status" "assignment_status" DEFAULT 'offered' NOT NULL,
	"attempt" smallint NOT NULL,
	"distance_km" double precision,
	"slice_id" uuid,
	"earnings_cents" integer NOT NULL,
	"respond_by" timestamp with time zone NOT NULL,
	"responded_at" timestamp with time zone,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY NOT NULL,
	"actor_user_id" uuid,
	"action" text NOT NULL,
	"target" text NOT NULL,
	"detail" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"blurb" text NOT NULL,
	"position" smallint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "checkouts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"visitor_id" text NOT NULL,
	"user_id" uuid,
	"status" "checkout_status" DEFAULT 'open' NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"total_cents" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "checkouts_total_ck" CHECK ("checkouts"."total_cents" > 0)
);
--> statement-breakpoint
CREATE TABLE "design_request_files" (
	"request_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	CONSTRAINT "design_request_files_request_id_file_id_pk" PRIMARY KEY("request_id","file_id")
);
--> statement-breakpoint
CREATE TABLE "design_requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"visitor_id" text NOT NULL,
	"user_id" uuid,
	"access_token_hash" text NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"kind" "request_kind" NOT NULL,
	"specialisation_id" text NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"what_broke" text,
	"product_model" text,
	"measurements" text,
	"budget_cents" integer,
	"urgency" "urgency" DEFAULT 'flexible' NOT NULL,
	"status" "request_status" DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "design_requests_code_unique" UNIQUE("code"),
	CONSTRAINT "design_requests_budget_ck" CHECK ("design_requests"."budget_cents" is null or "design_requests"."budget_cents" > 0)
);
--> statement-breakpoint
CREATE TABLE "design_sources" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"kind" "source_kind" NOT NULL,
	"homepage" text NOT NULL,
	"terms_url" text,
	"permission" text NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"sync_every_hours" integer,
	"last_success_at" timestamp with time zone,
	"cursor" text
);
--> statement-breakpoint
CREATE TABLE "design_sync_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"source_id" text NOT NULL,
	"status" "sync_status" DEFAULT 'running' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"seen" integer DEFAULT 0 NOT NULL,
	"created" integer DEFAULT 0 NOT NULL,
	"updated" integer DEFAULT 0 NOT NULL,
	"duplicates" integer DEFAULT 0 NOT NULL,
	"skipped" integer DEFAULT 0 NOT NULL,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "designer_services" (
	"id" uuid PRIMARY KEY NOT NULL,
	"designer_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"pricing" "pricing_type" NOT NULL,
	"price_cents" integer NOT NULL,
	"delivery_days" smallint NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "designer_services_ck" CHECK ("designer_services"."price_cents" > 0 and "designer_services"."delivery_days" > 0)
);
--> statement-breakpoint
CREATE TABLE "designer_specialisations" (
	"designer_id" uuid NOT NULL,
	"specialisation_id" text NOT NULL,
	CONSTRAINT "designer_specialisations_designer_id_specialisation_id_pk" PRIMARY KEY("designer_id","specialisation_id")
);
--> statement-breakpoint
CREATE TABLE "designers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"display_name" text NOT NULL,
	"company" text,
	"headline" text NOT NULL,
	"bio" text DEFAULT '' NOT NULL,
	"status" "provider_status" DEFAULT 'draft' NOT NULL,
	"paused_at" timestamp with time zone,
	"years_experience" smallint DEFAULT 0 NOT NULL,
	"software" text[] DEFAULT '{}'::text[] NOT NULL,
	"hourly_rate_cents" integer,
	"minimum_project_cents" integer DEFAULT 0 NOT NULL,
	"availability" "availability" DEFAULT 'now' NOT NULL,
	"suburb" text NOT NULL,
	"state" "au_state" NOT NULL,
	"postcode" text NOT NULL,
	"links" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"rating_sum" integer DEFAULT 0 NOT NULL,
	"rating_count" integer DEFAULT 0 NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "designers_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "designers_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "designs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"source_id" text NOT NULL,
	"source_ref" text NOT NULL,
	"source_revision" text,
	"source_url" text,
	"status" "design_status" DEFAULT 'draft' NOT NULL,
	"title" text NOT NULL,
	"summary" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"creator_name" text NOT NULL,
	"creator_url" text,
	"creator_id" uuid,
	"category_id" text NOT NULL,
	"licence_id" text NOT NULL,
	"model_file_id" uuid,
	"content_sha" text,
	"image_path" text,
	"image_file_id" uuid,
	"image_note" text,
	"tint" text,
	"default_material_id" text,
	"default_strength" "print_strength" DEFAULT 'everyday' NOT NULL,
	"needs_supports" boolean DEFAULT false NOT NULL,
	"featured_rank" integer,
	"search" text DEFAULT '' NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "designs_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "disputes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"payment_id" uuid NOT NULL,
	"provider_dispute_id" text NOT NULL,
	"status" text NOT NULL,
	"reason" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"evidence_due_by" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "disputes_provider_dispute_id_unique" UNIQUE("provider_dispute_id")
);
--> statement-breakpoint
CREATE TABLE "emails" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"to_email" text NOT NULL,
	"subject" text NOT NULL,
	"html" text NOT NULL,
	"text_body" text NOT NULL,
	"status" "email_status" DEFAULT 'queued' NOT NULL,
	"dedupe_key" text NOT NULL,
	"provider_id" text,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"last_error" text,
	"order_id" uuid,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "emails_dedupe_key_unique" UNIQUE("dedupe_key"),
	CONSTRAINT "emails_provider_id_unique" UNIQUE("provider_id")
);
--> statement-breakpoint
CREATE TABLE "files" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid,
	"visitor_id" text,
	"purpose" "file_purpose" NOT NULL,
	"status" "file_status" DEFAULT 'pending' NOT NULL,
	"is_public" boolean DEFAULT false NOT NULL,
	"filename" text NOT NULL,
	"content_type" text NOT NULL,
	"bytes" double precision NOT NULL,
	"sha256" text,
	"storage_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "files_storage_key_unique" UNIQUE("storage_key"),
	CONSTRAINT "files_bytes_ck" CHECK ("files"."bytes" >= 0),
	CONSTRAINT "files_stored_has_hash" CHECK ("files"."status" <> 'stored' or "files"."sha256" is not null)
);
--> statement-breakpoint
CREATE TABLE "funnel_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"visitor_id" text NOT NULL,
	"event" text NOT NULL,
	"journey" text NOT NULL,
	"quote_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"payload" jsonb NOT NULL,
	"status" "job_status" DEFAULT 'queued' NOT NULL,
	"dedupe_key" text,
	"run_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"max_attempts" smallint DEFAULT 5 NOT NULL,
	"locked_at" timestamp with time zone,
	"locked_by" text,
	"last_error" text,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "licences" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"url" text NOT NULL,
	"allows_paid_printing" boolean NOT NULL,
	"requires_attribution" boolean NOT NULL,
	"allows_changes" boolean NOT NULL,
	"summary" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "localities" (
	"id" integer PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"state" "au_state" NOT NULL,
	"postcode" text NOT NULL,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL
);
--> statement-breakpoint
CREATE TABLE "maker_shipping_rates" (
	"id" uuid PRIMARY KEY NOT NULL,
	"maker_id" uuid NOT NULL,
	"label" text NOT NULL,
	"same_state_only" boolean DEFAULT false NOT NULL,
	"price_cents" integer NOT NULL,
	"max_grams" integer NOT NULL,
	"max_longest_mm" integer NOT NULL,
	"transit_days_min" smallint NOT NULL,
	"transit_days_max" smallint NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "maker_shipping_rates_ck" CHECK ("maker_shipping_rates"."price_cents" >= 0 and "maker_shipping_rates"."transit_days_min" >= 0 and "maker_shipping_rates"."transit_days_max" >= "maker_shipping_rates"."transit_days_min")
);
--> statement-breakpoint
CREATE TABLE "makers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"display_name" text NOT NULL,
	"bio" text DEFAULT '' NOT NULL,
	"status" "provider_status" DEFAULT 'draft' NOT NULL,
	"paused_at" timestamp with time zone,
	"abn" text,
	"gst_registered" boolean DEFAULT false NOT NULL,
	"address_line1" text,
	"lat" double precision,
	"lng" double precision,
	"precision" "geo_precision",
	"suburb" text NOT NULL,
	"state" "au_state" NOT NULL,
	"postcode" text NOT NULL,
	"public_lat" double precision,
	"public_lng" double precision,
	"daily_print_hours" double precision DEFAULT 10 NOT NULL,
	"max_open_jobs" integer DEFAULT 4 NOT NULL,
	"handling_days" smallint DEFAULT 1 NOT NULL,
	"cutoff_hour" smallint DEFAULT 12 NOT NULL,
	"workdays" smallint[] DEFAULT '{1,2,3,4,5}'::smallint[] NOT NULL,
	"offers_shipping" boolean DEFAULT true NOT NULL,
	"offers_collection" boolean DEFAULT false NOT NULL,
	"collection_notes" text DEFAULT '' NOT NULL,
	"rating_sum" integer DEFAULT 0 NOT NULL,
	"rating_count" integer DEFAULT 0 NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "makers_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "makers_slug_unique" UNIQUE("slug"),
	CONSTRAINT "makers_abn_ck" CHECK ("makers"."abn" is null or "makers"."abn" ~ '^[0-9]{11}$'),
	CONSTRAINT "makers_gst_needs_abn" CHECK (not "makers"."gst_registered" or "makers"."abn" is not null),
	CONSTRAINT "makers_hours_ck" CHECK ("makers"."daily_print_hours" > 0 and "makers"."daily_print_hours" <= 24),
	CONSTRAINT "makers_timing_ck" CHECK ("makers"."handling_days" between 0 and 30 and "makers"."cutoff_hour" between 0 and 23 and "makers"."max_open_jobs" between 1 and 200),
	CONSTRAINT "makers_active_is_located" CHECK ("makers"."status" <> 'active' or ("makers"."lat" is not null and "makers"."lng" is not null and "makers"."public_lat" is not null and "makers"."public_lng" is not null)),
	CONSTRAINT "makers_offers_something" CHECK ("makers"."offers_shipping" or "makers"."offers_collection"),
	CONSTRAINT "makers_workdays_ck" CHECK (cardinality("makers"."workdays") > 0 and "makers"."workdays" <@ '{0,1,2,3,4,5,6}'::smallint[])
);
--> statement-breakpoint
CREATE TABLE "manual_quotes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"quote_id" uuid NOT NULL,
	"printer_id" uuid NOT NULL,
	"items_cents" integer,
	"shipping_cents" integer,
	"production_days" smallint,
	"note" text DEFAULT '' NOT NULL,
	"declined_at" timestamp with time zone,
	"answered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "manual_quotes_ck" CHECK ("manual_quotes"."items_cents" is null or ("manual_quotes"."items_cents" > 0 and "manual_quotes"."shipping_cents" >= 0 and "manual_quotes"."production_days" > 0))
);
--> statement-breakpoint
CREATE TABLE "materials" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"position" smallint NOT NULL,
	"good_for" text NOT NULL,
	"watch_out" text NOT NULL,
	"heat_c" integer,
	"outdoors" boolean DEFAULT false NOT NULL,
	"flexible" boolean DEFAULT false NOT NULL,
	"needs_enclosure" boolean DEFAULT false NOT NULL,
	"needs_filtration" boolean DEFAULT false NOT NULL,
	"needs_hardened_nozzle" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "message_files" (
	"message_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	CONSTRAINT "message_files_message_id_file_id_pk" PRIMARY KEY("message_id","file_id")
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"thread_id" uuid NOT NULL,
	"sender" "actor_type" NOT NULL,
	"sender_user_id" uuid,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "model_analyses" (
	"file_id" uuid PRIMARY KEY NOT NULL,
	"status" "analysis_status" DEFAULT 'queued' NOT NULL,
	"format" text NOT NULL,
	"triangles" integer,
	"size_x" double precision,
	"size_y" double precision,
	"size_z" double precision,
	"volume_mm3" double precision,
	"area_mm2" double precision,
	"watertight" boolean,
	"shells" integer,
	"issues" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"mesh_file_id" uuid,
	"error" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "model_analyses_ready_has_size" CHECK ("model_analyses"."status" <> 'ready' or ("model_analyses"."size_x" > 0 and "model_analyses"."size_y" > 0 and "model_analyses"."size_z" > 0))
);
--> statement-breakpoint
CREATE TABLE "model_materials" (
	"model_id" text NOT NULL,
	"material_id" text NOT NULL,
	"support" "material_support" NOT NULL,
	"requirement" text,
	CONSTRAINT "model_materials_model_id_material_id_pk" PRIMARY KEY("model_id","material_id")
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"href" text NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "order_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" uuid NOT NULL,
	"actor" "actor_type" NOT NULL,
	"actor_user_id" uuid,
	"from_status" "order_status",
	"to_status" "order_status",
	"message" text NOT NULL,
	"customer_visible" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"kind" "order_kind" NOT NULL,
	"status" "order_status" DEFAULT 'awaiting_payment' NOT NULL,
	"checkout_id" uuid NOT NULL,
	"user_id" uuid,
	"visitor_id" text NOT NULL,
	"email" text NOT NULL,
	"customer_name" text NOT NULL,
	"title" text NOT NULL,
	"access_token_hash" text NOT NULL,
	"quote_id" uuid,
	"project_id" uuid,
	"maker_id" uuid,
	"printer_id" uuid,
	"designer_id" uuid,
	"price" jsonb NOT NULL,
	"total_cents" integer NOT NULL,
	"platform_fee_cents" integer NOT NULL,
	"delivery" "delivery_method",
	"ship_to" jsonb,
	"dest_lat" double precision,
	"dest_lng" double precision,
	"dispatch_by" text,
	"arrive_from" text,
	"arrive_to" text,
	"carrier" text,
	"tracking_number" text,
	"tracking_url" text,
	"placed_at" timestamp with time zone,
	"dispatched_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_code_unique" UNIQUE("code"),
	CONSTRAINT "orders_kind_shape" CHECK (("orders"."kind" = 'print' and "orders"."quote_id" is not null and "orders"."project_id" is null and "orders"."delivery" is not null) or ("orders"."kind" = 'design' and "orders"."project_id" is not null and "orders"."quote_id" is null)),
	CONSTRAINT "orders_money_ck" CHECK ("orders"."total_cents" > 0 and "orders"."platform_fee_cents" >= 0 and "orders"."platform_fee_cents" <= "orders"."total_cents"),
	CONSTRAINT "orders_ship_has_address" CHECK ("orders"."delivery" is distinct from 'ship' or "orders"."ship_to" is not null),
	CONSTRAINT "orders_in_production_has_maker" CHECK ("orders"."kind" <> 'print' or "orders"."status" not in ('accepted','printing','ready','dispatched','delivered','completed') or "orders"."maker_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"checkout_id" uuid NOT NULL,
	"provider" "payment_provider" NOT NULL,
	"status" "payment_status" DEFAULT 'pending' NOT NULL,
	"amount_cents" integer NOT NULL,
	"refunded_cents" integer DEFAULT 0 NOT NULL,
	"session_id" text,
	"payment_intent_id" text,
	"charge_id" text,
	"livemode" boolean DEFAULT false NOT NULL,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_session_id_unique" UNIQUE("session_id"),
	CONSTRAINT "payments_payment_intent_id_unique" UNIQUE("payment_intent_id"),
	CONSTRAINT "payments_charge_id_unique" UNIQUE("charge_id"),
	CONSTRAINT "payments_amount_ck" CHECK ("payments"."amount_cents" > 0 and "payments"."refunded_cents" between 0 and "payments"."amount_cents")
);
--> statement-breakpoint
CREATE TABLE "payout_accounts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"provider" "payment_provider" NOT NULL,
	"provider_account_id" text NOT NULL,
	"transfers_active" boolean DEFAULT false NOT NULL,
	"payouts_active" boolean DEFAULT false NOT NULL,
	"requirements_due" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payout_accounts_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "payout_accounts_provider_account_id_unique" UNIQUE("provider_account_id")
);
--> statement-breakpoint
CREATE TABLE "payouts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"payout_account_id" uuid NOT NULL,
	"provider_payout_id" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"status" "payout_status" NOT NULL,
	"arrival_date" text,
	"failure_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payouts_provider_payout_id_unique" UNIQUE("provider_payout_id")
);
--> statement-breakpoint
CREATE TABLE "portfolio_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"designer_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"image_file_id" uuid,
	"image_path" text,
	"external_url" text,
	"position" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "printer_materials" (
	"printer_id" uuid NOT NULL,
	"material_id" text NOT NULL,
	"price_per_kg_cents" integer NOT NULL,
	"colours" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"in_stock" boolean DEFAULT true NOT NULL,
	CONSTRAINT "printer_materials_printer_id_material_id_pk" PRIMARY KEY("printer_id","material_id"),
	CONSTRAINT "printer_materials_price_ck" CHECK ("printer_materials"."price_per_kg_cents" > 0)
);
--> statement-breakpoint
CREATE TABLE "printer_model_facts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"model_id" text NOT NULL,
	"field" text NOT NULL,
	"value" text NOT NULL,
	"source_type" "fact_source" NOT NULL,
	"source_url" text NOT NULL,
	"checked_on" text NOT NULL,
	"note" text,
	"conflicts" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "printer_models" (
	"id" text PRIMARY KEY NOT NULL,
	"manufacturer" text NOT NULL,
	"model" text NOT NULL,
	"technology" text DEFAULT 'FDM' NOT NULL,
	"build_x" integer NOT NULL,
	"build_y" integer NOT NULL,
	"build_z" integer NOT NULL,
	"usable_x" integer NOT NULL,
	"usable_y" integer NOT NULL,
	"usable_z" integer NOT NULL,
	"max_nozzle_c" integer NOT NULL,
	"max_bed_c" integer NOT NULL,
	"enclosure" "enclosure_kind" NOT NULL,
	"filtration" "filtration_kind" NOT NULL,
	"stock_nozzle" text NOT NULL,
	"stock_nozzle_hardened" boolean NOT NULL,
	"limitations" text DEFAULT '' NOT NULL,
	"verified_on" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "printers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"maker_id" uuid NOT NULL,
	"model_id" text NOT NULL,
	"nickname" text NOT NULL,
	"status" "printer_status" DEFAULT 'active' NOT NULL,
	"verification" "verification" DEFAULT 'pending' NOT NULL,
	"nozzle_mm" double precision DEFAULT 0.4 NOT NULL,
	"nozzle_hardened" boolean DEFAULT false NOT NULL,
	"has_enclosure" boolean DEFAULT false NOT NULL,
	"has_filtration" boolean DEFAULT false NOT NULL,
	"limitations" text DEFAULT '' NOT NULL,
	"hourly_rate_cents" integer NOT NULL,
	"setup_fee_cents" integer NOT NULL,
	"minimum_job_cents" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "printers_prices_ck" CHECK ("printers"."hourly_rate_cents" >= 0 and "printers"."setup_fee_cents" >= 0 and "printers"."minimum_job_cents" >= 0),
	CONSTRAINT "printers_nozzle_ck" CHECK ("printers"."nozzle_mm" between 0.1 and 2)
);
--> statement-breakpoint
CREATE TABLE "project_deliveries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"version" smallint NOT NULL,
	"file_id" uuid NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY NOT NULL,
	"request_id" uuid NOT NULL,
	"proposal_id" uuid NOT NULL,
	"designer_id" uuid NOT NULL,
	"stage" "project_stage" DEFAULT 'awaiting_payment' NOT NULL,
	"revisions_used" smallint DEFAULT 0 NOT NULL,
	"due_on" text,
	"approved_file_id" uuid,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "projects_request_id_unique" UNIQUE("request_id"),
	CONSTRAINT "projects_proposal_id_unique" UNIQUE("proposal_id"),
	CONSTRAINT "projects_approved_ck" CHECK ("projects"."stage" not in ('approved','settled') or "projects"."approved_at" is not null)
);
--> statement-breakpoint
CREATE TABLE "proposals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"request_id" uuid NOT NULL,
	"designer_id" uuid NOT NULL,
	"status" "proposal_status" DEFAULT 'submitted' NOT NULL,
	"price_cents" integer NOT NULL,
	"delivery_days" smallint NOT NULL,
	"scope" text NOT NULL,
	"revisions" smallint DEFAULT 2 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "proposals_ck" CHECK ("proposals"."price_cents" >= 1000 and "proposals"."delivery_days" between 1 and 365 and "proposals"."revisions" between 0 and 20)
);
--> statement-breakpoint
CREATE TABLE "quotes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"visitor_id" text NOT NULL,
	"user_id" uuid,
	"status" "quote_status" DEFAULT 'analysing' NOT NULL,
	"title" text NOT NULL,
	"design_id" uuid,
	"project_id" uuid,
	"model_file_id" uuid NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL,
	"material_id" text NOT NULL,
	"colour" text,
	"quality" "print_quality" DEFAULT 'standard' NOT NULL,
	"strength" "print_strength" DEFAULT 'everyday' NOT NULL,
	"supports" boolean DEFAULT true NOT NULL,
	"auto_orient" boolean DEFAULT false NOT NULL,
	"printer_id" uuid,
	"printer_pinned" boolean DEFAULT false NOT NULL,
	"delivery" "delivery_method" DEFAULT 'ship' NOT NULL,
	"shipping_rate_id" text,
	"dest_suburb" text,
	"dest_state" "au_state",
	"dest_postcode" text,
	"dest_lat" double precision,
	"dest_lng" double precision,
	"dest_precision" "geo_precision",
	"slice_id" uuid,
	"basis" "quote_basis",
	"price" jsonb,
	"timing" jsonb,
	"problem" text,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quotes_quantity_ck" CHECK ("quotes"."quantity" between 1 and 500),
	CONSTRAINT "quotes_priced_is_complete" CHECK ("quotes"."status" not in ('priced','ordered') or ("quotes"."price" is not null and "quotes"."basis" is not null)),
	CONSTRAINT "quotes_sliced_has_slice" CHECK ("quotes"."basis" is distinct from 'sliced' or "quotes"."slice_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"id" uuid PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	"last_request" double precision DEFAULT 0 NOT NULL,
	CONSTRAINT "rate_limits_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "refunds" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"status" "refund_status" DEFAULT 'requested' NOT NULL,
	"amount_cents" integer NOT NULL,
	"reason" text NOT NULL,
	"requested_by" "actor_type" NOT NULL,
	"decided_by" uuid,
	"decision_note" text,
	"provider_refund_id" text,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "refunds_provider_refund_id_unique" UNIQUE("provider_refund_id"),
	CONSTRAINT "refunds_amount_ck" CHECK ("refunds"."amount_cents" > 0)
);
--> statement-breakpoint
CREATE TABLE "reports" (
	"id" uuid PRIMARY KEY NOT NULL,
	"review_id" uuid,
	"design_id" uuid,
	"order_id" uuid,
	"reason" text NOT NULL,
	"reporter_user_id" uuid,
	"status" "report_status" DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reports_one_subject" CHECK (num_nonnulls("reports"."review_id", "reports"."design_id", "reports"."order_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "request_invites" (
	"request_id" uuid NOT NULL,
	"designer_id" uuid NOT NULL,
	"declined_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "request_invites_request_id_designer_id_pk" PRIMARY KEY("request_id","designer_id")
);
--> statement-breakpoint
CREATE TABLE "reviews" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" uuid NOT NULL,
	"maker_id" uuid,
	"designer_id" uuid,
	"rating" smallint NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"author_name" text NOT NULL,
	"status" "review_status" DEFAULT 'published' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reviews_order_id_unique" UNIQUE("order_id"),
	CONSTRAINT "reviews_rating_ck" CHECK ("reviews"."rating" between 1 and 5),
	CONSTRAINT "reviews_one_subject" CHECK (("reviews"."maker_id" is null) <> ("reviews"."designer_id" is null))
);
--> statement-breakpoint
CREATE TABLE "saved_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"design_id" uuid,
	"designer_id" uuid,
	"printer_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "saved_one_subject" CHECK (num_nonnulls("saved_items"."design_id", "saved_items"."designer_id", "saved_items"."printer_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"token" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_token_unique" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "slicer_profiles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" "profile_kind" NOT NULL,
	"model_id" text NOT NULL,
	"nozzle_mm" double precision NOT NULL,
	"quality" "print_quality",
	"material_id" text,
	"name" text NOT NULL,
	"slicer" text NOT NULL,
	"slicer_version" text NOT NULL,
	"sha256" text NOT NULL,
	"content" jsonb NOT NULL,
	"is_current" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "slicer_profiles_shape" CHECK (("slicer_profiles"."kind" = 'process') = ("slicer_profiles"."quality" is not null) and ("slicer_profiles"."kind" = 'filament') = ("slicer_profiles"."material_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "slices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"status" "slice_status" DEFAULT 'queued' NOT NULL,
	"mesh_sha256" text NOT NULL,
	"mesh_file_id" uuid NOT NULL,
	"machine_profile_id" uuid NOT NULL,
	"process_profile_id" uuid NOT NULL,
	"filament_profile_id" uuid NOT NULL,
	"strength" "print_strength" NOT NULL,
	"supports" boolean NOT NULL,
	"auto_orient" boolean DEFAULT false NOT NULL,
	"print_seconds" integer,
	"filament_grams" double precision,
	"filament_mm" double precision,
	"layers" integer,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"project_file_id" uuid,
	"slicer_version" text,
	"error" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "slices_key_unique" UNIQUE("key"),
	CONSTRAINT "slices_done_has_numbers" CHECK ("slices"."status" <> 'done' or ("slices"."print_seconds" > 0 and "slices"."filament_grams" > 0 and "slices"."slicer_version" is not null))
);
--> statement-breakpoint
CREATE TABLE "specialisations" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"blurb" text NOT NULL,
	"position" smallint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "threads" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" uuid,
	"maker_id" uuid,
	"request_id" uuid,
	"designer_id" uuid,
	"last_message_at" timestamp with time zone,
	"customer_read_at" timestamp with time zone,
	"provider_read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "threads_shape" CHECK (("threads"."order_id" is not null and "threads"."maker_id" is not null and "threads"."request_id" is null and "threads"."designer_id" is null) or ("threads"."request_id" is not null and "threads"."designer_id" is not null and "threads"."order_id" is null and "threads"."maker_id" is null))
);
--> statement-breakpoint
CREATE TABLE "transfers" (
	"id" uuid PRIMARY KEY NOT NULL,
	"order_id" uuid NOT NULL,
	"payee_user_id" uuid NOT NULL,
	"status" "transfer_status" DEFAULT 'pending' NOT NULL,
	"amount_cents" integer NOT NULL,
	"commission_cents" integer NOT NULL,
	"provider" "payment_provider" NOT NULL,
	"provider_transfer_id" text,
	"blocked_reason" text,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "transfers_order_id_unique" UNIQUE("order_id"),
	CONSTRAINT "transfers_provider_transfer_id_unique" UNIQUE("provider_transfer_id"),
	CONSTRAINT "transfers_amount_ck" CHECK ("transfers"."amount_cents" >= 0 and "transfers"."commission_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"role" "user_role" DEFAULT 'member' NOT NULL,
	"phone" text,
	"is_demo" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verifications" (
	"id" uuid PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "waitlist" (
	"id" uuid PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"quote_id" uuid,
	"order_id" uuid,
	"suburb" text,
	"state" "au_state",
	"lat" double precision,
	"lng" double precision,
	"material_id" text,
	"notified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webhook_events" (
	"id" text PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	"error" text
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "addresses" ADD CONSTRAINT "addresses_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_maker_id_makers_id_fk" FOREIGN KEY ("maker_id") REFERENCES "public"."makers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_printer_id_printers_id_fk" FOREIGN KEY ("printer_id") REFERENCES "public"."printers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_slice_id_slices_id_fk" FOREIGN KEY ("slice_id") REFERENCES "public"."slices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checkouts" ADD CONSTRAINT "checkouts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "design_request_files" ADD CONSTRAINT "design_request_files_request_id_design_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."design_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "design_request_files" ADD CONSTRAINT "design_request_files_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "design_requests" ADD CONSTRAINT "design_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "design_requests" ADD CONSTRAINT "design_requests_specialisation_id_specialisations_id_fk" FOREIGN KEY ("specialisation_id") REFERENCES "public"."specialisations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "design_sync_runs" ADD CONSTRAINT "design_sync_runs_source_id_design_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."design_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "designer_services" ADD CONSTRAINT "designer_services_designer_id_designers_id_fk" FOREIGN KEY ("designer_id") REFERENCES "public"."designers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "designer_specialisations" ADD CONSTRAINT "designer_specialisations_designer_id_designers_id_fk" FOREIGN KEY ("designer_id") REFERENCES "public"."designers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "designer_specialisations" ADD CONSTRAINT "designer_specialisations_specialisation_id_specialisations_id_fk" FOREIGN KEY ("specialisation_id") REFERENCES "public"."specialisations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "designers" ADD CONSTRAINT "designers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "designs" ADD CONSTRAINT "designs_source_id_design_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."design_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "designs" ADD CONSTRAINT "designs_creator_id_users_id_fk" FOREIGN KEY ("creator_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "designs" ADD CONSTRAINT "designs_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "designs" ADD CONSTRAINT "designs_licence_id_licences_id_fk" FOREIGN KEY ("licence_id") REFERENCES "public"."licences"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "designs" ADD CONSTRAINT "designs_model_file_id_files_id_fk" FOREIGN KEY ("model_file_id") REFERENCES "public"."files"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "designs" ADD CONSTRAINT "designs_image_file_id_files_id_fk" FOREIGN KEY ("image_file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "designs" ADD CONSTRAINT "designs_default_material_id_materials_id_fk" FOREIGN KEY ("default_material_id") REFERENCES "public"."materials"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disputes" ADD CONSTRAINT "disputes_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "emails" ADD CONSTRAINT "emails_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "funnel_events" ADD CONSTRAINT "funnel_events_quote_id_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."quotes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maker_shipping_rates" ADD CONSTRAINT "maker_shipping_rates_maker_id_makers_id_fk" FOREIGN KEY ("maker_id") REFERENCES "public"."makers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "makers" ADD CONSTRAINT "makers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manual_quotes" ADD CONSTRAINT "manual_quotes_quote_id_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."quotes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manual_quotes" ADD CONSTRAINT "manual_quotes_printer_id_printers_id_fk" FOREIGN KEY ("printer_id") REFERENCES "public"."printers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_files" ADD CONSTRAINT "message_files_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_files" ADD CONSTRAINT "message_files_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_thread_id_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_sender_user_id_users_id_fk" FOREIGN KEY ("sender_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_analyses" ADD CONSTRAINT "model_analyses_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_analyses" ADD CONSTRAINT "model_analyses_mesh_file_id_files_id_fk" FOREIGN KEY ("mesh_file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_materials" ADD CONSTRAINT "model_materials_model_id_printer_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."printer_models"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "model_materials" ADD CONSTRAINT "model_materials_material_id_materials_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."materials"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_events" ADD CONSTRAINT "order_events_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_events" ADD CONSTRAINT "order_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_checkout_id_checkouts_id_fk" FOREIGN KEY ("checkout_id") REFERENCES "public"."checkouts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_quote_id_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."quotes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_maker_id_makers_id_fk" FOREIGN KEY ("maker_id") REFERENCES "public"."makers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_printer_id_printers_id_fk" FOREIGN KEY ("printer_id") REFERENCES "public"."printers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_designer_id_designers_id_fk" FOREIGN KEY ("designer_id") REFERENCES "public"."designers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_checkout_id_checkouts_id_fk" FOREIGN KEY ("checkout_id") REFERENCES "public"."checkouts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_accounts" ADD CONSTRAINT "payout_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_payout_account_id_payout_accounts_id_fk" FOREIGN KEY ("payout_account_id") REFERENCES "public"."payout_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portfolio_items" ADD CONSTRAINT "portfolio_items_designer_id_designers_id_fk" FOREIGN KEY ("designer_id") REFERENCES "public"."designers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "portfolio_items" ADD CONSTRAINT "portfolio_items_image_file_id_files_id_fk" FOREIGN KEY ("image_file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "printer_materials" ADD CONSTRAINT "printer_materials_printer_id_printers_id_fk" FOREIGN KEY ("printer_id") REFERENCES "public"."printers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "printer_materials" ADD CONSTRAINT "printer_materials_material_id_materials_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."materials"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "printer_model_facts" ADD CONSTRAINT "printer_model_facts_model_id_printer_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."printer_models"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "printers" ADD CONSTRAINT "printers_maker_id_makers_id_fk" FOREIGN KEY ("maker_id") REFERENCES "public"."makers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "printers" ADD CONSTRAINT "printers_model_id_printer_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."printer_models"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_deliveries" ADD CONSTRAINT "project_deliveries_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_deliveries" ADD CONSTRAINT "project_deliveries_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_request_id_design_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."design_requests"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_proposal_id_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."proposals"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_designer_id_designers_id_fk" FOREIGN KEY ("designer_id") REFERENCES "public"."designers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_approved_file_id_files_id_fk" FOREIGN KEY ("approved_file_id") REFERENCES "public"."files"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_request_id_design_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."design_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_designer_id_designers_id_fk" FOREIGN KEY ("designer_id") REFERENCES "public"."designers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_design_id_designs_id_fk" FOREIGN KEY ("design_id") REFERENCES "public"."designs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_model_file_id_files_id_fk" FOREIGN KEY ("model_file_id") REFERENCES "public"."files"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_material_id_materials_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."materials"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_printer_id_printers_id_fk" FOREIGN KEY ("printer_id") REFERENCES "public"."printers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_slice_id_slices_id_fk" FOREIGN KEY ("slice_id") REFERENCES "public"."slices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_review_id_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."reviews"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_design_id_designs_id_fk" FOREIGN KEY ("design_id") REFERENCES "public"."designs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_reporter_user_id_users_id_fk" FOREIGN KEY ("reporter_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_invites" ADD CONSTRAINT "request_invites_request_id_design_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."design_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "request_invites" ADD CONSTRAINT "request_invites_designer_id_designers_id_fk" FOREIGN KEY ("designer_id") REFERENCES "public"."designers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_maker_id_makers_id_fk" FOREIGN KEY ("maker_id") REFERENCES "public"."makers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_designer_id_designers_id_fk" FOREIGN KEY ("designer_id") REFERENCES "public"."designers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_items" ADD CONSTRAINT "saved_items_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_items" ADD CONSTRAINT "saved_items_design_id_designs_id_fk" FOREIGN KEY ("design_id") REFERENCES "public"."designs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_items" ADD CONSTRAINT "saved_items_designer_id_designers_id_fk" FOREIGN KEY ("designer_id") REFERENCES "public"."designers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_items" ADD CONSTRAINT "saved_items_printer_id_printers_id_fk" FOREIGN KEY ("printer_id") REFERENCES "public"."printers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slicer_profiles" ADD CONSTRAINT "slicer_profiles_model_id_printer_models_id_fk" FOREIGN KEY ("model_id") REFERENCES "public"."printer_models"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slicer_profiles" ADD CONSTRAINT "slicer_profiles_material_id_materials_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."materials"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slices" ADD CONSTRAINT "slices_mesh_file_id_files_id_fk" FOREIGN KEY ("mesh_file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slices" ADD CONSTRAINT "slices_machine_profile_id_slicer_profiles_id_fk" FOREIGN KEY ("machine_profile_id") REFERENCES "public"."slicer_profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slices" ADD CONSTRAINT "slices_process_profile_id_slicer_profiles_id_fk" FOREIGN KEY ("process_profile_id") REFERENCES "public"."slicer_profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slices" ADD CONSTRAINT "slices_filament_profile_id_slicer_profiles_id_fk" FOREIGN KEY ("filament_profile_id") REFERENCES "public"."slicer_profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slices" ADD CONSTRAINT "slices_project_file_id_files_id_fk" FOREIGN KEY ("project_file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "threads" ADD CONSTRAINT "threads_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "threads" ADD CONSTRAINT "threads_maker_id_makers_id_fk" FOREIGN KEY ("maker_id") REFERENCES "public"."makers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "threads" ADD CONSTRAINT "threads_request_id_design_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."design_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "threads" ADD CONSTRAINT "threads_designer_id_designers_id_fk" FOREIGN KEY ("designer_id") REFERENCES "public"."designers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transfers" ADD CONSTRAINT "transfers_payee_user_id_users_id_fk" FOREIGN KEY ("payee_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waitlist" ADD CONSTRAINT "waitlist_quote_id_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."quotes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waitlist" ADD CONSTRAINT "waitlist_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waitlist" ADD CONSTRAINT "waitlist_material_id_materials_id_fk" FOREIGN KEY ("material_id") REFERENCES "public"."materials"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "accounts_user_idx" ON "accounts" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "accounts_provider_uq" ON "accounts" USING btree ("provider_id","account_id");--> statement-breakpoint
CREATE INDEX "addresses_user_idx" ON "addresses" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "addresses_one_default" ON "addresses" USING btree ("user_id") WHERE "addresses"."is_default";--> statement-breakpoint
CREATE UNIQUE INDEX "assignments_one_live_per_order" ON "assignments" USING btree ("order_id") WHERE "assignments"."status" in ('offered','accepted');--> statement-breakpoint
CREATE UNIQUE INDEX "assignments_attempt_uq" ON "assignments" USING btree ("order_id","attempt");--> statement-breakpoint
CREATE INDEX "assignments_maker_idx" ON "assignments" USING btree ("maker_id","status");--> statement-breakpoint
CREATE INDEX "assignments_printer_idx" ON "assignments" USING btree ("printer_id");--> statement-breakpoint
CREATE INDEX "assignments_slice_idx" ON "assignments" USING btree ("slice_id");--> statement-breakpoint
CREATE INDEX "assignments_deadline_idx" ON "assignments" USING btree ("respond_by") WHERE "assignments"."status" = 'offered';--> statement-breakpoint
CREATE INDEX "audit_log_idx" ON "audit_log" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "checkouts_visitor_idx" ON "checkouts" USING btree ("visitor_id");--> statement-breakpoint
CREATE INDEX "checkouts_user_idx" ON "checkouts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "design_request_files_file_idx" ON "design_request_files" USING btree ("file_id");--> statement-breakpoint
CREATE INDEX "design_requests_user_idx" ON "design_requests" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "design_requests_visitor_idx" ON "design_requests" USING btree ("visitor_id");--> statement-breakpoint
CREATE INDEX "design_requests_spec_idx" ON "design_requests" USING btree ("specialisation_id");--> statement-breakpoint
CREATE INDEX "design_requests_status_idx" ON "design_requests" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "design_sync_runs_source_idx" ON "design_sync_runs" USING btree ("source_id","started_at");--> statement-breakpoint
CREATE INDEX "designer_services_designer_idx" ON "designer_services" USING btree ("designer_id");--> statement-breakpoint
CREATE INDEX "designer_spec_idx" ON "designer_specialisations" USING btree ("specialisation_id");--> statement-breakpoint
CREATE INDEX "designers_status_idx" ON "designers" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "designs_source_ref_uq" ON "designs" USING btree ("source_id","source_ref");--> statement-breakpoint
CREATE INDEX "designs_category_idx" ON "designs" USING btree ("category_id","status");--> statement-breakpoint
CREATE INDEX "designs_listing_idx" ON "designs" USING btree ("status","featured_rank","published_at");--> statement-breakpoint
CREATE INDEX "designs_sha_idx" ON "designs" USING btree ("content_sha");--> statement-breakpoint
CREATE INDEX "designs_model_file_idx" ON "designs" USING btree ("model_file_id");--> statement-breakpoint
CREATE INDEX "designs_creator_idx" ON "designs" USING btree ("creator_id");--> statement-breakpoint
CREATE INDEX "designs_search_idx" ON "designs" USING gin (to_tsvector('english', "search"));--> statement-breakpoint
CREATE INDEX "disputes_payment_idx" ON "disputes" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "emails_status_idx" ON "emails" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "emails_order_idx" ON "emails" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "files_owner_idx" ON "files" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "files_visitor_idx" ON "files" USING btree ("visitor_id");--> statement-breakpoint
CREATE INDEX "files_sha_idx" ON "files" USING btree ("sha256");--> statement-breakpoint
CREATE INDEX "funnel_events_idx" ON "funnel_events" USING btree ("journey","event","created_at");--> statement-breakpoint
CREATE INDEX "funnel_events_quote_idx" ON "funnel_events" USING btree ("quote_id");--> statement-breakpoint
CREATE INDEX "jobs_ready_idx" ON "jobs" USING btree ("run_at") WHERE "jobs"."status" = 'queued';--> statement-breakpoint
CREATE INDEX "jobs_running_idx" ON "jobs" USING btree ("locked_at") WHERE "jobs"."status" = 'running';--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_dedupe_uq" ON "jobs" USING btree ("dedupe_key") WHERE "jobs"."status" in ('queued','running') and "jobs"."dedupe_key" is not null;--> statement-breakpoint
CREATE INDEX "localities_name_idx" ON "localities" USING btree (lower("name") text_pattern_ops);--> statement-breakpoint
CREATE INDEX "localities_postcode_idx" ON "localities" USING btree ("postcode" text_pattern_ops);--> statement-breakpoint
CREATE INDEX "maker_shipping_rates_maker_idx" ON "maker_shipping_rates" USING btree ("maker_id");--> statement-breakpoint
CREATE INDEX "makers_live_idx" ON "makers" USING btree ("public_lat","public_lng") WHERE "makers"."status" = 'active' and "makers"."paused_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "manual_quotes_uq" ON "manual_quotes" USING btree ("quote_id","printer_id");--> statement-breakpoint
CREATE INDEX "manual_quotes_printer_idx" ON "manual_quotes" USING btree ("printer_id");--> statement-breakpoint
CREATE INDEX "message_files_file_idx" ON "message_files" USING btree ("file_id");--> statement-breakpoint
CREATE INDEX "messages_thread_idx" ON "messages" USING btree ("thread_id","created_at");--> statement-breakpoint
CREATE INDEX "model_analyses_mesh_idx" ON "model_analyses" USING btree ("mesh_file_id");--> statement-breakpoint
CREATE INDEX "model_materials_material_idx" ON "model_materials" USING btree ("material_id");--> statement-breakpoint
CREATE INDEX "notifications_user_idx" ON "notifications" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "order_events_order_idx" ON "order_events" USING btree ("order_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "orders_one_live_per_quote" ON "orders" USING btree ("quote_id") WHERE "orders"."status" <> 'cancelled';--> statement-breakpoint
CREATE UNIQUE INDEX "orders_one_live_per_project" ON "orders" USING btree ("project_id") WHERE "orders"."status" <> 'cancelled';--> statement-breakpoint
CREATE INDEX "orders_checkout_idx" ON "orders" USING btree ("checkout_id");--> statement-breakpoint
CREATE INDEX "orders_user_idx" ON "orders" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "orders_email_idx" ON "orders" USING btree (lower("email"));--> statement-breakpoint
CREATE INDEX "orders_maker_idx" ON "orders" USING btree ("maker_id","status");--> statement-breakpoint
CREATE INDEX "orders_printer_idx" ON "orders" USING btree ("printer_id","status");--> statement-breakpoint
CREATE INDEX "orders_designer_idx" ON "orders" USING btree ("designer_id","status");--> statement-breakpoint
CREATE INDEX "orders_status_idx" ON "orders" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "payments_checkout_idx" ON "payments" USING btree ("checkout_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payments_one_success_per_checkout" ON "payments" USING btree ("checkout_id") WHERE "payments"."status" in ('succeeded','partially_refunded','refunded');--> statement-breakpoint
CREATE INDEX "payouts_account_idx" ON "payouts" USING btree ("payout_account_id","created_at");--> statement-breakpoint
CREATE INDEX "portfolio_items_designer_idx" ON "portfolio_items" USING btree ("designer_id","position");--> statement-breakpoint
CREATE INDEX "printer_materials_material_idx" ON "printer_materials" USING btree ("material_id");--> statement-breakpoint
CREATE UNIQUE INDEX "printer_model_facts_uq" ON "printer_model_facts" USING btree ("model_id","field","source_url");--> statement-breakpoint
CREATE INDEX "printers_maker_idx" ON "printers" USING btree ("maker_id");--> statement-breakpoint
CREATE INDEX "printers_model_idx" ON "printers" USING btree ("model_id");--> statement-breakpoint
CREATE UNIQUE INDEX "project_deliveries_file_uq" ON "project_deliveries" USING btree ("project_id","file_id");--> statement-breakpoint
CREATE INDEX "project_deliveries_file_idx" ON "project_deliveries" USING btree ("file_id");--> statement-breakpoint
CREATE INDEX "projects_designer_idx" ON "projects" USING btree ("designer_id","stage");--> statement-breakpoint
CREATE INDEX "projects_approved_file_idx" ON "projects" USING btree ("approved_file_id");--> statement-breakpoint
CREATE UNIQUE INDEX "proposals_one_live" ON "proposals" USING btree ("request_id","designer_id") WHERE "proposals"."status" in ('submitted','accepted');--> statement-breakpoint
CREATE UNIQUE INDEX "proposals_one_accepted" ON "proposals" USING btree ("request_id") WHERE "proposals"."status" = 'accepted';--> statement-breakpoint
CREATE INDEX "proposals_designer_idx" ON "proposals" USING btree ("designer_id","created_at");--> statement-breakpoint
CREATE INDEX "quotes_visitor_idx" ON "quotes" USING btree ("visitor_id","created_at");--> statement-breakpoint
CREATE INDEX "quotes_user_idx" ON "quotes" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "quotes_slice_idx" ON "quotes" USING btree ("slice_id");--> statement-breakpoint
CREATE INDEX "quotes_printer_idx" ON "quotes" USING btree ("printer_id");--> statement-breakpoint
CREATE INDEX "quotes_design_idx" ON "quotes" USING btree ("design_id");--> statement-breakpoint
CREATE INDEX "quotes_project_idx" ON "quotes" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "quotes_file_idx" ON "quotes" USING btree ("model_file_id");--> statement-breakpoint
CREATE INDEX "refunds_order_idx" ON "refunds" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "refunds_payment_idx" ON "refunds" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "refunds_status_idx" ON "refunds" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "refunds_one_open_per_order" ON "refunds" USING btree ("order_id") WHERE "refunds"."status" in ('requested','approved','processing');--> statement-breakpoint
CREATE INDEX "reports_status_idx" ON "reports" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "reports_review_idx" ON "reports" USING btree ("review_id");--> statement-breakpoint
CREATE INDEX "reports_design_idx" ON "reports" USING btree ("design_id");--> statement-breakpoint
CREATE INDEX "reports_order_idx" ON "reports" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "request_invites_designer_idx" ON "request_invites" USING btree ("designer_id","created_at");--> statement-breakpoint
CREATE INDEX "reviews_maker_idx" ON "reviews" USING btree ("maker_id","created_at");--> statement-breakpoint
CREATE INDEX "reviews_designer_idx" ON "reviews" USING btree ("designer_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "saved_design_uq" ON "saved_items" USING btree ("user_id","design_id") WHERE "saved_items"."design_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "saved_designer_uq" ON "saved_items" USING btree ("user_id","designer_id") WHERE "saved_items"."designer_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "saved_printer_uq" ON "saved_items" USING btree ("user_id","printer_id") WHERE "saved_items"."printer_id" is not null;--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "slicer_profiles_content_uq" ON "slicer_profiles" USING btree ("kind","model_id","nozzle_mm","name","sha256");--> statement-breakpoint
CREATE UNIQUE INDEX "slicer_profiles_current_machine" ON "slicer_profiles" USING btree ("model_id","nozzle_mm") WHERE "slicer_profiles"."is_current" and "slicer_profiles"."kind" = 'machine';--> statement-breakpoint
CREATE UNIQUE INDEX "slicer_profiles_current_process" ON "slicer_profiles" USING btree ("model_id","nozzle_mm","quality") WHERE "slicer_profiles"."is_current" and "slicer_profiles"."kind" = 'process';--> statement-breakpoint
CREATE UNIQUE INDEX "slicer_profiles_current_filament" ON "slicer_profiles" USING btree ("model_id","nozzle_mm","material_id") WHERE "slicer_profiles"."is_current" and "slicer_profiles"."kind" = 'filament';--> statement-breakpoint
CREATE INDEX "slices_mesh_idx" ON "slices" USING btree ("mesh_file_id");--> statement-breakpoint
CREATE INDEX "slices_machine_idx" ON "slices" USING btree ("machine_profile_id");--> statement-breakpoint
CREATE INDEX "slices_process_idx" ON "slices" USING btree ("process_profile_id");--> statement-breakpoint
CREATE INDEX "slices_filament_idx" ON "slices" USING btree ("filament_profile_id");--> statement-breakpoint
CREATE INDEX "slices_project_idx" ON "slices" USING btree ("project_file_id");--> statement-breakpoint
CREATE UNIQUE INDEX "threads_order_maker_uq" ON "threads" USING btree ("order_id","maker_id") WHERE "threads"."order_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "threads_request_designer_uq" ON "threads" USING btree ("request_id","designer_id") WHERE "threads"."request_id" is not null;--> statement-breakpoint
CREATE INDEX "threads_maker_idx" ON "threads" USING btree ("maker_id","last_message_at");--> statement-breakpoint
CREATE INDEX "threads_designer_idx" ON "threads" USING btree ("designer_id","last_message_at");--> statement-breakpoint
CREATE INDEX "transfers_payee_idx" ON "transfers" USING btree ("payee_user_id","created_at");--> statement-breakpoint
CREATE INDEX "transfers_status_idx" ON "transfers" USING btree ("status");--> statement-breakpoint
CREATE INDEX "verifications_identifier_idx" ON "verifications" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "waitlist_quote_idx" ON "waitlist" USING btree ("quote_id");--> statement-breakpoint
CREATE INDEX "waitlist_order_idx" ON "waitlist" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "waitlist_open_idx" ON "waitlist" USING btree ("created_at") WHERE "waitlist"."notified_at" is null;--> statement-breakpoint
CREATE INDEX "webhook_events_open_idx" ON "webhook_events" USING btree ("received_at") WHERE "webhook_events"."processed_at" is null;