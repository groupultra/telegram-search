CREATE TABLE "auth_oauth_chat_grants" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"client_id" text NOT NULL,
	"all_chats" boolean DEFAULT false NOT NULL,
	"chat_ids" text[] NOT NULL,
	"pending_query_hash" text,
	"created_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "auth_oauth_chat_grants" ADD CONSTRAINT "auth_oauth_chat_grants_user_id_auth_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_oauth_chat_grants" ADD CONSTRAINT "auth_oauth_chat_grants_client_id_auth_oauth_clients_client_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."auth_oauth_clients"("client_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auth_oauth_chat_grant_user_client_index" ON "auth_oauth_chat_grants" USING btree ("user_id","client_id");--> statement-breakpoint
CREATE INDEX "auth_oauth_chat_grant_pending_query_index" ON "auth_oauth_chat_grants" USING btree ("user_id","pending_query_hash");