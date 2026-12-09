BEGIN;

CREATE TABLE public.exams (
  id uuid PRIMARY KEY,
  slug text NOT NULL,
  name text NOT NULL,
  authority_id uuid NOT NULL,
  CONSTRAINT exams_authority_id_fkey FOREIGN KEY (authority_id)
    REFERENCES public.authorities(id) ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX exams_slug_key ON public.exams(slug);
CREATE INDEX exams_authority_id_idx ON public.exams(authority_id);

CREATE TABLE public.exam_categories (
  id uuid PRIMARY KEY,
  slug text NOT NULL,
  label text NOT NULL,
  display_order integer NOT NULL DEFAULT 0,
  parent_id uuid,
  CONSTRAINT exam_categories_parent_id_fkey FOREIGN KEY (parent_id)
    REFERENCES public.exam_categories(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT exam_categories_no_self_parent CHECK (parent_id IS DISTINCT FROM id)
);
CREATE UNIQUE INDEX exam_categories_parent_id_slug_key ON public.exam_categories(parent_id, slug);
CREATE UNIQUE INDEX exam_categories_root_slug_key ON public.exam_categories(slug)
  WHERE parent_id IS NULL;

CREATE TABLE public.exam_category_assignments (
  category_id uuid NOT NULL,
  exam_id uuid NOT NULL,
  PRIMARY KEY (category_id, exam_id),
  CONSTRAINT exam_category_assignments_category_id_fkey FOREIGN KEY (category_id)
    REFERENCES public.exam_categories(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT exam_category_assignments_exam_id_fkey FOREIGN KEY (exam_id)
    REFERENCES public.exams(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX exam_category_assignments_exam_id_idx ON public.exam_category_assignments(exam_id);

CREATE TABLE public.exam_aliases (
  exam_id uuid NOT NULL,
  normalized_alias text NOT NULL,
  label text NOT NULL,
  PRIMARY KEY (exam_id, normalized_alias),
  CONSTRAINT exam_aliases_exam_id_fkey FOREIGN KEY (exam_id)
    REFERENCES public.exams(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX exam_aliases_normalized_alias_idx ON public.exam_aliases(normalized_alias);

ALTER TABLE public.exams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_category_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_aliases ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.opportunities ADD COLUMN exam_id uuid;
ALTER TABLE public.previous_year_papers ADD COLUMN exam_id uuid;

ALTER TABLE public.opportunities ADD CONSTRAINT opportunities_exam_id_fkey
  FOREIGN KEY (exam_id) REFERENCES public.exams(id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE public.previous_year_papers ADD CONSTRAINT previous_year_papers_exam_id_fkey
  FOREIGN KEY (exam_id) REFERENCES public.exams(id) ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX opportunities_exam_id_idx ON public.opportunities(exam_id);
CREATE INDEX previous_year_papers_exam_id_year_id_idx
  ON public.previous_year_papers(exam_id, year DESC, id);

COMMIT;
