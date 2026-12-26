CREATE TYPE "public"."activity_kind" AS ENUM('status', 'assignment', 'comment');--> statement-breakpoint
CREATE TYPE "public"."finding_status" AS ENUM('open', 'in_progress', 'fixed', 'verified', 'retired', 'dismissed');--> statement-breakpoint
CREATE TABLE "finding_activity" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"fingerprint" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"kind" "activity_kind" NOT NULL,
	"actor_id" uuid,
	"from_status" "finding_status",
	"to_status" "finding_status",
	"assignee_id" uuid,
	"body" text,
	"scan_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "finding_decisions" (
	"project_id" uuid NOT NULL,
	"fingerprint" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"status" "finding_status" DEFAULT 'open' NOT NULL,
	"assignee_id" uuid,
	"reason" text,
	"rule_id" text NOT NULL,
	"object_key" text NOT NULL,
	"object_type" text NOT NULL,
	"package" text NOT NULL,
	"title" text NOT NULL,
	"severity" "severity" NOT NULL,
	"last_finding_id" uuid,
	"last_seen_scan_id" uuid,
	"status_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "finding_decisions_project_id_fingerprint_pk" PRIMARY KEY("project_id","fingerprint")
);
--> statement-breakpoint
ALTER TABLE "finding_activity" ADD CONSTRAINT "finding_activity_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_activity" ADD CONSTRAINT "finding_activity_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_activity" ADD CONSTRAINT "finding_activity_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_activity" ADD CONSTRAINT "finding_activity_assignee_id_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_activity" ADD CONSTRAINT "finding_activity_scan_id_scans_id_fk" FOREIGN KEY ("scan_id") REFERENCES "public"."scans"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_decisions" ADD CONSTRAINT "finding_decisions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_decisions" ADD CONSTRAINT "finding_decisions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_decisions" ADD CONSTRAINT "finding_decisions_assignee_id_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_decisions" ADD CONSTRAINT "finding_decisions_last_finding_id_findings_id_fk" FOREIGN KEY ("last_finding_id") REFERENCES "public"."findings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_decisions" ADD CONSTRAINT "finding_decisions_last_seen_scan_id_scans_id_fk" FOREIGN KEY ("last_seen_scan_id") REFERENCES "public"."scans"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finding_decisions" ADD CONSTRAINT "finding_decisions_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "finding_activity_finding_idx" ON "finding_activity" USING btree ("project_id","fingerprint","created_at");--> statement-breakpoint
CREATE INDEX "finding_decisions_project_status_idx" ON "finding_decisions" USING btree ("project_id","status");--> statement-breakpoint
CREATE INDEX "finding_decisions_assignee_idx" ON "finding_decisions" USING btree ("assignee_id");