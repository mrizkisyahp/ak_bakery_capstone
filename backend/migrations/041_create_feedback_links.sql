CREATE TABLE public.feedback_links (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    period_id uuid NOT NULL UNIQUE REFERENCES public.event_periods(id) ON DELETE RESTRICT,
    public_code text NOT NULL UNIQUE,
    revoked_at timestamptz,
    created_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT uq_feedback_links_id_period UNIQUE (id, period_id),
    CONSTRAINT ck_feedback_links_public_code CHECK (length(trim(public_code)) > 0)
);

-- migrate:down
DROP TABLE IF EXISTS public.feedback_links;
