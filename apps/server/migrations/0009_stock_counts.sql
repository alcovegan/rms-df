CREATE TABLE "rms"."stock_count_differences" (
	"document_id" uuid NOT NULL,
	"line_number" integer NOT NULL,
	"book_quantity" numeric NOT NULL,
	"quantity_difference" numeric NOT NULL,
	"cost_difference" numeric NOT NULL,
	CONSTRAINT "stock_count_differences_document_id_line_number_pk" PRIMARY KEY("document_id","line_number")
);
--> statement-breakpoint
ALTER TABLE "rms"."documents" DROP CONSTRAINT "documents_kind";--> statement-breakpoint
ALTER TABLE "rms"."stock_count_differences" ADD CONSTRAINT "stock_count_differences_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "rms"."documents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."documents" ADD CONSTRAINT "documents_kind" CHECK ("rms"."documents"."kind" in ('goods_receipt', 'stocktake', 'cooking', 'stock_count'));--> statement-breakpoint
-- Calculated, can be made again from the documents and the sales.
GRANT SELECT, INSERT, UPDATE, DELETE ON rms.stock_count_differences TO rms_app;
