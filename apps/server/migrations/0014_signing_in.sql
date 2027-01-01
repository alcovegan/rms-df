CREATE TABLE "rms"."sign_in_failures" (
	"phone" text PRIMARY KEY NOT NULL,
	"failures" integer NOT NULL,
	"last_at" timestamp with time zone NOT NULL,
	"wait_until" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "rms"."user_access" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"phone" text,
	"is_owner" boolean DEFAULT false NOT NULL,
	CONSTRAINT "user_access_phone" UNIQUE("phone")
);
--> statement-breakpoint
CREATE TABLE "rms"."user_invitations" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	CONSTRAINT "user_invitations_token_hash" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "rms"."user_passwords" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"password_hash" text NOT NULL,
	"set_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rms"."user_sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "rms"."audit_log" DROP CONSTRAINT "audit_log_document";--> statement-breakpoint
ALTER TABLE "rms"."user_access" ADD CONSTRAINT "user_access_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "rms"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."user_invitations" ADD CONSTRAINT "user_invitations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "rms"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."user_invitations" ADD CONSTRAINT "user_invitations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "rms"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."user_passwords" ADD CONSTRAINT "user_passwords_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "rms"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rms"."user_sessions" ADD CONSTRAINT "user_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "rms"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sign_in_failures_last_at_index" ON "rms"."sign_in_failures" USING btree ("last_at");--> statement-breakpoint
CREATE INDEX "user_invitations_user_id_index" ON "rms"."user_invitations" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_sessions_user_id_index" ON "rms"."user_sessions" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "rms"."audit_log" ADD CONSTRAINT "audit_log_document" CHECK (("rms"."audit_log"."action" in ('recipe_recorded', 'shift_corrected', 'agreed_price_recorded', 'purchase_order_recorded', 'food_cost_target_recorded', 'shortage_reviewed', 'price_rise_reviewed', 'structure_added', 'structure_changed', 'user_added', 'user_changed', 'invitation_given', 'password_set')) = ("rms"."audit_log"."document_id" is null));--> statement-breakpoint
-- Until now the position was the only sign of an owner.
INSERT INTO rms.user_access (user_id, is_owner) SELECT id, true FROM rms.users WHERE position = 'владелец';--> statement-breakpoint
-- The server cannot make anybody an owner: that is left to commands, which come as the owner of the database.
GRANT SELECT, INSERT (user_id, phone), UPDATE (phone) ON rms.user_access TO rms_app;--> statement-breakpoint
GRANT INSERT, UPDATE (name, position) ON rms.users TO rms_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (password_hash, set_at) ON rms.user_passwords TO rms_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (used_at, cancelled_at) ON rms.user_invitations TO rms_app;--> statement-breakpoint
-- Whoever signs out is gone from here. The failures go after a success and after a day.
GRANT SELECT, INSERT, DELETE ON rms.user_sessions TO rms_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON rms.sign_in_failures TO rms_app;
