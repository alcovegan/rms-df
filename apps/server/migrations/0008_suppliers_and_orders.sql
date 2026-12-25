CREATE TABLE "rms"."agreed_prices" (
	"id" uuid PRIMARY KEY NOT NULL,
	"supplier_id" uuid NOT NULL,
	"stock_item_id" uuid NOT NULL,
	"price" numeric NOT NULL,
	"valid_from" date NOT NULL,
	"valid_to" date,
	"author_id" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"recording_order" bigint GENERATED ALWAYS AS IDENTITY (sequence name "rms"."agreed_prices_recording_order_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	CONSTRAINT "agreed_prices_recording_order" UNIQUE("recording_order"),
	CONSTRAINT "agreed_prices_price" CHECK ("rms"."agreed_prices"."price" > 0),
	CONSTRAINT "agreed_prices_term" CHECK ("rms"."agreed_prices"."valid_to" >= "rms"."agreed_prices"."valid_from")
);
--> statement-breakpoint
CREATE TABLE "rms"."purchase_order_lines" (
	"purchase_order_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"stock_item_id" uuid NOT NULL,
	"quantity" numeric NOT NULL,
	"agreed_price_id" uuid NOT NULL,
	"agreed_price" numeric NOT NULL,
	CONSTRAINT "purchase_order_lines_purchase_order_id_line_number_pk" PRIMARY KEY("purchase_order_id","line_number"),
	CONSTRAINT "purchase_order_lines_once" UNIQUE("purchase_order_id","stock_item_id"),
	CONSTRAINT "purchase_order_lines_positive" CHECK ("rms"."purchase_order_lines"."quantity" > 0 and "rms"."purchase_order_lines"."agreed_price" > 0)
);
--> statement-breakpoint
CREATE TABLE "rms"."purchase_orders" (
	"id" uuid PRIMARY KEY NOT NULL,
	"supplier_id" uuid NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"recording_order" bigint GENERATED ALWAYS AS IDENTITY (sequence name "rms"."purchase_orders_recording_order_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	CONSTRAINT "purchase_orders_recording_order" UNIQUE("recording_order")
);
--> statement-breakpoint
CREATE TABLE "rms"."suppliers" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "rms"."audit_log" DROP CONSTRAINT "audit_log_document";--> statement-breakpoint
ALTER TABLE "rms"."document_versions" ADD COLUMN "purchase_order_id" uuid;--> statement-breakpoint
ALTER TABLE "rms"."document_versions" ADD COLUMN "is_off_agreement" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "rms"."agreed_prices" ADD CONSTRAINT "agreed_prices_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "rms"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."agreed_prices" ADD CONSTRAINT "agreed_prices_stock_item_id_stock_items_id_fk" FOREIGN KEY ("stock_item_id") REFERENCES "rms"."stock_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."agreed_prices" ADD CONSTRAINT "agreed_prices_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "rms"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_purchase_order_id_purchase_orders_id_fk" FOREIGN KEY ("purchase_order_id") REFERENCES "rms"."purchase_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_stock_item_id_stock_items_id_fk" FOREIGN KEY ("stock_item_id") REFERENCES "rms"."stock_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_agreed_price_id_agreed_prices_id_fk" FOREIGN KEY ("agreed_price_id") REFERENCES "rms"."agreed_prices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."purchase_orders" ADD CONSTRAINT "purchase_orders_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "rms"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."purchase_orders" ADD CONSTRAINT "purchase_orders_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "rms"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."purchase_orders" ADD CONSTRAINT "purchase_orders_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "rms"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agreed_prices_supplier_id_stock_item_id_index" ON "rms"."agreed_prices" USING btree ("supplier_id","stock_item_id");--> statement-breakpoint
ALTER TABLE "rms"."document_versions" ADD CONSTRAINT "document_versions_purchase_order_id_purchase_orders_id_fk" FOREIGN KEY ("purchase_order_id") REFERENCES "rms"."purchase_orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_versions_of_order" ON "rms"."document_versions" USING btree ("purchase_order_id","recorded_at") WHERE "rms"."document_versions"."purchase_order_id" is not null;--> statement-breakpoint
CREATE INDEX "document_versions_last_of_orders" ON "rms"."document_versions" USING btree ("recorded_at") WHERE "rms"."document_versions"."purchase_order_id" is not null and "rms"."document_versions"."version" = 1;--> statement-breakpoint
CREATE INDEX "document_versions_last_off_agreement" ON "rms"."document_versions" USING btree ("recorded_at") WHERE "rms"."document_versions"."is_off_agreement" and "rms"."document_versions"."version" = 1;--> statement-breakpoint
ALTER TABLE "rms"."audit_log" ADD CONSTRAINT "audit_log_document" CHECK (("rms"."audit_log"."action" in ('recipe_recorded', 'shift_corrected', 'agreed_price_recorded', 'purchase_order_recorded')) = ("rms"."audit_log"."document_id" is null));--> statement-breakpoint
ALTER TABLE "rms"."document_versions" ADD CONSTRAINT "document_versions_purchase" CHECK (not ("rms"."document_versions"."is_off_agreement" and "rms"."document_versions"."purchase_order_id" is not null));--> statement-breakpoint
-- Changed only by commands of a developer: there is no page for them yet.
GRANT SELECT ON rms.suppliers TO rms_app;
--> statement-breakpoint
-- Only added to: a price is replaced by a later one, and an order keeps the price at which it was made.
GRANT SELECT, INSERT ON rms.agreed_prices, rms.purchase_orders, rms.purchase_order_lines TO rms_app;
