CREATE TABLE "rms"."shortage_review_lines" (
	"review_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"shortage_number" integer DEFAULT 1 NOT NULL,
	"quantity_difference" numeric NOT NULL,
	CONSTRAINT "shortage_review_lines_review_id_document_id_line_number_pk" PRIMARY KEY("review_id","document_id","line_number")
);
--> statement-breakpoint
CREATE TABLE "rms"."shortage_reviews" (
	"id" uuid PRIMARY KEY NOT NULL,
	"author_id" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"recording_order" bigint GENERATED ALWAYS AS IDENTITY (sequence name "rms"."shortage_reviews_recording_order_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	CONSTRAINT "shortage_reviews_recording_order" UNIQUE("recording_order")
);
--> statement-breakpoint
ALTER TABLE "rms"."audit_log" DROP CONSTRAINT "audit_log_document";--> statement-breakpoint
ALTER TABLE "rms"."shortage_review_lines" ADD CONSTRAINT "shortage_review_lines_review_id_shortage_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "rms"."shortage_reviews"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."shortage_review_lines" ADD CONSTRAINT "shortage_review_lines_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "rms"."documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."shortage_reviews" ADD CONSTRAINT "shortage_reviews_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "rms"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shortage_review_lines_document_id_line_number_index" ON "rms"."shortage_review_lines" USING btree ("document_id","line_number");--> statement-breakpoint
ALTER TABLE "rms"."audit_log" ADD CONSTRAINT "audit_log_document" CHECK (("rms"."audit_log"."action" in ('recipe_recorded', 'shift_corrected', 'agreed_price_recorded', 'purchase_order_recorded', 'food_cost_target_recorded', 'shortage_reviewed')) = ("rms"."audit_log"."document_id" is null));--> statement-breakpoint
-- Only added to: nobody takes a review back. What is open again gets another one.
GRANT SELECT, INSERT ON rms.shortage_reviews, rms.shortage_review_lines TO rms_app;
