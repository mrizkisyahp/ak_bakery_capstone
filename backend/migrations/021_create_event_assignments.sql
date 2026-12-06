CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE public.event_assignments (
    version BIGINT NOT NULL DEFAULT 1,
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    period_id UUID NOT NULL REFERENCES public.event_periods(id) ON DELETE RESTRICT,
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    assigned_by UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_event_assignments_version CHECK (version > 0),
    CONSTRAINT ck_event_assignments_1 CHECK (ends_at > starts_at),
    CONSTRAINT excl_event_assignments_no_overlap EXCLUDE USING gist (
        user_id WITH =,
        tstzrange(starts_at, ends_at, '[)') WITH &&
    ) WHERE (revoked_at IS NULL)
);

CREATE INDEX idx_event_assignments_user_window
    ON public.event_assignments (user_id, starts_at, ends_at);

CREATE INDEX idx_event_assignments_period_id
    ON public.event_assignments (period_id);
-- migrate:down
DROP TABLE public.event_assignments;