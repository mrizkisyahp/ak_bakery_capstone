CREATE TABLE public.sale_items (
    composition_basis TEXT,
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sale_id UUID NOT NULL REFERENCES public.sales(id) ON DELETE RESTRICT,
    product_id UUID REFERENCES public.products(id) ON DELETE RESTRICT,
    snackbox_id UUID REFERENCES public.snackboxes(id) ON DELETE RESTRICT,
    quantity INTEGER NOT NULL,
    unit_price NUMERIC(15, 2) NOT NULL,
    unit_hpp NUMERIC(15, 2) NOT NULL,
    packaging_cost_per_package NUMERIC(15, 2) NOT NULL DEFAULT 0,
    subtotal NUMERIC(18, 2) NOT NULL,
    hpp_total NUMERIC(18, 2) NOT NULL,
    product_price_history_id UUID,
    snackbox_version_id UUID,
    hpp_basis TEXT NOT NULL,

    CONSTRAINT fk_sale_items_price_history FOREIGN KEY (product_price_history_id, product_id)
        REFERENCES public.product_price_histories (id, product_id) ON DELETE RESTRICT,
    CONSTRAINT fk_sale_items_snackbox_version FOREIGN KEY (snackbox_version_id, snackbox_id)
        REFERENCES public.snackbox_versions (id, snackbox_id) ON DELETE RESTRICT,
    CONSTRAINT ck_sale_items_price_parent CHECK (
        product_id IS NOT NULL OR product_price_history_id IS NULL
    ),
    CONSTRAINT ck_sale_items_package_version CHECK (
        (snackbox_id IS NULL AND snackbox_version_id IS NULL AND composition_basis IS NULL)
        OR (snackbox_id IS NOT NULL AND snackbox_version_id IS NOT NULL AND composition_basis IS NOT NULL)
    ),
    CONSTRAINT ck_sale_items_1 CHECK (
        (product_id IS NOT NULL AND snackbox_id IS NULL)
        OR (product_id IS NULL AND snackbox_id IS NOT NULL)
    ),
    CONSTRAINT ck_sale_items_2 CHECK (quantity > 0),
    CONSTRAINT ck_sale_items_3 CHECK (
        unit_price >= 0 AND unit_hpp >= 0 AND packaging_cost_per_package >= 0
    ),
    CONSTRAINT ck_sale_items_4 CHECK (subtotal = quantity * unit_price),
    CONSTRAINT ck_sale_items_5 CHECK (hpp_total = quantity * unit_hpp),
    CONSTRAINT ck_sale_items_6 CHECK (product_id IS NULL OR packaging_cost_per_package = 0)
);

CREATE INDEX idx_sale_items_sale_id
    ON public.sale_items (sale_id);

CREATE INDEX idx_sale_items_product_id
    ON public.sale_items (product_id);

CREATE INDEX idx_sale_items_snackbox_id
    ON public.sale_items (snackbox_id);
-- migrate:down
DROP TABLE public.sale_items;
