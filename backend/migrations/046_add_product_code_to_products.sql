ALTER TABLE public.products
    ADD COLUMN product_code TEXT,
    ADD CONSTRAINT ck_products_product_code_format
        CHECK (product_code IS NULL OR product_code ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$');

CREATE UNIQUE INDEX uq_products_product_code_ci
    ON public.products (lower(product_code))
    WHERE product_code IS NOT NULL;
-- migrate:down
DROP INDEX IF EXISTS public.uq_products_product_code_ci;

ALTER TABLE public.products
    DROP CONSTRAINT IF EXISTS ck_products_product_code_format,
    DROP COLUMN IF EXISTS product_code;
