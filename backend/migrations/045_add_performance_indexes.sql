CREATE INDEX idx_event_daily_stocks_stock_date_period
    ON public.event_daily_stocks (stock_date, period_id);

CREATE INDEX idx_products_public_catalog_name
    ON public.products (name, id)
    WHERE is_active = true
      AND is_published = true
      AND can_sell_individually = true;

CREATE INDEX idx_products_public_catalog_cat_name
    ON public.products (product_category_id, name, id)
    WHERE is_active = true
      AND is_published = true
      AND can_sell_individually = true;
-- migrate:down
DROP INDEX IF EXISTS public.idx_products_public_catalog_cat_name;
DROP INDEX IF EXISTS public.idx_products_public_catalog_name;
DROP INDEX IF EXISTS public.idx_event_daily_stocks_stock_date_period;
