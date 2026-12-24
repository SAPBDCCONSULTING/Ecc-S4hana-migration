CREATE TYPE "public"."certainty" AS ENUM('confirmed', 'potential', 'none');--> statement-breakpoint
CREATE TYPE "public"."disposition" AS ENUM('fix', 'manual', 'retire', 'none');--> statement-breakpoint
CREATE TYPE "public"."scan_stage" AS ENUM('queued', 'downloading', 'analysing', 'saving', 'done');--> statement-breakpoint
CREATE TYPE "public"."scan_status" AS ENUM('queued', 'running', 'succeeded', 'failed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."severity" AS ENUM('critical', 'high', 'medium', 'low');--> statement-breakpoint
CREATE TABLE "catalogue_releases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hash" text NOT NULL,
	"rule_count" integer NOT NULL,
	"rules" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "findings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scan_id" uuid NOT NULL,
	"object_id" uuid,
	"fingerprint" text NOT NULL,
	"rule_id" text NOT NULL,
	"rule_version" integer NOT NULL,
	"origin" text NOT NULL,
	"object_key" text NOT NULL,
	"object_name" text NOT NULL,
	"object_type" text NOT NULL,
	"package" text NOT NULL,
	"title" text NOT NULL,
	"area" text NOT NULL,
	"description" text NOT NULL,
	"certainty" "certainty" NOT NULL,
	"severity" "severity" NOT NULL,
	"disposition" "disposition" NOT NULL,
	"score" integer NOT NULL,
	"effort_hours" double precision NOT NULL,
	"occurrence_count" integer NOT NULL,
	"targets" text[] NOT NULL,
	"occurrences" jsonb NOT NULL,
	"dependents" jsonb NOT NULL,
	"usage" jsonb,
	"fix" jsonb NOT NULL,
	"source" jsonb NOT NULL,
	"search_text" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scan_objects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scan_id" uuid NOT NULL,
	"object_key" text NOT NULL,
	"type" text NOT NULL,
	"name" text NOT NULL,
	"package" text NOT NULL,
	"description" text,
	"loc" integer DEFAULT 0 NOT NULL,
	"unreadable" boolean DEFAULT false NOT NULL,
	"runs" integer,
	"last_run" text,
	"files" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"table_class" text,
	"fields" jsonb,
	"uses" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"used_by" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"dependents_total" integer DEFAULT 0 NOT NULL,
	"finding_count" integer DEFAULT 0 NOT NULL,
	"max_severity" "severity"
);
--> statement-breakpoint
CREATE TABLE "scans" (
	"id" uuid PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"status" "scan_status" DEFAULT 'queued' NOT NULL,
	"stage" "scan_stage" DEFAULT 'queued' NOT NULL,
	"progress" smallint DEFAULT 0 NOT NULL,
	"cancel_requested" boolean DEFAULT false NOT NULL,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"source_file_name" text NOT NULL,
	"source_size_bytes" bigint NOT NULL,
	"source_sha256" text NOT NULL,
	"source_key" text NOT NULL,
	"extract_key" text,
	"target_release" text NOT NULL,
	"catalogue_release_id" uuid,
	"engine_version" text,
	"root_package" text,
	"system" jsonb,
	"summary" jsonb,
	"prechecks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"stats" jsonb,
	"dictionary" jsonb,
	"timings" jsonb,
	"error_code" text,
	"error_message" text,
	"created_by" uuid,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_scan_id_scans_id_fk" FOREIGN KEY ("scan_id") REFERENCES "public"."scans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_object_id_scan_objects_id_fk" FOREIGN KEY ("object_id") REFERENCES "public"."scan_objects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scan_objects" ADD CONSTRAINT "scan_objects_scan_id_scans_id_fk" FOREIGN KEY ("scan_id") REFERENCES "public"."scans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scans" ADD CONSTRAINT "scans_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scans" ADD CONSTRAINT "scans_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scans" ADD CONSTRAINT "scans_catalogue_release_id_catalogue_releases_id_fk" FOREIGN KEY ("catalogue_release_id") REFERENCES "public"."catalogue_releases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scans" ADD CONSTRAINT "scans_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "catalogue_releases_hash_unique" ON "catalogue_releases" USING btree ("hash");--> statement-breakpoint
CREATE UNIQUE INDEX "findings_scan_fingerprint_unique" ON "findings" USING btree ("scan_id","fingerprint");--> statement-breakpoint
CREATE INDEX "findings_scan_score_idx" ON "findings" USING btree ("scan_id","score" DESC NULLS LAST,"id");--> statement-breakpoint
CREATE INDEX "findings_scan_object_idx" ON "findings" USING btree ("scan_id","object_key","id");--> statement-breakpoint
CREATE INDEX "findings_scan_rule_idx" ON "findings" USING btree ("scan_id","rule_id","id");--> statement-breakpoint
CREATE INDEX "findings_object_idx" ON "findings" USING btree ("object_id");--> statement-breakpoint
CREATE UNIQUE INDEX "scan_objects_scan_key_unique" ON "scan_objects" USING btree ("scan_id","object_key");--> statement-breakpoint
CREATE INDEX "scan_objects_scan_package_idx" ON "scan_objects" USING btree ("scan_id","package");--> statement-breakpoint
CREATE UNIQUE INDEX "scans_project_number_unique" ON "scans" USING btree ("project_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "scans_one_active_per_project" ON "scans" USING btree ("project_id") WHERE "scans"."status" in ('queued', 'running');--> statement-breakpoint
CREATE INDEX "scans_project_created_idx" ON "scans" USING btree ("project_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "scans_active_idx" ON "scans" USING btree ("status","updated_at") WHERE "scans"."status" in ('queued', 'running');