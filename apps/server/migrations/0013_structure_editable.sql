CREATE TABLE "rms"."cities" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "rms"."audit_log" DROP CONSTRAINT "audit_log_document";--> statement-breakpoint
-- Every different city becomes an entry, written as most of its venues have it.
INSERT INTO rms.cities (name)
  SELECT mode() WITHIN GROUP (ORDER BY btrim(regexp_replace(city, '\s+', ' ', 'g'))) FROM rms.venues
  GROUP BY replace(lower(btrim(regexp_replace(city, '\s+', ' ', 'g'))), 'ё', 'е');--> statement-breakpoint
ALTER TABLE "rms"."venues" ADD COLUMN "city_id" uuid;--> statement-breakpoint
UPDATE rms.venues SET city_id = cities.id FROM rms.cities
  WHERE replace(lower(btrim(regexp_replace(cities.name, '\s+', ' ', 'g'))), 'ё', 'е') = replace(lower(btrim(regexp_replace(venues.city, '\s+', ' ', 'g'))), 'ё', 'е');--> statement-breakpoint
ALTER TABLE "rms"."venues" ALTER COLUMN "city_id" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "cities_same_name" ON "rms"."cities" USING btree (replace(lower(btrim(regexp_replace("name", '\s+', ' ', 'g'))), 'ё', 'е'));--> statement-breakpoint
ALTER TABLE "rms"."venues" ADD CONSTRAINT "venues_city_id_cities_id_fk" FOREIGN KEY ("city_id") REFERENCES "rms"."cities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "brands_same_name" ON "rms"."brands" USING btree (replace(lower(btrim(regexp_replace("name", '\s+', ' ', 'g'))), 'ё', 'е'));--> statement-breakpoint
CREATE UNIQUE INDEX "legal_entities_same_name" ON "rms"."legal_entities" USING btree (replace(lower(btrim(regexp_replace("name", '\s+', ' ', 'g'))), 'ё', 'е'));--> statement-breakpoint
ALTER TABLE "rms"."venues" DROP COLUMN "city";--> statement-breakpoint
ALTER TABLE "rms"."audit_log" ADD CONSTRAINT "audit_log_document" CHECK (("rms"."audit_log"."action" in ('recipe_recorded', 'shift_corrected', 'agreed_price_recorded', 'purchase_order_recorded', 'food_cost_target_recorded', 'shortage_reviewed', 'price_rise_reviewed', 'structure_added', 'structure_changed')) = ("rms"."audit_log"."document_id" is null));--> statement-breakpoint
-- The structure is added to and corrected. Nothing is ever deleted, and what a warehouse belongs to does not change.
GRANT SELECT, INSERT ON rms.cities TO rms_app;--> statement-breakpoint
GRANT INSERT ON rms.legal_entities, rms.brands, rms.venues, rms.venue_brands, rms.warehouses TO rms_app;--> statement-breakpoint
GRANT UPDATE (name) ON rms.cities, rms.legal_entities, rms.warehouses TO rms_app;--> statement-breakpoint
GRANT UPDATE (name, umbrella_brand_id) ON rms.brands TO rms_app;--> statement-breakpoint
GRANT UPDATE (name, address, city_id) ON rms.venues TO rms_app;
