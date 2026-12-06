CREATE TYPE public.income_class AS ENUM (
    'OTHER_REVENUE',
    'CAPITAL'
);

CREATE TABLE public.income_categories (
    version BIGINT NOT NULL DEFAULT 1,
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    income_class public.income_class NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_income_categories_version CHECK (version > 0),
    CONSTRAINT ck_income_categories_1 CHECK (length(trim(name)) > 0)
);

CREATE UNIQUE INDEX uq_income_categories_name_ci
    ON public.income_categories (lower(name));
-- migrate:down
DROP TABLE public.income_categories;
DROP TYPE public.income_class;
