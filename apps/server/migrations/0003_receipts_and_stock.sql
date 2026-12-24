CREATE TABLE "rms"."audit_log" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"entry_order" bigint GENERATED ALWAYS AS IDENTITY (sequence name "rms"."audit_log_entry_order_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"user_id" uuid NOT NULL,
	"action" text NOT NULL,
	"document_id" uuid NOT NULL,
	"content" jsonb NOT NULL,
	CONSTRAINT "audit_log_entry_order" UNIQUE("entry_order")
);
--> statement-breakpoint
CREATE TABLE "rms"."document_lines" (
	"document_version_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"stock_item_id" uuid NOT NULL,
	"quantity" numeric NOT NULL,
	"price" numeric NOT NULL,
	CONSTRAINT "document_lines_document_version_id_line_number_pk" PRIMARY KEY("document_version_id","line_number"),
	CONSTRAINT "document_lines_not_negative" CHECK ("rms"."document_lines"."quantity" >= 0 and "rms"."document_lines"."price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "rms"."document_versions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"document_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"happened_at" timestamp with time zone NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"author_id" uuid NOT NULL,
	"answered_stock" jsonb NOT NULL,
	CONSTRAINT "document_versions_document_id_version" UNIQUE("document_id","version")
);
--> statement-breakpoint
CREATE TABLE "rms"."documents" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"recording_order" bigint GENERATED ALWAYS AS IDENTITY (sequence name "rms"."documents_recording_order_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	CONSTRAINT "documents_recording_order" UNIQUE("recording_order"),
	CONSTRAINT "documents_kind" CHECK ("rms"."documents"."kind" in ('goods_receipt', 'stocktake'))
);
--> statement-breakpoint
CREATE TABLE "rms"."stock_balances" (
	"warehouse_id" uuid NOT NULL,
	"stock_item_id" uuid NOT NULL,
	"quantity" numeric NOT NULL,
	"cost" numeric NOT NULL,
	CONSTRAINT "stock_balances_warehouse_id_stock_item_id_pk" PRIMARY KEY("warehouse_id","stock_item_id")
);
--> statement-breakpoint
CREATE TABLE "rms"."stock_items" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" text NOT NULL,
	"unit" text NOT NULL,
	CONSTRAINT "stock_items_unit" CHECK ("rms"."stock_items"."unit" in ('kg', 'l', 'piece'))
);
--> statement-breakpoint
CREATE TABLE "rms"."users" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" text NOT NULL,
	"position" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "rms"."audit_log" ADD CONSTRAINT "audit_log_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "rms"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."audit_log" ADD CONSTRAINT "audit_log_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "rms"."documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."document_lines" ADD CONSTRAINT "document_lines_document_version_id_document_versions_id_fk" FOREIGN KEY ("document_version_id") REFERENCES "rms"."document_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."document_lines" ADD CONSTRAINT "document_lines_stock_item_id_stock_items_id_fk" FOREIGN KEY ("stock_item_id") REFERENCES "rms"."stock_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."document_versions" ADD CONSTRAINT "document_versions_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "rms"."documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."document_versions" ADD CONSTRAINT "document_versions_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "rms"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."document_versions" ADD CONSTRAINT "document_versions_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "rms"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."stock_balances" ADD CONSTRAINT "stock_balances_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "rms"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."stock_balances" ADD CONSTRAINT "stock_balances_stock_item_id_stock_items_id_fk" FOREIGN KEY ("stock_item_id") REFERENCES "rms"."stock_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_lines_stock_item_id_index" ON "rms"."document_lines" USING btree ("stock_item_id");--> statement-breakpoint
CREATE INDEX "document_versions_warehouse_id_index" ON "rms"."document_versions" USING btree ("warehouse_id");