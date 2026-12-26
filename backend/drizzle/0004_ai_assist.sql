CREATE TYPE "public"."ai_kind" AS ENUM('explain', 'fix');--> statement-breakpoint
CREATE TYPE "public"."ai_result_status" AS ENUM('queued', 'running', 'succeeded', 'failed');--> statement-breakpoint
CREATE TABLE "ai_results" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"kind" "ai_kind" NOT NULL,
	"status" "ai_result_status" DEFAULT 'queued' NOT NULL,
	"fingerprint" text NOT NULL,
	"finding_id" uuid,
	"scan_id" uuid,
	"rule_id" text NOT NULL,
	"rule_version" integer NOT NULL,
	"model" text NOT NULL,
	"prompt_version" integer NOT NULL,
	"source_hash" text,
	"cache_key" text,
	"cached" boolean DEFAULT false NOT NULL,
	"context" jsonb,
	"explanation" jsonb,
	"fix" jsonb,
	"validation" jsonb,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"cost_usd" numeric(12, 6) DEFAULT 0 NOT NULL,
	"error_code" text,
	"error_message" text,
	"requested_by" uuid,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "ai_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "scan_objects" ADD COLUMN "source_hash" text;--> statement-breakpoint
ALTER TABLE "ai_results" ADD CONSTRAINT "ai_results_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_results" ADD CONSTRAINT "ai_results_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_results" ADD CONSTRAINT "ai_results_finding_id_findings_id_fk" FOREIGN KEY ("finding_id") REFERENCES "public"."findings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_results" ADD CONSTRAINT "ai_results_scan_id_scans_id_fk" FOREIGN KEY ("scan_id") REFERENCES "public"."scans"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_results" ADD CONSTRAINT "ai_results_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_results_finding_idx" ON "ai_results" USING btree ("project_id","fingerprint","kind","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "ai_results_cache_idx" ON "ai_results" USING btree ("project_id","cache_key") WHERE "ai_results"."status" = 'succeeded';--> statement-breakpoint
CREATE INDEX "ai_results_org_created_idx" ON "ai_results" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_results_one_active" ON "ai_results" USING btree ("project_id","fingerprint","kind") WHERE "ai_results"."status" in ('queued', 'running');