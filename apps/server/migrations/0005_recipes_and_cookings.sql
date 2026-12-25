CREATE TABLE "rms"."cookings" (
	"document_version_id" uuid PRIMARY KEY NOT NULL,
	"preparation_id" uuid NOT NULL,
	"quantity" numeric NOT NULL,
	"recipe_id" uuid NOT NULL,
	"answered_cost" numeric NOT NULL,
	CONSTRAINT "cookings_quantity" CHECK ("rms"."cookings"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "rms"."recipe_ingredients" (
	"recipe_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"stock_item_id" uuid NOT NULL,
	"quantity" numeric NOT NULL,
	CONSTRAINT "recipe_ingredients_recipe_id_line_number_pk" PRIMARY KEY("recipe_id","line_number"),
	CONSTRAINT "recipe_ingredients_once" UNIQUE("recipe_id","stock_item_id"),
	CONSTRAINT "recipe_ingredients_quantity" CHECK ("rms"."recipe_ingredients"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "rms"."recipes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"preparation_id" uuid NOT NULL,
	"valid_from" date NOT NULL,
	"output" numeric NOT NULL,
	"author_id" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"recording_order" bigint GENERATED ALWAYS AS IDENTITY (sequence name "rms"."recipes_recording_order_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	CONSTRAINT "recipes_recording_order" UNIQUE("recording_order"),
	CONSTRAINT "recipes_output" CHECK ("rms"."recipes"."output" > 0)
);
--> statement-breakpoint
ALTER TABLE "rms"."documents" DROP CONSTRAINT "documents_kind";--> statement-breakpoint
ALTER TABLE "rms"."audit_log" ALTER COLUMN "document_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "rms"."document_lines" ALTER COLUMN "price" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "rms"."stock_items" ADD COLUMN "kind" text DEFAULT 'goods' NOT NULL;--> statement-breakpoint
ALTER TABLE "rms"."cookings" ADD CONSTRAINT "cookings_document_version_id_document_versions_id_fk" FOREIGN KEY ("document_version_id") REFERENCES "rms"."document_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."cookings" ADD CONSTRAINT "cookings_preparation_id_stock_items_id_fk" FOREIGN KEY ("preparation_id") REFERENCES "rms"."stock_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."cookings" ADD CONSTRAINT "cookings_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "rms"."recipes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "rms"."recipes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."recipe_ingredients" ADD CONSTRAINT "recipe_ingredients_stock_item_id_stock_items_id_fk" FOREIGN KEY ("stock_item_id") REFERENCES "rms"."stock_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."recipes" ADD CONSTRAINT "recipes_preparation_id_stock_items_id_fk" FOREIGN KEY ("preparation_id") REFERENCES "rms"."stock_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."recipes" ADD CONSTRAINT "recipes_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "rms"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recipes_preparation_id_index" ON "rms"."recipes" USING btree ("preparation_id");--> statement-breakpoint
ALTER TABLE "rms"."audit_log" ADD CONSTRAINT "audit_log_document" CHECK (("rms"."audit_log"."action" = 'recipe_recorded') = ("rms"."audit_log"."document_id" is null));--> statement-breakpoint
ALTER TABLE "rms"."documents" ADD CONSTRAINT "documents_kind" CHECK ("rms"."documents"."kind" in ('goods_receipt', 'stocktake', 'cooking'));--> statement-breakpoint
ALTER TABLE "rms"."stock_items" ADD CONSTRAINT "stock_items_kind" CHECK ("rms"."stock_items"."kind" in ('goods', 'preparation'));--> statement-breakpoint
-- Only added to, like the documents: a recipe is replaced by a newer one, and a cooking keeps what it has taken.
GRANT SELECT, INSERT ON rms.recipes, rms.recipe_ingredients, rms.cookings TO rms_app;
