CREATE TABLE public.sale_item_components (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sale_item_id UUID NOT NULL REFERENCES public.sale_items(id) ON DELETE RESTRICT,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
    quantity_per_package INTEGER NOT NULL,
    unit_hpp NUMERIC(15, 2) NOT NULL,
    price_history_id UUID,
    hpp_basis TEXT NOT NULL,

    CONSTRAINT fk_sale_item_components_price_history FOREIGN KEY (price_history_id, product_id)
        REFERENCES public.product_price_histories (id, product_id) ON DELETE RESTRICT,
    CONSTRAINT ck_sale_item_components_1 CHECK (quantity_per_package > 0),
    CONSTRAINT ck_sale_item_components_2 CHECK (unit_hpp >= 0)
);

CREATE UNIQUE INDEX uq_sale_item_components_item_product
    ON public.sale_item_components (sale_item_id, product_id);

CREATE INDEX idx_sale_item_components_product_id
    ON public.sale_item_components (product_id);
-- migrate:down
DROP TABLE public.sale_item_components;
