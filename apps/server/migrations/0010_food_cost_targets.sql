CREATE TABLE "rms"."food_cost_targets" (
	"id" uuid PRIMARY KEY NOT NULL,
	"venue_id" uuid NOT NULL,
	"percent" numeric NOT NULL,
	"valid_from" date NOT NULL,
	"author_id" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"recording_order" bigint GENERATED ALWAYS AS IDENTITY (sequence name "rms"."food_cost_targets_recording_order_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	CONSTRAINT "food_cost_targets_recording_order" UNIQUE("recording_order"),
	CONSTRAINT "food_cost_targets_percent" CHECK ("rms"."food_cost_targets"."percent" > 0 and "rms"."food_cost_targets"."percent" <= 100 and "rms"."food_cost_targets"."percent" = round("rms"."food_cost_targets"."percent", 1))
);
--> statement-breakpoint
ALTER TABLE "rms"."audit_log" DROP CONSTRAINT "audit_log_document";--> statement-breakpoint
ALTER TABLE "rms"."food_cost_targets" ADD CONSTRAINT "food_cost_targets_venue_id_venues_id_fk" FOREIGN KEY ("venue_id") REFERENCES "rms"."venues"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."food_cost_targets" ADD CONSTRAINT "food_cost_targets_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "rms"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "food_cost_targets_venue_id_index" ON "rms"."food_cost_targets" USING btree ("venue_id");--> statement-breakpoint
CREATE INDEX "shift_versions_accounting_day_index" ON "rms"."shift_versions" USING btree ("accounting_day");--> statement-breakpoint
ALTER TABLE "rms"."audit_log" ADD CONSTRAINT "audit_log_document" CHECK (("rms"."audit_log"."action" in ('recipe_recorded', 'shift_corrected', 'agreed_price_recorded', 'purchase_order_recorded', 'food_cost_target_recorded')) = ("rms"."audit_log"."document_id" is null));--> statement-breakpoint
-- Only added to: a target is replaced by a later one, and earlier days keep the one that they had.
GRANT SELECT, INSERT ON rms.food_cost_targets TO rms_app;
