CREATE TABLE public.snackbox_versions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    snackbox_id UUID NOT NULL REFERENCES public.snackboxes(id) ON DELETE RESTRICT,
    packaging_cost NUMERIC(15,2) NOT NULL,
    effective_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    changed_by UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_snackbox_versions_1 CHECK (packaging_cost >= 0),
    CONSTRAINT uq_snackbox_versions_id_snackbox UNIQUE (id, snackbox_id),
    CONSTRAINT uq_snackbox_versions_snackbox_effective UNIQUE (snackbox_id, effective_at)
);
-- migrate:down
DROP TABLE public.snackbox_versions;
