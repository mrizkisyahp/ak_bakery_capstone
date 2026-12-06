CREATE TYPE public.feedback_publication AS ENUM ('PENDING', 'PUBLISHED', 'HIDDEN');

CREATE TABLE public.feedbacks (
    version bigint NOT NULL DEFAULT 1,
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    feedback_link_id uuid,
    period_id uuid,
    customer_name text NOT NULL,
    rating integer NOT NULL,
    review text NOT NULL,
    source_text text NOT NULL,
    publication_status public.feedback_publication NOT NULL DEFAULT 'PENDING',
    moderated_by uuid REFERENCES public.users(id) ON DELETE RESTRICT,
    moderated_at timestamptz,
    deleted_at timestamptz,
    submitted_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT ck_feedbacks_version CHECK (version > 0),
    CONSTRAINT ck_feedbacks_1 CHECK (rating BETWEEN 1 AND 5),
    CONSTRAINT ck_feedbacks_2 CHECK (
        (feedback_link_id IS NULL AND period_id IS NULL) OR
        (feedback_link_id IS NOT NULL AND period_id IS NOT NULL)
    ),
    CONSTRAINT ck_feedbacks_customer_name CHECK (length(trim(customer_name)) > 0),
    CONSTRAINT ck_feedbacks_review CHECK (length(trim(review)) > 0),
    CONSTRAINT ck_feedbacks_source_text CHECK (length(trim(source_text)) > 0),
    CONSTRAINT fk_feedbacks_link_period FOREIGN KEY (feedback_link_id, period_id)
        REFERENCES public.feedback_links(id, period_id) ON DELETE RESTRICT,
    CONSTRAINT fk_feedbacks_period FOREIGN KEY (period_id)
        REFERENCES public.event_periods(id) ON DELETE RESTRICT
);

CREATE INDEX idx_feedbacks_period_submitted
    ON public.feedbacks (period_id, submitted_at);

CREATE INDEX idx_feedbacks_publication_deleted
    ON public.feedbacks (publication_status, deleted_at);

-- migrate:down
DROP TABLE IF EXISTS public.feedbacks;
DROP TYPE IF EXISTS public.feedback_publication;
