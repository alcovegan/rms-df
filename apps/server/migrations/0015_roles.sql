CREATE TABLE "rms"."user_role_cities" (
	"role_id" uuid NOT NULL,
	"city_id" uuid NOT NULL,
	CONSTRAINT "user_role_cities_role_id_city_id_pk" PRIMARY KEY("role_id","city_id")
);
--> statement-breakpoint
CREATE TABLE "rms"."user_role_venues" (
	"role_id" uuid NOT NULL,
	"venue_id" uuid NOT NULL,
	CONSTRAINT "user_role_venues_role_id_venue_id_pk" PRIMARY KEY("role_id","venue_id")
);
--> statement-breakpoint
CREATE TABLE "rms"."user_roles" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"whole_group" boolean NOT NULL,
	CONSTRAINT "user_roles_user_id" UNIQUE("user_id"),
	CONSTRAINT "user_roles_role" CHECK ("rms"."user_roles"."role" in ('brand_manager', 'chef', 'purchasing_manager', 'buyer', 'manager', 'assistant_manager', 'accountant'))
);
--> statement-breakpoint
ALTER TABLE "rms"."audit_log" DROP CONSTRAINT "audit_log_document";--> statement-breakpoint
ALTER TABLE "rms"."user_role_cities" ADD CONSTRAINT "user_role_cities_role_id_user_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "rms"."user_roles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."user_role_cities" ADD CONSTRAINT "user_role_cities_city_id_cities_id_fk" FOREIGN KEY ("city_id") REFERENCES "rms"."cities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."user_role_venues" ADD CONSTRAINT "user_role_venues_role_id_user_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "rms"."user_roles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."user_role_venues" ADD CONSTRAINT "user_role_venues_venue_id_venues_id_fk" FOREIGN KEY ("venue_id") REFERENCES "rms"."venues"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."user_roles" ADD CONSTRAINT "user_roles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "rms"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."audit_log" ADD CONSTRAINT "audit_log_document" CHECK (("rms"."audit_log"."action" in ('recipe_recorded', 'shift_corrected', 'agreed_price_recorded', 'purchase_order_recorded', 'food_cost_target_recorded', 'shortage_reviewed', 'price_rise_reviewed', 'structure_added', 'structure_changed', 'user_added', 'user_changed', 'invitation_given', 'password_set', 'role_changed')) = ("rms"."audit_log"."document_id" is null));--> statement-breakpoint
-- Nobody gets a role here: owners stay owners, and to everybody else an owner gives one. Another role is another row, so nothing
-- is ever updated. The server still cannot make anybody an owner: that is a column of `user_access`.
GRANT SELECT, INSERT, DELETE ON rms.user_roles, rms.user_role_cities, rms.user_role_venues TO rms_app;
