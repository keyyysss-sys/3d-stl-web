-- The staff log stays as it was written, with one exception. When an account is closed, the address in it is replaced.
DROP TRIGGER audit_log_append_only ON audit_log;
--> statement-breakpoint
CREATE TRIGGER audit_log_keep BEFORE DELETE ON audit_log
  FOR EACH ROW WHEN (pg_trigger_depth() = 0) EXECUTE FUNCTION refuse_change();
--> statement-breakpoint
CREATE TRIGGER audit_log_append_only BEFORE UPDATE ON audit_log
  FOR EACH ROW WHEN (
    pg_trigger_depth() = 0 AND NOT (
      NEW.target = 'Closed account'
      AND (NEW.id, NEW.actor_user_id, NEW.action, NEW.detail, NEW.created_at) IS NOT DISTINCT FROM (OLD.id, OLD.actor_user_id, OLD.action, OLD.detail, OLD.created_at)
    )
  ) EXECUTE FUNCTION refuse_change();
