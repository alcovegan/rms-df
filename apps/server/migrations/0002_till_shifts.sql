CREATE TABLE "rms"."sale_lines" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"shift_version_id" uuid NOT NULL,
	"receipt_number" integer,
	"dish_code" text,
	"dish_name" text,
	"quantity" numeric NOT NULL,
	"sum" numeric NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rms"."shift_versions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"shift_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"loaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"number" integer NOT NULL,
	"accounting_day" date,
	"opened_at" timestamp with time zone NOT NULL,
	"closed_at" timestamp with time zone,
	"receipt_count" integer NOT NULL,
	"total" numeric NOT NULL,
	CONSTRAINT "shift_versions_shift_id_version" UNIQUE("shift_id","version"),
	CONSTRAINT "shift_versions_receipt_count" CHECK ("rms"."shift_versions"."receipt_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "rms"."shifts" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"till_shift_id" text NOT NULL,
	CONSTRAINT "shifts_till_shift_id" UNIQUE("till_shift_id")
);
--> statement-breakpoint
CREATE TABLE "rms"."till_exchange" (
	"is_only_row" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"visitor_id" uuid DEFAULT uuidv4() NOT NULL,
	"last_success_at" timestamp with time zone,
	CONSTRAINT "till_exchange_is_only_row" CHECK ("rms"."till_exchange"."is_only_row")
);
--> statement-breakpoint
ALTER TABLE "rms"."sale_lines" ADD CONSTRAINT "sale_lines_shift_version_id_shift_versions_id_fk" FOREIGN KEY ("shift_version_id") REFERENCES "rms"."shift_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."shift_versions" ADD CONSTRAINT "shift_versions_shift_id_shifts_id_fk" FOREIGN KEY ("shift_id") REFERENCES "rms"."shifts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sale_lines_shift_version_id_index" ON "rms"."sale_lines" USING btree ("shift_version_id");