CREATE TABLE public.snackboxes (
    version BIGINT NOT NULL DEFAULT 1,
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    packaging_cost NUMERIC(15,2) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    is_published BOOLEAN NOT NULL DEFAULT false,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_snackboxes_version CHECK (version > 0),
    CONSTRAINT ck_snackboxes_2 CHECK (packaging_cost >= 0),
    CONSTRAINT ck_snackboxes_name CHECK (length(trim(name)) > 0)
);
-- migrate:down
DROP TABLE public.snackboxes;
