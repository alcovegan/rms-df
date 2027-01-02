ALTER TABLE "rms"."user_roles" DROP CONSTRAINT "user_roles_user_id";--> statement-breakpoint
ALTER TABLE "rms"."user_roles" ADD CONSTRAINT "user_roles_user_id_role" UNIQUE("user_id","role");