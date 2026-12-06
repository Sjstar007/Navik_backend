-- CreateEnum
CREATE TYPE "CampaignPlacement" AS ENUM ('HOMEPAGE_SPONSORED', 'SEARCH_SIDEBAR', 'CATEGORY_BANNER');

-- CreateEnum
CREATE TYPE "CampaignStatus" AS ENUM ('DRAFT', 'ACTIVE', 'PAUSED', 'ENDED');

-- CreateTable
CREATE TABLE "ad_campaigns" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "sponsor_name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "cta_label" TEXT NOT NULL DEFAULT 'Learn more',
    "destination_url" TEXT NOT NULL,
    "category_tag" TEXT NOT NULL DEFAULT 'Partner Resource',
    "target_category" TEXT,
    "placement" "CampaignPlacement" NOT NULL DEFAULT 'HOMEPAGE_SPONSORED',
    "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "priority" INTEGER NOT NULL DEFAULT 0,
    "starts_at" TIMESTAMPTZ(6),
    "ends_at" TIMESTAMPTZ(6),
    "click_count" INTEGER NOT NULL DEFAULT 0,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ad_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ad_campaigns_status_placement_priority_idx" ON "ad_campaigns"("status", "placement", "priority");

-- AddForeignKey
ALTER TABLE "ad_campaigns" ADD CONSTRAINT "ad_campaigns_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

