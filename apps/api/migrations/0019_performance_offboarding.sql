CREATE TYPE "public"."offboarding_item" AS ENUM('aso_exam', 'notice', 'termination_signed', 'ppe_returned', 'access_revoked', 'guides_delivered', 'benefits_closed');--> statement-breakpoint
CREATE TYPE "public"."review_decision" AS ENUM('keep', 'training', 'reassess_90', 'terminate');--> statement-breakpoint
CREATE TYPE "public"."review_status" AS ENUM('draft', 'finalized');--> statement-breakpoint
CREATE TABLE "offboarding_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"item" "offboarding_item" NOT NULL,
	"done_at" date,
	"done_by" text,
	"note" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "performance_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"evaluator_user_id" text,
	"evaluator_name" text NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"review_date" date NOT NULL,
	"status" "review_status" DEFAULT 'draft' NOT NULL,
	"scores" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"strengths" text DEFAULT '' NOT NULL,
	"improvements" text DEFAULT '' NOT NULL,
	"pdi" text DEFAULT '' NOT NULL,
	"development_action" text DEFAULT '' NOT NULL,
	"decision" "review_decision",
	"justification" text DEFAULT '' NOT NULL,
	"employee_snapshot" jsonb,
	"finalized_at" timestamp with time zone,
	"finalized_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "offboarding_items" ADD CONSTRAINT "offboarding_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offboarding_items" ADD CONSTRAINT "offboarding_items_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "performance_reviews" ADD CONSTRAINT "performance_reviews_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "performance_reviews" ADD CONSTRAINT "performance_reviews_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "offboarding_items_employee_item_uq" ON "offboarding_items" USING btree ("tenant_id","employee_id","item");--> statement-breakpoint
CREATE INDEX "performance_reviews_employee_idx" ON "performance_reviews" USING btree ("tenant_id","employee_id","review_date");