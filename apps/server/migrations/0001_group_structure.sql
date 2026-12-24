CREATE TABLE "rms"."brands" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" text NOT NULL,
	"umbrella_brand_id" uuid,
	CONSTRAINT "brands_not_own_umbrella" CHECK ("rms"."brands"."umbrella_brand_id" <> "rms"."brands"."id")
);
--> statement-breakpoint
CREATE TABLE "rms"."legal_entities" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rms"."venue_brands" (
	"venue_id" uuid NOT NULL,
	"brand_id" uuid NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date,
	CONSTRAINT "venue_brands_venue_id_brand_id_starts_on_pk" PRIMARY KEY("venue_id","brand_id","starts_on"),
	CONSTRAINT "venue_brands_ends_after_start" CHECK ("rms"."venue_brands"."ends_on" > "rms"."venue_brands"."starts_on")
);
--> statement-breakpoint
CREATE TABLE "rms"."venues" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" text NOT NULL,
	"city" text NOT NULL,
	"address" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rms"."warehouse_legal_entities" (
	"warehouse_id" uuid NOT NULL,
	"legal_entity_id" uuid NOT NULL,
	"starts_on" date NOT NULL,
	CONSTRAINT "warehouse_legal_entities_warehouse_id_starts_on_pk" PRIMARY KEY("warehouse_id","starts_on")
);
--> statement-breakpoint
CREATE TABLE "rms"."warehouses" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"name" text NOT NULL,
	"venue_id" uuid
);
--> statement-breakpoint
ALTER TABLE "rms"."brands" ADD CONSTRAINT "brands_umbrella_brand_id_brands_id_fk" FOREIGN KEY ("umbrella_brand_id") REFERENCES "rms"."brands"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."venue_brands" ADD CONSTRAINT "venue_brands_venue_id_venues_id_fk" FOREIGN KEY ("venue_id") REFERENCES "rms"."venues"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."venue_brands" ADD CONSTRAINT "venue_brands_brand_id_brands_id_fk" FOREIGN KEY ("brand_id") REFERENCES "rms"."brands"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."warehouse_legal_entities" ADD CONSTRAINT "warehouse_legal_entities_warehouse_id_warehouses_id_fk" FOREIGN KEY ("warehouse_id") REFERENCES "rms"."warehouses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."warehouse_legal_entities" ADD CONSTRAINT "warehouse_legal_entities_legal_entity_id_legal_entities_id_fk" FOREIGN KEY ("legal_entity_id") REFERENCES "rms"."legal_entities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."warehouses" ADD CONSTRAINT "warehouses_venue_id_venues_id_fk" FOREIGN KEY ("venue_id") REFERENCES "rms"."venues"("id") ON DELETE no action ON UPDATE no action;