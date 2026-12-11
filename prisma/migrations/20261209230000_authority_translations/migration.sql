BEGIN;

-- CreateEnum
CREATE TYPE "TranslationReviewStatus" AS ENUM ('DRAFT', 'NEEDS_REVIEW', 'PUBLISHED');

-- CreateTable
CREATE TABLE "authority_translations" (
    "authority_id" UUID NOT NULL,
    "locale" TEXT NOT NULL,
    "draft_name" TEXT NOT NULL,
    "draft_description" TEXT NOT NULL,
    "draft_source_revision" TEXT NOT NULL,
    "review_status" "TranslationReviewStatus" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "published_name" TEXT,
    "published_description" TEXT,
    "published_source_revision" TEXT,
    "published_at" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "authority_translations_pkey" PRIMARY KEY ("authority_id","locale")
);

-- AddForeignKey
ALTER TABLE "authority_translations" ADD CONSTRAINT "authority_translations_authority_id_fkey" FOREIGN KEY ("authority_id") REFERENCES "authorities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE public.authority_translations ENABLE ROW LEVEL SECURITY;

COMMIT;
