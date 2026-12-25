CREATE TABLE "rms"."costed_sales" (
	"row_order" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "rms"."costed_sales_row_order_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"warehouse_id" uuid,
	"shift_id" uuid NOT NULL,
	"sold_at" timestamp with time zone NOT NULL,
	"dish_code" text,
	"dish_id" uuid,
	"recipe_id" uuid,
	"problem" text,
	"quantity" numeric NOT NULL,
	"sum" numeric NOT NULL,
	"taken" json NOT NULL,
	"costs" json,
	"cost" numeric,
	CONSTRAINT "costed_sales_once" UNIQUE NULLS NOT DISTINCT("shift_id","sold_at","dish_code")
);
--> statement-breakpoint
CREATE TABLE "rms"."dish_matches" (
	"till_dish_code" text PRIMARY KEY NOT NULL,
	"dish_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rms"."dish_prices" (
	"dish_id" uuid NOT NULL,
	"valid_from" date NOT NULL,
	"price" numeric NOT NULL,
	CONSTRAINT "dish_prices_dish_id_valid_from_pk" PRIMARY KEY("dish_id","valid_from"),
	CONSTRAINT "dish_prices_price" CHECK ("rms"."dish_prices"."price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "rms"."dishes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" text NOT NULL,
	"brand_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rms"."points_of_sale" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"warehouse_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rms"."shift_costs" (
	"shift_id" uuid PRIMARY KEY NOT NULL,
	"shift_version_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"is_outdated" boolean DEFAULT false NOT NULL,
	"cost" numeric,
	"revenue_without_cost" numeric NOT NULL
);
--> statement-breakpoint
ALTER TABLE "rms"."audit_log" DROP CONSTRAINT "audit_log_document";--> statement-breakpoint
ALTER TABLE "rms"."audit_log" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "rms"."recipes" ALTER COLUMN "preparation_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "rms"."recipes" ADD COLUMN "dish_id" uuid;--> statement-breakpoint
ALTER TABLE "rms"."sale_lines" ADD COLUMN "sold_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "rms"."shift_versions" ADD COLUMN "point_of_sale_id" uuid;--> statement-breakpoint
ALTER TABLE "rms"."shift_versions" ADD COLUMN "revision" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "rms"."stock_balances" ADD COLUMN "last_quantity" numeric;--> statement-breakpoint
ALTER TABLE "rms"."stock_balances" ADD COLUMN "last_cost" numeric;--> statement-breakpoint
ALTER TABLE "rms"."stock_balances" ADD COLUMN "price_of_nothing" numeric;--> statement-breakpoint
ALTER TABLE "rms"."stock_states" ADD COLUMN "earlier_sales" text DEFAULT '0 0' NOT NULL;--> statement-breakpoint
ALTER TABLE "rms"."till_exchange" ADD COLUMN "asks_again_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "rms"."costed_sales" ADD CONSTRAINT "costed_sales_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "rms"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."costed_sales" ADD CONSTRAINT "costed_sales_shift_id_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "rms"."shifts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."costed_sales" ADD CONSTRAINT "costed_sales_dish_id_dishes_id_fk" FOREIGN KEY ("dish_id") REFERENCES "rms"."dishes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."costed_sales" ADD CONSTRAINT "costed_sales_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "rms"."recipes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."dish_matches" ADD CONSTRAINT "dish_matches_dish_id_dishes_id_fk" FOREIGN KEY ("dish_id") REFERENCES "rms"."dishes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."dish_prices" ADD CONSTRAINT "dish_prices_dish_id_dishes_id_fk" FOREIGN KEY ("dish_id") REFERENCES "rms"."dishes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."dishes" ADD CONSTRAINT "dishes_brand_id_brands_id_fk" FOREIGN KEY ("brand_id") REFERENCES "rms"."brands"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."points_of_sale" ADD CONSTRAINT "points_of_sale_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "rms"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."shift_costs" ADD CONSTRAINT "shift_costs_shift_id_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "rms"."shifts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."shift_costs" ADD CONSTRAINT "shift_costs_shift_version_id_shift_versions_id_fk" FOREIGN KEY ("shift_version_id") REFERENCES "rms"."shift_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "costed_sales_warehouse_id_sold_at_row_order_index" ON "rms"."costed_sales" USING btree ("warehouse_id","sold_at","row_order");--> statement-breakpoint
CREATE INDEX "costed_sales_dish_id_index" ON "rms"."costed_sales" USING btree ("dish_id");--> statement-breakpoint
ALTER TABLE "rms"."recipes" ADD CONSTRAINT "recipes_dish_id_dishes_id_fk" FOREIGN KEY ("dish_id") REFERENCES "rms"."dishes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recipes_dish_id_index" ON "rms"."recipes" USING btree ("dish_id");--> statement-breakpoint
ALTER TABLE "rms"."audit_log" ADD CONSTRAINT "audit_log_user" CHECK ("rms"."audit_log"."user_id" is not null or "rms"."audit_log"."action" = 'shift_corrected');--> statement-breakpoint
ALTER TABLE "rms"."audit_log" ADD CONSTRAINT "audit_log_document" CHECK (("rms"."audit_log"."action" in ('recipe_recorded', 'shift_corrected')) = ("rms"."audit_log"."document_id" is null));--> statement-breakpoint
ALTER TABLE "rms"."recipes" ADD CONSTRAINT "recipes_of_one" CHECK (num_nonnulls("rms"."recipes"."preparation_id", "rms"."recipes"."dish_id") = 1);--> statement-breakpoint
-- Changed only by commands of a developer: there are no pages for them yet.
GRANT SELECT ON rms.dishes, rms.dish_prices, rms.points_of_sale, rms.dish_matches TO rms_app;
--> statement-breakpoint
-- Calculated, can be made again from the shifts, the recipes and the documents.
GRANT SELECT, INSERT, UPDATE, DELETE ON rms.costed_sales, rms.shift_costs TO rms_app;
--> statement-breakpoint
-- The shifts that are here already know neither their point of sale nor when anything was sold. The till is asked again.
UPDATE rms.till_exchange SET asks_again_since = (SELECT min(opened_at) FROM rms.shift_versions);
