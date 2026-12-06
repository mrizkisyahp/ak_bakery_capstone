ALTER TABLE public.stock_history
    ADD CONSTRAINT fk_stock_history_sale_id
    FOREIGN KEY (sale_id) REFERENCES public.sales(id) ON DELETE RESTRICT;
-- migrate:down
ALTER TABLE public.stock_history
    DROP CONSTRAINT fk_stock_history_sale_id;
