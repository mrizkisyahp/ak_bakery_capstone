CREATE TYPE public.channel_kind AS ENUM (
    'EVENT',
    'CONSIGNMENT',
    'ONLINE',
    'DIRECT'
);

CREATE TABLE public.sales_channels (
    version BIGINT NOT NULL DEFAULT 1,
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    channel_kind public.channel_kind NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_sales_channels_version CHECK (version > 0),
    CONSTRAINT ck_sales_channels_1 CHECK (length(trim(name)) > 0)
);

CREATE UNIQUE INDEX uq_sales_channels_name_ci
    ON public.sales_channels (lower(name));
-- migrate:down
DROP TABLE public.sales_channels;
DROP TYPE public.channel_kind;