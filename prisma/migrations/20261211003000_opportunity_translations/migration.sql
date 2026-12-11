BEGIN;

CREATE TABLE public.opportunity_translations (
  opportunity_id uuid NOT NULL REFERENCES public.opportunities(id) ON UPDATE CASCADE ON DELETE CASCADE,
  locale text NOT NULL,
  draft jsonb NOT NULL,
  draft_source_revision text NOT NULL,
  published jsonb,
  published_source_revision text,
  published_at timestamptz(6),
  version integer NOT NULL DEFAULT 1,
  updated_at timestamptz(6) NOT NULL,
  PRIMARY KEY (opportunity_id, locale)
);

ALTER TABLE public.opportunity_translations ENABLE ROW LEVEL SECURITY;

COMMIT;
