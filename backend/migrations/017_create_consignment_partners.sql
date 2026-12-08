CREATE TABLE public.consignment_partners (
    version BIGINT NOT NULL DEFAULT 1,
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_consignment_partners_version CHECK (version > 0),
    CONSTRAINT ck_consignment_partners_1 CHECK (length(trim(name)) > 0)
);

CREATE UNIQUE INDEX uq_consignment_partners_name_ci
    ON public.consignment_partners (lower(name));
-- migrate:down
DROP TABLE public.consignment_partners;