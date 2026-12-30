CREATE TABLE "rms"."price_rise_review_lines" (
	"review_id" uuid NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"stock_item_id" uuid NOT NULL,
	"receipt_id" uuid NOT NULL,
	"price" numeric NOT NULL,
	CONSTRAINT "price_rise_review_lines_review_id_warehouse_id_stock_item_id_pk" PRIMARY KEY("review_id","warehouse_id","stock_item_id")
);
--> statement-breakpoint
CREATE TABLE "rms"."price_rise_reviews" (
	"id" uuid PRIMARY KEY NOT NULL,
	"author_id" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "rms"."audit_log" DROP CONSTRAINT "audit_log_document";--> statement-breakpoint
ALTER TABLE "rms"."price_rise_review_lines" ADD CONSTRAINT "price_rise_review_lines_review_id_price_rise_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "rms"."price_rise_reviews"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."price_rise_review_lines" ADD CONSTRAINT "price_rise_review_lines_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "rms"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."price_rise_review_lines" ADD CONSTRAINT "price_rise_review_lines_stock_item_id_stock_items_id_fk" FOREIGN KEY ("stock_item_id") REFERENCES "rms"."stock_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."price_rise_review_lines" ADD CONSTRAINT "price_rise_review_lines_receipt_id_documents_id_fk" FOREIGN KEY ("receipt_id") REFERENCES "rms"."documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."price_rise_reviews" ADD CONSTRAINT "price_rise_reviews_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "rms"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "price_rise_review_lines_receipt_id_stock_item_id_index" ON "rms"."price_rise_review_lines" USING btree ("receipt_id","stock_item_id");--> statement-breakpoint
ALTER TABLE "rms"."audit_log" ADD CONSTRAINT "audit_log_document" CHECK (("rms"."audit_log"."action" in ('recipe_recorded', 'shift_corrected', 'agreed_price_recorded', 'purchase_order_recorded', 'food_cost_target_recorded', 'shortage_reviewed', 'price_rise_reviewed')) = ("rms"."audit_log"."document_id" is null));--> statement-breakpoint
-- Only added to: nobody takes a review back. After it the next price is compared with the reviewed one.
GRANT SELECT, INSERT ON rms.price_rise_reviews, rms.price_rise_review_lines TO rms_app;
