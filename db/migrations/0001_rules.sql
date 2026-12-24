-- Great-circle distance in kilometres.
CREATE FUNCTION distance_km(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
RETURNS double precision LANGUAGE sql IMMUTABLE PARALLEL SAFE RETURN
  6371.0088 * 2 * asin(least(1, sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  )));
--> statement-breakpoint
-- History is evidence. Rows can be added, never edited or removed one by one.
CREATE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END $$;
--> statement-breakpoint
CREATE TRIGGER order_events_append_only BEFORE UPDATE OR DELETE ON order_events
  FOR EACH ROW WHEN (pg_trigger_depth() = 0) EXECUTE FUNCTION refuse_change();
--> statement-breakpoint
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW WHEN (pg_trigger_depth() = 0) EXECUTE FUNCTION refuse_change();
--> statement-breakpoint
-- Star ratings are always the sum of published reviews, whoever changes them.
CREATE FUNCTION refresh_rating() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r reviews%ROWTYPE;
BEGIN
  r := COALESCE(NEW, OLD);
  IF r.maker_id IS NOT NULL THEN
    UPDATE makers SET (rating_sum, rating_count) =
      (SELECT COALESCE(sum(rating), 0), count(*) FROM reviews WHERE maker_id = r.maker_id AND status = 'published')
      WHERE id = r.maker_id;
  END IF;
  IF r.designer_id IS NOT NULL THEN
    UPDATE designers SET (rating_sum, rating_count) =
      (SELECT COALESCE(sum(rating), 0), count(*) FROM reviews WHERE designer_id = r.designer_id AND status = 'published')
      WHERE id = r.designer_id;
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER reviews_refresh_rating AFTER INSERT OR UPDATE OR DELETE ON reviews
  FOR EACH ROW EXECUTE FUNCTION refresh_rating();
--> statement-breakpoint
-- A review is only possible once its own order is finished, and only about who fulfilled it.
CREATE FUNCTION review_must_be_earned() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o orders%ROWTYPE;
BEGIN
  SELECT * INTO o FROM orders WHERE id = NEW.order_id;
  IF o.status NOT IN ('delivered', 'completed') THEN
    RAISE EXCEPTION 'order % is not finished', o.code USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.maker_id IS DISTINCT FROM o.maker_id OR NEW.designer_id IS DISTINCT FROM o.designer_id THEN
    RAISE EXCEPTION 'review subject did not fulfil order %', o.code USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER reviews_must_be_earned BEFORE INSERT ON reviews
  FOR EACH ROW EXECUTE FUNCTION review_must_be_earned();
