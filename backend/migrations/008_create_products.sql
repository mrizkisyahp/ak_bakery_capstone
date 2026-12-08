CREATE TABLE public.products (
    version BIGINT NOT NULL DEFAULT 1,
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_category_id UUID NOT NULL REFERENCES public.product_categories(id) ON DELETE RESTRICT,
    name TEXT NOT NULL,
    retail_price NUMERIC(15,2) NOT NULL,
    hpp NUMERIC(15,2) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    can_sell_individually BOOLEAN NOT NULL DEFAULT true,
    description TEXT,
    composition TEXT,
    is_published BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_products_version CHECK (version > 0),
    CONSTRAINT ck_products_1 CHECK (retail_price >= 0),
    CONSTRAINT ck_products_2 CHECK (hpp >= 0),
    CONSTRAINT ck_products_3 CHECK (length(trim(name)) > 0)
);

CREATE INDEX idx_products_product_category_id
    ON public.products (product_category_id);
-- migrate:down
DROP TABLE public.products;
