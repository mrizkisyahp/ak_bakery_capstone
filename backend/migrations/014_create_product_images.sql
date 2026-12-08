CREATE TABLE public.product_images (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
    url TEXT NOT NULL,
    public_id TEXT,
    position INTEGER NOT NULL,
    is_primary BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_product_images_1 CHECK (position >= 0),
    CONSTRAINT ck_product_images_url CHECK (length(trim(url)) > 0),
    CONSTRAINT uq_product_images_product_position UNIQUE (product_id, position)
);

CREATE UNIQUE INDEX uq_product_images_primary
    ON public.product_images (product_id)
    WHERE is_primary = true;
-- migrate:down
DROP TABLE public.product_images;
