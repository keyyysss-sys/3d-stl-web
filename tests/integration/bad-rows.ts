/**
 * Rows that must never exist, whoever writes them. `data-model.test.ts` tries every one against a real database and expects a refusal.
 *
 * Each starts from a row that is fine and breaks exactly one thing, so a refusal can only be about that. `by` is the rule that has to
 * refuse it: a constraint by name, or a trigger by the start of what it says.
 */
export type BadRow = { what: string; sql: string; by: string };

const one = (table: string, where: string) => `id = (select id from ${table} where ${where} order by id limit 1)`;
const print = (status: string) => one("orders", `kind = 'print' and status = '${status}'`);
const design = one("orders", "kind = 'design' and status = 'in_progress'");
const set = (table: string, change: string, where: string) => `update ${table} set ${change} where ${where}`;
/** A copy of a row with some of it replaced. */
const copy = (table: string, where: string, change: string) => `insert into ${table} select (jsonb_populate_record(t, jsonb_build_object('id', gen_random_uuid()) || ${change})).* from ${table} t where ${where}`;

export const BAD_ROWS: BadRow[] = [
  /* ------------------------------------------------------ rules that looked sound: a missing value counted as a pass */
  { what: "a file read as ready, with no size", sql: "update model_analyses set size_x = null where file_id = (select file_id from model_analyses where status = 'ready' limit 1)", by: "model_analyses_ready_has_size" },
  { what: "a part that is not a number of millimetres wide", sql: "update model_analyses set size_x = 'NaN' where file_id = (select file_id from model_analyses where status = 'ready' limit 1)", by: "model_analyses_ready_has_size" },
  { what: "a slice that is done, with no print time", sql: set("slices", "print_seconds = null", one("slices", "status = 'done'")), by: "slices_done_has_numbers" },
  { what: "a slice that is done, with no weight", sql: set("slices", "filament_grams = null", one("slices", "status = 'done'")), by: "slices_done_has_numbers" },
  { what: "a slice that weighs NaN, which Postgres sorts above every number", sql: set("slices", "filament_grams = 'NaN'", one("slices", "status = 'done'")), by: "slices_done_has_numbers" },
  { what: "a price by hand with no postage", sql: set("manual_quotes", "shipping_cents = null", one("manual_quotes", "answered_at is not null")), by: "manual_quotes_ck" },
  { what: "a price by hand with no number of days", sql: set("manual_quotes", "production_days = null", one("manual_quotes", "answered_at is not null")), by: "manual_quotes_ck" },
  { what: "a price by hand that nobody answered", sql: set("manual_quotes", "items_cents = 500, shipping_cents = 0, production_days = 2", one("manual_quotes", "answered_at is null and declined_at is null")), by: "manual_quotes_ck" },
  { what: "a price by hand that was given and refused", sql: set("manual_quotes", "declined_at = now()", one("manual_quotes", "answered_at is not null")), by: "manual_quotes_ck" },

  /* ------------------------------------------------------ orders: the money on them */
  { what: "an order whose total is not the total of its price", sql: set("orders", "total_cents = total_cents + 1", print("finding_maker")), by: "orders_price_adds_up" },
  { what: "an order whose commission is not the one in its price", sql: set("orders", "platform_fee_cents = 0", print("finding_maker")), by: "orders_price_adds_up" },
  { what: "an order whose parts do not add up", sql: set("orders", "price = jsonb_set(price, '{itemsCents}', '1')", print("completed")), by: "orders_price_adds_up" },
  { what: "an order with an empty price", sql: set("orders", "price = '{}'", print("completed")), by: "orders_price_adds_up" },
  { what: "a bag that charged something other than what is in it", sql: set("orders", "total_cents = total_cents - 100, price = price || jsonb_build_object('totalCents', total_cents - 100, 'itemsCents', (price ->> 'itemsCents')::int - 100, 'earningsCents', (price ->> 'earningsCents')::int - 100)", print("finding_maker")), by: "checkout " },

  /* ------------------------------------------------------ orders: who, what and where */
  { what: "a print on a printer that belongs to somebody else", sql: set("orders", "status = 'accepted', maker_id = (select id from makers order by id limit 1), printer_id = (select id from printers where maker_id <> (select id from makers order by id limit 1) limit 1)", print("finding_maker")), by: "orders_printer_is_the_makers" },
  { what: "a print with a maker and no printer", sql: set("orders", "status = 'accepted', maker_id = (select id from makers limit 1)", print("finding_maker")), by: "orders_maker_and_printer" },
  { what: "a print with a designer", sql: copy("orders", print("finding_maker"), "jsonb_build_object('code', 'P-BAD1', 'status', 'awaiting_payment', 'placed_at', null, 'quote_id', (select id from quotes q where not exists (select 1 from orders o where o.quote_id = q.id) limit 1), 'designer_id', (select id from designers limit 1))"), by: "orders_kind_shape" },
  { what: "a print of nothing", sql: copy("orders", print("finding_maker"), "jsonb_build_object('code', 'P-BAD1', 'status', 'awaiting_payment', 'placed_at', null, 'quote_id', null)"), by: "orders_kind_shape" },
  { what: "one price sold twice", sql: copy("orders", print("completed"), "jsonb_build_object('code', 'P-BAD1', 'status', 'awaiting_payment', 'placed_at', null)"), by: "orders_one_live_per_quote" },
  { what: "a design job with no designer", sql: copy("orders", design, "jsonb_build_object('code', 'D-BAD1', 'status', 'awaiting_payment', 'placed_at', null, 'designer_id', null)"), by: "order " },
  { what: "a design job for a designer who was not hired", sql: copy("orders", design, "jsonb_build_object('code', 'D-BAD1', 'status', 'awaiting_payment', 'placed_at', null, 'designer_id', (select id from designers where id <> t.designer_id limit 1), 'project_id', t.project_id)"), by: "order " },
  { what: "a project handed to another designer after it was paid for", sql: set("projects", "designer_id = (select id from designers where id <> projects.designer_id limit 1)", one("projects", "stage = 'in_progress'")), by: "projects_follow_the_quote" },
  { what: "a parcel with no address in it", sql: set("orders", "ship_to = '{}'", print("completed")), by: "orders_ship_has_address" },
  { what: "a parcel to a postcode with three digits", sql: set("orders", `ship_to = jsonb_set(ship_to, '{postcode}', '"305"')`, print("completed")), by: "orders_ship_has_address" },
  { what: "a place with a latitude and no longitude", sql: set("orders", "dest_lat = -37, dest_lng = null", print("completed")), by: "orders_place_ck" },
  { what: "a place that is not on Earth", sql: set("orders", "dest_lat = -370, dest_lng = 144", print("completed")), by: "orders_place_ck" },
  { what: "a parcel that arrives before it is posted", sql: set("orders", "arrive_from = '2020-01-01', arrive_to = '2020-01-02', dispatch_by = '2020-01-03'", print("completed")), by: "orders_dates_in_order" },
  { what: "a day that does not exist", sql: set("orders", "dispatch_by = '2026-02-31'", print("completed")), by: "date/time field value out of range" },

  /* ------------------------------------------------------ orders: how they move */
  { what: "a print that jumps from paid to finished", sql: set("orders", "status = 'completed', completed_at = now(), delivered_at = now(), printer_id = (select id from printers order by id limit 1), maker_id = (select maker_id from printers order by id limit 1)", print("finding_maker")), by: "order " },
  { what: "a refunded order that goes back to printing", sql: set("orders", "status = 'printing'", print("refunded")), by: "order " },
  { what: "a print in a stage only design work has", sql: set("orders", "status = 'in_progress'", print("finding_maker")), by: "order " },
  { what: "an order that starts without being paid for", sql: copy("orders", print("finding_maker"), "jsonb_build_object('code', 'P-BAD2', 'quote_id', (select id from quotes q where not exists (select 1 from orders o where o.quote_id = q.id) limit 1))"), by: "order " },
  { what: "an order at work that was never placed", sql: set("orders", "placed_at = null", print("completed")), by: "orders_stage_has_its_date" },
  { what: "a finished order with no finishing time", sql: set("orders", "completed_at = null", print("completed")), by: "orders_stage_has_its_date" },
  { what: "an order that turns into an order for something else", sql: set("orders", "quote_id = (select id from quotes q where not exists (select 1 from orders o where o.quote_id = q.id) limit 1)", print("completed")), by: "order " },
  { what: "an order moved to somebody else's payment", sql: set("orders", "checkout_id = (select id from checkouts where id <> orders.checkout_id limit 1)", print("completed")), by: "order " },
  { what: "a finished print that somebody else made", sql: set("orders", "maker_id = (select p.maker_id from printers p where p.maker_id <> orders.maker_id order by id limit 1), printer_id = (select p.id from printers p where p.maker_id <> orders.maker_id order by id limit 1)", print("completed")), by: "order " },
  { what: "a finished order that turns out to cost less", sql: set("orders", "total_cents = total_cents - 100, price = price || jsonb_build_object('totalCents', total_cents - 100, 'itemsCents', (price ->> 'itemsCents')::int - 100, 'earningsCents', (price ->> 'earningsCents')::int - 100)", print("completed")), by: "order " },
  { what: "a finished order on which we take all of it", sql: set("orders", "platform_fee_cents = total_cents, price = price || jsonb_build_object('platformFeeCents', total_cents, 'earningsCents', 0)", print("completed")), by: "order " },

  /* ------------------------------------------------------ who was asked */
  { what: "an offer to a maker for a printer that is not theirs", sql: set("assignments", "printer_id = (select p.id from printers p where p.maker_id <> assignments.maker_id limit 1)", one("assignments", "true")), by: "assignments_printer_is_the_makers" },
  { what: "an offer that pays less than nothing", sql: set("assignments", "earnings_cents = -1", one("assignments", "true")), by: "assignments_ck" },
  { what: "an offer accepted at no known time", sql: set("assignments", "responded_at = null", one("assignments", "status = 'fulfilled'")), by: "assignments_answered" },

  /* ------------------------------------------------------ money in and back */
  { what: "a payment that arrived at no known time", sql: set("payments", "paid_at = null", one("payments", "status = 'succeeded'")), by: "payments_paid_has_date" },
  { what: "a payment called refunded with nothing returned", sql: set("payments", "status = 'refunded'", one("payments", "status = 'succeeded'")), by: "payments_status_fits" },
  { what: "a payment called whole with half of it returned", sql: set("payments", "refunded_cents = 1", one("payments", "status = 'succeeded'")), by: "payments_status_fits" },
  { what: "a payment whose amount changes later", sql: set("payments", "amount_cents = amount_cents + 100", one("payments", "status = 'succeeded'")), by: "a payment keeps" },
  { what: "a payment for less than the bag costs", sql: "insert into payments (id, checkout_id, provider, amount_cents) select gen_random_uuid(), id, 'stripe', total_cents - 1 from checkouts limit 1", by: "payment " },
  { what: "a payment that arrived and then never did", sql: set("payments", "status = 'pending'", one("payments", "status = 'succeeded'")), by: "a payment keeps" },
  { what: "a second payment for the same bag", sql: copy("payments", one("payments", "status = 'succeeded'"), "jsonb_build_object('session_id', null, 'payment_intent_id', 'pi_bad', 'charge_id', null)"), by: "payments_one_success_per_checkout" },
  { what: "a payment page with nothing on it", sql: copy("checkouts", one("checkouts", "true"), "jsonb_build_object('status', 'open')"), by: "checkout " },
  { what: "a payment page called paid that nobody paid", sql: set("checkouts", "status = 'paid'", one("checkouts", "status = 'open'")), by: "checkout " },
  { what: "a paid page that opens again", sql: set("checkouts", "status = 'open'", one("checkouts", "status = 'paid'")), by: "checkout " },
  { what: "a payment page whose total changes later", sql: set("checkouts", "total_cents = total_cents + 1", one("checkouts", "status = 'open'")), by: "a checkout keeps" },
  { what: "a refund out of a payment for something else", sql: "insert into refunds (id, order_id, payment_id, amount_cents, reason, requested_by) select gen_random_uuid(), o.id, (select p.id from payments p where p.checkout_id <> o.checkout_id and p.status = 'succeeded' limit 1), 1, 'x', 'staff' from orders o where o.status = 'completed' limit 1", by: "refund " },
  { what: "a refund of more than the order cost", sql: "insert into refunds (id, order_id, payment_id, amount_cents, reason, requested_by) select gen_random_uuid(), o.id, p.id, o.total_cents + 1, 'x', 'staff' from orders o join payments p on p.checkout_id = o.checkout_id where o.status = 'completed' limit 1", by: "refund " },
  { what: "a refund of money that never arrived", sql: "insert into refunds (id, order_id, payment_id, amount_cents, reason, requested_by) select gen_random_uuid(), o.id, p.id, 1, 'x', 'staff' from orders o join payments p on p.checkout_id = o.checkout_id where p.status = 'pending' limit 1", by: "refund " },
  { what: "a second refund of what has all gone back", sql: "insert into refunds (id, order_id, payment_id, amount_cents, reason, requested_by, status) select gen_random_uuid(), r.order_id, r.payment_id, 1, 'x', 'staff', 'approved' from refunds r join orders o on o.id = r.order_id where r.status = 'succeeded' and o.status = 'refunded' limit 1", by: "refund " },

  /* ------------------------------------------------------ money out */
  { what: "a maker marked as paid with no transfer behind it", sql: set("transfers", "provider_transfer_id = null", one("transfers", "status = 'paid'")), by: "transfers_paid_is_proven" },
  { what: "a maker marked as paid at no known time", sql: set("transfers", "paid_at = null", one("transfers", "status = 'paid'")), by: "transfers_paid_is_proven" },
  { what: "a maker owed more than the customer paid", sql: set("transfers", "amount_cents = 100000000", one("transfers", "true")), by: "transfer " },
  { what: "money owed to somebody who did not do the work", sql: set("transfers", "payee_user_id = (select id from users where id <> transfers.payee_user_id limit 1)", one("transfers", "true")), by: "transfer " },
  { what: "money owed for a print nobody has made yet", sql: "insert into transfers (id, order_id, payee_user_id, amount_cents, commission_cents, provider) select gen_random_uuid(), o.id, (select user_id from makers limit 1), 1, 0, 'stripe' from orders o where o.status = 'finding_maker' limit 1", by: "transfer " },
  { what: "a lost dispute decided in a word nobody checks for", sql: "insert into disputes (id, payment_id, provider_dispute_id, status, reason, amount_cents, decision, decided_at) select gen_random_uuid(), id, 'dp_bad', 'lost', 'fraudulent', 1, 'maybe', now() from payments limit 1", by: "disputes_decision_ck" },
  { what: "a lost dispute decided at no known time", sql: "insert into disputes (id, payment_id, provider_dispute_id, status, reason, amount_cents, decision) select gen_random_uuid(), id, 'dp_bad', 'lost', 'fraudulent', 1, 'pay' from payments limit 1", by: "disputes_decision_ck" },

  /* ------------------------------------------------------ design work */
  { what: "a project on a quote from another brief", sql: copy("projects", one("projects", "stage = 'in_progress'"), "jsonb_build_object('proposal_id', (select id from proposals p where p.request_id <> t.request_id and not exists (select 1 from projects x where x.proposal_id = p.id) limit 1), 'request_id', (select id from design_requests r where not exists (select 1 from projects x where x.request_id = r.id) and not exists (select 1 from proposals p where p.request_id = r.id) limit 1))"), by: "projects_follow_the_quote" },
  { what: "a project with a negative number of changes", sql: set("projects", "revisions_used = -1", one("projects", "true")), by: "projects_revisions_ck" },
  { what: "paid design work with no due day", sql: set("projects", "due_on = null", one("projects", "stage = 'in_progress'")), by: "projects_has_due_day" },
  { what: "half of what a student says about their school", sql: set("designers", "course = 'Design', school = null, school_email = null", one("designers", "true")), by: "designers_school_ck" },

  /* ------------------------------------------------------ people */
  { what: "a second account for the same address in capitals", sql: "insert into users (id, name, email) select gen_random_uuid(), name, upper(email) from users where email <> upper(email) limit 1", by: "users_email_is_lower" },
  { what: "an average of more than five stars", sql: set("makers", "rating_sum = 600, rating_count = 100", one("makers", "true")), by: "makers_rating_ck" },
  { what: "a review moved to another maker, which leaves the first one's stars wrong", sql: set("reviews", "maker_id = (select id from makers where id <> reviews.maker_id limit 1)", one("reviews", "maker_id is not null")), by: "a review keeps" },
  { what: "a review of a print that is not made yet", sql: "insert into reviews (id, order_id, maker_id, rating, body, author_name) select gen_random_uuid(), o.id, (select id from makers limit 1), 1, '', 'x' from orders o where o.status = 'finding_maker' limit 1", by: "order " },
  { what: "six stars", sql: set("reviews", "rating = 6", one("reviews", "true")), by: "reviews_rating_ck" },
  { what: "a maker nowhere on Earth", sql: set("makers", "lat = 'NaN'", one("makers", "status = 'active'")), by: "makers_place_ck" },
  { what: "a postage price for parcels lighter than nothing", sql: set("maker_shipping_rates", "max_grams = 0", one("maker_shipping_rates", "true")), by: "maker_shipping_rates_ck" },
  { what: "a designer who charges less than nothing", sql: set("designers", "hourly_rate_cents = -1", one("designers", "true")), by: "designers_prices_ck" },

  /* ------------------------------------------------------ the library and the works behind it */
  { what: "a listing that is live since no known time", sql: set("designs", "published_at = null", one("designs", "status = 'published'")), by: "designs_live_has_date" },
  { what: "a file of half a byte", sql: "do $$ begin update files set bytes = bytes + 0.5 where id = (select id from files limit 1); if exists (select 1 from files where bytes <> round(bytes::numeric)) then return; end if; raise exception 'whole bytes only'; end $$", by: "whole bytes only" },
  { what: "a file of endless size", sql: set("files", "bytes = 'Infinity'", one("files", "true")), by: "files_bytes|out of range|invalid input" },
  { what: "a job that is running since no known time, which nobody would ever take back", sql: "insert into jobs (id, kind, payload, status) values (gen_random_uuid(), 'x', '{}', 'running')", by: "jobs_status_has_its_time" },
  { what: "a job that ended at no known time", sql: "insert into jobs (id, kind, payload, status) values (gen_random_uuid(), 'x', '{}', 'done')", by: "jobs_status_has_its_time" },
  { what: "an email that was sent at no known time", sql: "insert into emails (id, kind, to_email, subject, html, text_body, dedupe_key, status) values (gen_random_uuid(), 'x', 'a@example.test', 's', '', 't', 'bad', 'sent')", by: "emails_sent_has_date" },
  { what: "a printer that can use more room than it has", sql: "update printer_models set usable_x = build_x + 1", by: "printer_models_ck" },
  { what: "a fact checked on a day that is not one", sql: "update printer_models set verified_on = 'last week'", by: "invalid input syntax for type date" },

  /* ------------------------------------------------------ the plain ones: less than nothing, none at all, or half of it missing */
  { what: "a payment page that asks for nothing", sql: copy("checkouts", one("checkouts", "true"), "jsonb_build_object('status', 'open', 'total_cents', 0)"), by: "checkouts_total_ck" },
  { what: "a brief with a budget of nothing", sql: set("design_requests", "budget_cents = 0", one("design_requests", "true")), by: "design_requests_budget_ck" },
  { what: "a service that costs nothing", sql: "insert into designer_services (id, designer_id, title, description, pricing, price_cents, delivery_days) select gen_random_uuid(), id, 'x', 'x', 'fixed', 0, 1 from designers limit 1", by: "designer_services_ck" },
  { what: "a designer with stars and nobody who gave them", sql: set("designers", "rating_sum = 5, rating_count = 0", one("designers", "true")), by: "designers_rating_ck" },
  { what: "a file smaller than nothing", sql: set("files", "bytes = -1", one("files", "true")), by: "files_bytes_ck" },
  { what: "a resized file that does not say by how much", sql: set("files", "resized_from = id", one("files", "true")), by: "files_scale_ck" },
  { what: "a stored file nobody took the fingerprint of", sql: set("files", "sha256 = null", one("files", "status = 'stored'")), by: "files_stored_has_hash" },
  { what: "a job that may never be tried", sql: "insert into jobs (id, kind, payload, max_attempts) values (gen_random_uuid(), 'x', '{}', 0)", by: "jobs_tries_ck" },
  { what: "an ABN with letters in it", sql: set("makers", "abn = '5182475355X'", one("makers", "status = 'active'")), by: "makers_abn_ck" },
  { what: "a maker who takes work and is nowhere", sql: set("makers", "lat = null, lng = null", one("makers", "status = 'active'")), by: "makers_active_is_located" },
  { what: "a maker who charges GST without an ABN", sql: set("makers", "gst_registered = true, abn = null", one("makers", "status = 'active'")), by: "makers_gst_needs_abn" },
  { what: "a printer that runs 25 hours a day", sql: set("makers", "daily_print_hours = 25", one("makers", "status = 'active'")), by: "makers_hours_ck" },
  { what: "a maker who neither posts nor hands over", sql: set("makers", "offers_shipping = false, offers_collection = false", one("makers", "status = 'active'")), by: "makers_offers_something" },
  { what: "a maker who needs less than no time to pack", sql: set("makers", "handling_days = -1", one("makers", "status = 'active'")), by: "makers_timing_ck" },
  { what: "a maker who never works", sql: set("makers", "workdays = '{}'", one("makers", "status = 'active'")), by: "makers_workdays_ck" },
  { what: "a maker who works on the eighth day of the week", sql: set("makers", "workdays = '{7}'", one("makers", "status = 'active'")), by: "makers_workdays_ck" },
  { what: "a model in a format we cannot read", sql: "update model_analyses set format = 'exe'", by: "model_analyses_format_ck" },
  { what: "a print accepted by nobody", sql: set("orders", "status = 'accepted'", print("finding_maker")), by: "orders_in_production_has_maker" },
  { what: "an order for nothing", sql: set("orders", "total_cents = 0", print("finding_maker")), by: "orders_money_ck" },
  { what: "a parcel somebody comes to collect", sql: set("orders", "parcel_id = gen_random_uuid(), delivery = 'collect'", print("finding_maker")), by: "orders_parcel_is_posted" },
  { what: "more money back than ever came in", sql: set("payments", "refunded_cents = amount_cents + 1", one("payments", "status = 'succeeded'")), by: "payments_amount_ck" },
  { what: "plastic for nothing", sql: "update printer_materials set price_per_kg_cents = 0", by: "printer_materials_price_ck" },
  { what: "a nozzle that is not a number of millimetres wide", sql: set("printers", "nozzle_mm = 'NaN'", one("printers", "true")), by: "printers_nozzle_ck" },
  { what: "a printer that pays you to use it", sql: set("printers", "hourly_rate_cents = -1", one("printers", "true")), by: "printers_prices_ck" },
  { what: "a hand-over before the first", sql: "insert into project_deliveries (id, project_id, version, file_id) select gen_random_uuid(), p.id, 0, f.id from projects p, files f limit 1", by: "project_deliveries_version_ck" },
  { what: "a design approved at no known time", sql: set("projects", "stage = 'approved', approved_at = null", one("projects", "stage = 'in_progress'")), by: "projects_approved_ck" },
  { what: "a quote for a cent", sql: set("proposals", "price_cents = 1", one("proposals", "true")), by: "proposals_ck" },
  { what: "a price for sending it nowhere on Earth", sql: set("quotes", "dest_lat = 91, dest_lng = 0", one("quotes", "true")), by: "quotes_place_ck" },
  { what: "something priced, with no price", sql: set("quotes", "price = null", one("quotes", "status = 'priced'")), by: "quotes_priced_is_complete" },
  { what: "a price for none of them", sql: set("quotes", "quantity = 0", one("quotes", "true")), by: "quotes_quantity_ck" },
  { what: "a price from a slice that is not there", sql: set("quotes", "slice_id = null", one("quotes", "basis = 'sliced'")), by: "quotes_sliced_has_slice" },
  { what: "a refund of nothing", sql: "insert into refunds (id, order_id, payment_id, amount_cents, reason, requested_by) select gen_random_uuid(), o.id, p.id, 0, 'x', 'staff' from orders o join payments p on p.checkout_id = o.checkout_id where o.status = 'completed' limit 1", by: "refunds_amount_ck" },
  { what: "a complaint about nothing", sql: "insert into reports (id, reason) values (gen_random_uuid(), 'x')", by: "reports_one_subject" },
  { what: "something kept by nobody", sql: "insert into saved_items (id, design_id) select gen_random_uuid(), id from designs limit 1", by: "saved_one_owner" },
  { what: "nothing kept by somebody", sql: "insert into saved_items (id, visitor_id) values (gen_random_uuid(), 'x')", by: "saved_one_subject" },
  { what: "the same thing kept twice", sql: "insert into saved_items (id, visitor_id, design_id) select gen_random_uuid(), 'x', id from designs, generate_series(1, 2) where slug = 'clip'", by: "saved_once_uq" },
  { what: "a slicer profile for a nozzle that does not exist", sql: "insert into slicer_profiles (id, kind, model_id, nozzle_mm, name, slicer, slicer_version, sha256, content) select gen_random_uuid(), 'machine', id, 0, 'x', 'x', 'x', 'x', '{}' from printer_models limit 1", by: "slicer_profiles_nozzle_ck" },
  { what: "a slicer profile for plastic that does not say which", sql: "insert into slicer_profiles (id, kind, model_id, nozzle_mm, name, slicer, slicer_version, sha256, content) select gen_random_uuid(), 'filament', id, 0.4, 'x', 'x', 'x', 'x', '{}' from printer_models limit 1", by: "slicer_profiles_shape" },
  { what: "a conversation about nothing with nobody", sql: "insert into threads (id) values (gen_random_uuid())", by: "threads_shape" },
  { what: "somebody paid less than nothing", sql: set("transfers", "amount_cents = -1", one("transfers", "true")), by: "transfers_amount_ck" },
  { what: "a project handed to somebody else who had quoted, after it was paid for", sql: set("projects", "(proposal_id, designer_id) = (select id, designer_id from proposals p where p.request_id = projects.request_id and p.designer_id <> projects.designer_id)", one("projects", "stage = 'in_progress'")), by: "project " },
];
