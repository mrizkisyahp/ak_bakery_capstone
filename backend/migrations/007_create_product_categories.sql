CREATE TABLE public.product_categories (
    version BIGINT NOT NULL DEFAULT 1,
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_categories_version CHECK (version > 0),
    CONSTRAINT ck_categories_1 CHECK (length(trim(name)) > 0)
);

CREATE UNIQUE INDEX uq_product_categories_name_ci
    ON public.product_categories (lower(name));
-- migrate:down
DROP TABLE public.product_categories;
