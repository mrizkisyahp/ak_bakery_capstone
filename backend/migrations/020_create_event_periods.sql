CREATE TABLE public.event_periods (
    version BIGINT NOT NULL DEFAULT 1,
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE RESTRICT,
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL,
    location TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_event_periods_version CHECK (version > 0),
    CONSTRAINT ck_event_periods_1 CHECK (ends_at > starts_at),
    CONSTRAINT ck_event_periods_location CHECK (length(trim(location)) > 0)
);

CREATE INDEX idx_event_periods_event_starts_at
    ON public.event_periods (event_id, starts_at);
-- migrate:down
DROP TABLE public.event_periods;