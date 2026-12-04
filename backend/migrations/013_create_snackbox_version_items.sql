CREATE TABLE public.snackbox_version_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    snackbox_version_id UUID NOT NULL REFERENCES public.snackbox_versions(id) ON DELETE RESTRICT,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
    quantity INTEGER NOT NULL,

    CONSTRAINT ck_snackbox_version_items_1 CHECK (quantity > 0),
    CONSTRAINT uq_snackbox_version_items_version_product UNIQUE (snackbox_version_id, product_id)
);

CREATE INDEX idx_snackbox_version_items_product_id
    ON public.snackbox_version_items (product_id);
-- migrate:down
DROP TABLE public.snackbox_version_items;
