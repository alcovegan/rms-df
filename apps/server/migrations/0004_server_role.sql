-- The server works under a role of its own. It owns nothing here except the queue, so PostgreSQL itself keeps it from
-- rewriting documents and the audit log. The password is not here: `applyMigrations` sets it from the settings.
-- Roles belong to the whole PostgreSQL and not to one database, so there may be one already.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'rms_app') THEN
    CREATE ROLE rms_app LOGIN;
  END IF;
END $$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA rms TO rms_app;
--> statement-breakpoint
-- Changed only by commands of a developer.
GRANT SELECT ON rms.legal_entities, rms.brands, rms.venues, rms.venue_brands, rms.warehouses, rms.users, rms.stock_items TO rms_app;
--> statement-breakpoint
-- Only added to. Not even one column may be updated here.
GRANT SELECT, INSERT ON rms.documents, rms.document_versions, rms.document_lines, rms.audit_log TO rms_app;
--> statement-breakpoint
-- Calculated, can be made again from the documents.
GRANT SELECT, INSERT, UPDATE, DELETE ON rms.stock_balances TO rms_app;
--> statement-breakpoint
-- Exchange with the till: the version of an open shift grows, a closed one gets a new version.
GRANT SELECT, INSERT ON rms.shifts TO rms_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON rms.shift_versions, rms.till_exchange TO rms_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON rms.sale_lines TO rms_app;
--> statement-breakpoint
-- The queue creates and updates its tables itself, so it has to own them, also those that are older than the role.
DO $$
DECLARE
  command text;
BEGIN
  CREATE SCHEMA IF NOT EXISTS pgboss;
  ALTER SCHEMA pgboss OWNER TO rms_app;
  FOR command IN
    SELECT format('ALTER TABLE pgboss.%I OWNER TO rms_app', relname) FROM pg_class
      WHERE relnamespace = 'pgboss'::regnamespace AND relkind IN ('r', 'p', 'v', 'm')
    UNION ALL
    -- A sequence of a column follows its table.
    SELECT format('ALTER SEQUENCE pgboss.%I OWNER TO rms_app', relname) FROM pg_class
      WHERE relnamespace = 'pgboss'::regnamespace AND relkind = 'S'
        AND NOT EXISTS (
          SELECT FROM pg_depend
          WHERE classid = 'pg_class'::regclass AND objid = pg_class.oid AND refobjsubid > 0 AND deptype IN ('a', 'i')
        )
    UNION ALL
    SELECT format('ALTER ROUTINE %s OWNER TO rms_app', oid::regprocedure) FROM pg_proc
      WHERE pronamespace = 'pgboss'::regnamespace
    UNION ALL
    -- A type of a table follows it.
    SELECT format('ALTER TYPE pgboss.%I OWNER TO rms_app', typname) FROM pg_type
      WHERE typnamespace = 'pgboss'::regnamespace AND typtype IN ('e', 'd')
  LOOP
    EXECUTE command;
  END LOOP;
END $$;
