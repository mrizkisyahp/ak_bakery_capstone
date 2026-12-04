CREATE TABLE public.consignment_branches (
    version BIGINT NOT NULL DEFAULT 1,
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    partner_id UUID NOT NULL REFERENCES public.consignment_partners(id) ON DELETE RESTRICT,
    name TEXT NOT NULL,
    address TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_consignment_branches_version CHECK (version > 0),
    CONSTRAINT ck_consignment_branches_1 CHECK (length(trim(name)) > 0)
);

CREATE UNIQUE INDEX uq_consignment_branches_partner_name_ci
    ON public.consignment_branches (partner_id, lower(name));
-- migrate:down
DROP TABLE public.consignment_branches;