CREATE TABLE public.snackbox_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    snackbox_id UUID NOT NULL REFERENCES public.snackboxes(id) ON DELETE RESTRICT,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
    quantity INTEGER NOT NULL,

    CONSTRAINT ck_snackbox_items_1 CHECK (quantity > 0),
    CONSTRAINT uq_snackbox_items_snackbox_product UNIQUE (snackbox_id, product_id)
);

CREATE INDEX idx_snackbox_items_product_id
    ON public.snackbox_items (product_id);
-- migrate:down
DROP TABLE public.snackbox_items;
