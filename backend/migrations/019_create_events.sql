CREATE TABLE public.events (
    version BIGINT NOT NULL DEFAULT 1,
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    description TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_events_version CHECK (version > 0),
    CONSTRAINT ck_events_1 CHECK (length(trim(name)) > 0)
);
-- migrate:down
DROP TABLE public.events;