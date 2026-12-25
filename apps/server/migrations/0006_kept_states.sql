CREATE TABLE "rms"."stock_states" (
	"warehouse_id" uuid NOT NULL,
	"before" timestamp with time zone NOT NULL,
	"earlier_versions" integer NOT NULL,
	"balances" json NOT NULL,
	"checksum" text NOT NULL,
	CONSTRAINT "stock_states_warehouse_id_before_pk" PRIMARY KEY("warehouse_id","before")
);
--> statement-breakpoint
DROP INDEX "rms"."document_versions_warehouse_id_index";--> statement-breakpoint
ALTER TABLE "rms"."stock_states" ADD CONSTRAINT "stock_states_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "rms"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_versions_warehouse_id_happened_at_index" ON "rms"."document_versions" USING btree ("warehouse_id","happened_at");--> statement-breakpoint
-- Calculated like the balances, can be made again from the documents. A state is replaced and never changed.
GRANT SELECT, INSERT, DELETE ON rms.stock_states TO rms_app;
