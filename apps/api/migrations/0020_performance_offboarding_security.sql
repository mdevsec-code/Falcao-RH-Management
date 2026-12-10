-- Avaliações de desempenho e checklist de desligamento (ADR-0004): mesmo modelo de 0001 e 0018.

GRANT SELECT, INSERT, UPDATE, DELETE ON performance_reviews, offboarding_items TO falcao_app;
--> statement-breakpoint

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['performance_reviews', 'offboarding_items']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I TO falcao_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id())',
      t
    );
  END LOOP;
END
$$;
--> statement-breakpoint

ALTER TABLE performance_reviews
  ADD CONSTRAINT performance_reviews_employee_same_tenant_fk FOREIGN KEY (tenant_id, employee_id)
    REFERENCES employees (tenant_id, id) ON DELETE CASCADE,
  ADD CONSTRAINT performance_reviews_period_valid CHECK (period_end >= period_start);
--> statement-breakpoint
ALTER TABLE offboarding_items
  ADD CONSTRAINT offboarding_items_employee_same_tenant_fk FOREIGN KEY (tenant_id, employee_id)
    REFERENCES employees (tenant_id, id) ON DELETE CASCADE;
--> statement-breakpoint

CREATE TRIGGER performance_reviews_updated_at BEFORE UPDATE ON performance_reviews
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint
CREATE TRIGGER offboarding_items_updated_at BEFORE UPDATE ON offboarding_items
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
--> statement-breakpoint

-- Avaliação finalizada é o histórico assinado: não muda nem some.
-- A exclusão em cascata (empresa ou ficha removida) passa: pg_trigger_depth() > 1.
CREATE FUNCTION forbid_finalized_review_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'finalized' AND NOT (TG_OP = 'DELETE' AND pg_trigger_depth() > 1) THEN
    RAISE EXCEPTION 'avaliação finalizada é imutável (%)', TG_OP USING ERRCODE = 'check_violation';
  END IF;
  RETURN coalesce(NEW, OLD);
END
$$;
--> statement-breakpoint
CREATE TRIGGER performance_reviews_lock BEFORE UPDATE OR DELETE ON performance_reviews
  FOR EACH ROW EXECUTE FUNCTION forbid_finalized_review_change();
