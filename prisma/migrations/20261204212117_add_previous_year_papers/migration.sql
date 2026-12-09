-- CreateTable
CREATE TABLE "previous_year_papers" (
    "id" UUID NOT NULL,
    "opportunity_id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "paper_url" TEXT NOT NULL,
    "source_title" TEXT,
    "confidence_status" "ConfidenceStatus" NOT NULL DEFAULT 'NEEDS_REVIEW',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "previous_year_papers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "previous_year_papers_opportunity_id_year_title_key" ON "previous_year_papers"("opportunity_id", "year", "title");

-- AddForeignKey
ALTER TABLE "previous_year_papers" ADD CONSTRAINT "previous_year_papers_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "opportunities"("id") ON DELETE CASCADE ON UPDATE CASCADE;
