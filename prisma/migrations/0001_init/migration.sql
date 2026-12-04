-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "PublicationStatus" AS ENUM ('DRAFT', 'NEEDS_REVIEW', 'APPROVED', 'PUBLISHED', 'ARCHIVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "LifecycleStatus" AS ENUM ('EXPECTED', 'TENTATIVE', 'NOTIFIED', 'APPLICATION_OPEN', 'APPLICATION_CLOSED', 'POSTPONED', 'CANCELLED', 'ADMIT_CARD_OUT', 'ANSWER_KEY_OUT', 'RESULT_DECLARED', 'REVISED_RESULT', 'EXPIRED', 'NEEDS_REVIEW');

-- CreateEnum
CREATE TYPE "ConfidenceStatus" AS ENUM ('VERIFIED', 'PARTIALLY_VERIFIED', 'TENTATIVE', 'NEEDS_REVIEW', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "RightsStatus" AS ENUM ('UNKNOWN', 'REVIEW_REQUIRED', 'PERMISSION_REQUESTED', 'PERMITTED_WITH_CONDITIONS', 'NOT_PERMITTED', 'LICENSED');

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('VISITOR', 'USER', 'EDITOR', 'REVIEWER', 'ADMIN', 'SUPER_ADMIN');

-- CreateEnum
CREATE TYPE "OpportunityType" AS ENUM ('JOB', 'EXAM', 'ADMIT_CARD', 'ANSWER_KEY', 'RESULT', 'SCHOLARSHIP', 'ADMISSION', 'COURSE', 'SCHEME', 'FELLOWSHIP', 'INTERNSHIP', 'APPRENTICESHIP');

-- CreateEnum
CREATE TYPE "EventType" AS ENUM ('NOTIFICATION', 'APPLICATION_OPEN', 'APPLICATION_CLOSE', 'CORRECTION_WINDOW', 'EXAM_SCHEDULE', 'CITY_SLIP', 'ADMIT_CARD', 'ANSWER_KEY', 'OBJECTION_WINDOW', 'RESULT', 'CUT_OFF', 'REVISED_RESULT', 'CORRIGENDUM', 'POSTPONEMENT', 'CANCELLATION');

-- CreateEnum
CREATE TYPE "CorrectionReportStatus" AS ENUM ('OPEN', 'IN_REVIEW', 'RESOLVED', 'DISMISSED');

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('QUEUED', 'SENT', 'DELIVERED', 'FAILED', 'SUPPRESSED');

-- CreateTable
CREATE TABLE "authorities" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "authority_type" TEXT NOT NULL,
    "official_domain" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "description" TEXT,
    "short_name" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "authorities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "source_endpoints" (
    "id" UUID NOT NULL,
    "external_code" TEXT,
    "authority_id" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "source_type" TEXT NOT NULL,
    "policy_url" TEXT,
    "access_method" TEXT NOT NULL,
    "robots_reviewed_at" TIMESTAMPTZ(6),
    "rights_status" "RightsStatus" NOT NULL DEFAULT 'UNKNOWN',
    "rights_evidence" TEXT,
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ(6),
    "last_checked_at" TIMESTAMPTZ(6),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "source_endpoints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "opportunities" (
    "id" UUID NOT NULL,
    "external_id" TEXT,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "opportunity_type" "OpportunityType" NOT NULL,
    "category" TEXT NOT NULL,
    "authority_id" UUID NOT NULL,
    "region" TEXT NOT NULL,
    "notice_number" TEXT,
    "notice_year" INTEGER,
    "qualification" TEXT,
    "summary" TEXT NOT NULL,
    "eligibility_summary" TEXT,
    "fee_summary" TEXT,
    "vacancy_summary" TEXT,
    "age_summary" TEXT,
    "official_source_url" TEXT NOT NULL,
    "official_action_url" TEXT,
    "official_action_label" TEXT,
    "source_title" TEXT,
    "source_published_at" TIMESTAMPTZ(6),
    "publication_status" "PublicationStatus" NOT NULL DEFAULT 'DRAFT',
    "lifecycle_status" "LifecycleStatus" NOT NULL DEFAULT 'NOTIFIED',
    "confidence_status" "ConfidenceStatus" NOT NULL DEFAULT 'NEEDS_REVIEW',
    "is_tentative" BOOLEAN NOT NULL DEFAULT false,
    "published_at" TIMESTAMPTZ(6),
    "application_open_at" TIMESTAMPTZ(6),
    "application_close_at" TIMESTAMPTZ(6),
    "machine_checked_at" TIMESTAMPTZ(6),
    "human_verified_at" TIMESTAMPTZ(6),
    "verified_by" UUID,
    "created_by" UUID,
    "updated_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "archived_at" TIMESTAMPTZ(6),

    CONSTRAINT "opportunities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "source_evidences" (
    "id" UUID NOT NULL,
    "source_endpoint_id" UUID,
    "url" TEXT NOT NULL,
    "source_title" TEXT NOT NULL,
    "publisher_reference" TEXT,
    "source_published_at" TIMESTAMPTZ(6),
    "captured_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "evidence_note" TEXT,
    "content_hash" TEXT,
    "stored_object_key" TEXT,

    CONSTRAINT "source_evidences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "opportunity_versions" (
    "id" UUID NOT NULL,
    "opportunity_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "changed_fields_json" JSONB NOT NULL,
    "previous_values_json" JSONB NOT NULL,
    "new_values_json" JSONB NOT NULL,
    "change_reason" TEXT NOT NULL,
    "evidence_id" UUID,
    "actor_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "opportunity_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "opportunity_events" (
    "id" UUID NOT NULL,
    "external_id" TEXT,
    "opportunity_id" UUID NOT NULL,
    "event_type" "EventType" NOT NULL,
    "event_status" TEXT NOT NULL,
    "title" TEXT,
    "event_at" TIMESTAMPTZ(6),
    "source_evidence_id" UUID,
    "confidence_status" "ConfidenceStatus" NOT NULL DEFAULT 'NEEDS_REVIEW',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,

    CONSTRAINT "opportunity_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "corrigenda" (
    "id" UUID NOT NULL,
    "opportunity_id" UUID NOT NULL,
    "notice_reference" TEXT NOT NULL,
    "issued_at" TIMESTAMPTZ(6),
    "summary_of_change" TEXT NOT NULL,
    "source_evidence_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "corrigenda_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "email_verified_at" TIMESTAMPTZ(6),
    "auth_provider_id" TEXT,
    "role" "UserRole" NOT NULL DEFAULT 'USER',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saved_opportunities" (
    "user_id" UUID NOT NULL,
    "opportunity_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "saved_opportunities_pkey" PRIMARY KEY ("user_id","opportunity_id")
);

-- CreateTable
CREATE TABLE "alert_preferences" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "categories_json" JSONB NOT NULL,
    "authority_ids" UUID[],
    "frequency" TEXT NOT NULL,
    "quiet_hours_json" JSONB,
    "consented_at" TIMESTAMPTZ(6) NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "unsubscribed_at" TIMESTAMPTZ(6),

    CONSTRAINT "alert_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "opportunity_event_id" UUID NOT NULL,
    "channel" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "status" "NotificationStatus" NOT NULL DEFAULT 'QUEUED',
    "queued_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(6),
    "provider_message_id" TEXT,
    "failure_code" TEXT,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "source_check_runs" (
    "id" UUID NOT NULL,
    "source_endpoint_id" UUID NOT NULL,
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(6),
    "result" TEXT NOT NULL,
    "http_status" INTEGER,
    "error_category" TEXT,
    "details_safe" TEXT,

    CONSTRAINT "source_check_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "actor_id" UUID,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "safe_metadata_json" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "correction_reports" (
    "id" UUID NOT NULL,
    "opportunity_id" UUID,
    "report_text" TEXT NOT NULL,
    "source_url" TEXT,
    "contact_email" TEXT,
    "status" "CorrectionReportStatus" NOT NULL DEFAULT 'OPEN',
    "resolution_note" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(6),

    CONSTRAINT "correction_reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "authorities_slug_key" ON "authorities"("slug");

-- CreateIndex
CREATE INDEX "authorities_region_idx" ON "authorities"("region");

-- CreateIndex
CREATE UNIQUE INDEX "source_endpoints_external_code_key" ON "source_endpoints"("external_code");

-- CreateIndex
CREATE INDEX "source_endpoints_authority_id_idx" ON "source_endpoints"("authority_id");

-- CreateIndex
CREATE INDEX "source_endpoints_rights_status_idx" ON "source_endpoints"("rights_status");

-- CreateIndex
CREATE INDEX "source_endpoints_last_checked_at_idx" ON "source_endpoints"("last_checked_at");

-- CreateIndex
CREATE UNIQUE INDEX "opportunities_external_id_key" ON "opportunities"("external_id");

-- CreateIndex
CREATE UNIQUE INDEX "opportunities_slug_key" ON "opportunities"("slug");

-- CreateIndex
CREATE INDEX "opportunities_authority_id_notice_number_notice_year_idx" ON "opportunities"("authority_id", "notice_number", "notice_year");

-- CreateIndex
CREATE INDEX "opportunities_publication_status_lifecycle_status_published_idx" ON "opportunities"("publication_status", "lifecycle_status", "published_at");

-- CreateIndex
CREATE INDEX "opportunities_application_close_at_idx" ON "opportunities"("application_close_at");

-- CreateIndex
CREATE INDEX "opportunities_category_region_idx" ON "opportunities"("category", "region");

-- CreateIndex
CREATE INDEX "source_evidences_source_endpoint_id_idx" ON "source_evidences"("source_endpoint_id");

-- CreateIndex
CREATE UNIQUE INDEX "opportunity_versions_opportunity_id_version_number_key" ON "opportunity_versions"("opportunity_id", "version_number");

-- CreateIndex
CREATE UNIQUE INDEX "opportunity_events_external_id_key" ON "opportunity_events"("external_id");

-- CreateIndex
CREATE INDEX "opportunity_events_opportunity_id_event_at_idx" ON "opportunity_events"("opportunity_id", "event_at");

-- CreateIndex
CREATE INDEX "corrigenda_opportunity_id_idx" ON "corrigenda"("opportunity_id");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_auth_provider_id_key" ON "users"("auth_provider_id");

-- CreateIndex
CREATE INDEX "saved_opportunities_user_id_idx" ON "saved_opportunities"("user_id");

-- CreateIndex
CREATE INDEX "alert_preferences_user_id_idx" ON "alert_preferences"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_idempotency_key_key" ON "notifications"("idempotency_key");

-- CreateIndex
CREATE INDEX "notifications_user_id_status_idx" ON "notifications"("user_id", "status");

-- CreateIndex
CREATE INDEX "source_check_runs_source_endpoint_id_started_at_idx" ON "source_check_runs"("source_endpoint_id", "started_at");

-- CreateIndex
CREATE INDEX "audit_logs_entity_type_entity_id_idx" ON "audit_logs"("entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs"("created_at");

-- CreateIndex
CREATE INDEX "correction_reports_status_created_at_idx" ON "correction_reports"("status", "created_at");

-- AddForeignKey
ALTER TABLE "source_endpoints" ADD CONSTRAINT "source_endpoints_authority_id_fkey" FOREIGN KEY ("authority_id") REFERENCES "authorities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "source_endpoints" ADD CONSTRAINT "source_endpoints_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_authority_id_fkey" FOREIGN KEY ("authority_id") REFERENCES "authorities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_verified_by_fkey" FOREIGN KEY ("verified_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunities" ADD CONSTRAINT "opportunities_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "source_evidences" ADD CONSTRAINT "source_evidences_source_endpoint_id_fkey" FOREIGN KEY ("source_endpoint_id") REFERENCES "source_endpoints"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity_versions" ADD CONSTRAINT "opportunity_versions_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "opportunities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity_versions" ADD CONSTRAINT "opportunity_versions_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "source_evidences"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity_versions" ADD CONSTRAINT "opportunity_versions_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity_events" ADD CONSTRAINT "opportunity_events_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "opportunities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity_events" ADD CONSTRAINT "opportunity_events_source_evidence_id_fkey" FOREIGN KEY ("source_evidence_id") REFERENCES "source_evidences"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opportunity_events" ADD CONSTRAINT "opportunity_events_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "corrigenda" ADD CONSTRAINT "corrigenda_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "opportunities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "corrigenda" ADD CONSTRAINT "corrigenda_source_evidence_id_fkey" FOREIGN KEY ("source_evidence_id") REFERENCES "source_evidences"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_opportunities" ADD CONSTRAINT "saved_opportunities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_opportunities" ADD CONSTRAINT "saved_opportunities_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "opportunities"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_preferences" ADD CONSTRAINT "alert_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_opportunity_event_id_fkey" FOREIGN KEY ("opportunity_event_id") REFERENCES "opportunity_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "source_check_runs" ADD CONSTRAINT "source_check_runs_source_endpoint_id_fkey" FOREIGN KEY ("source_endpoint_id") REFERENCES "source_endpoints"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "correction_reports" ADD CONSTRAINT "correction_reports_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "opportunities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Full-text search index (backend_requirement.md)
CREATE INDEX "opportunities_fts_idx" ON "opportunities"
USING GIN (
  to_tsvector(
    'english',
    coalesce("title", '') || ' ' ||
    coalesce("summary", '') || ' ' ||
    coalesce("notice_number", '') || ' ' ||
    coalesce("qualification", '') || ' ' ||
    coalesce("category", '')
  )
);

