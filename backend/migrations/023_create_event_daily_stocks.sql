CREATE TABLE public.event_daily_stocks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    period_id UUID NOT NULL REFERENCES public.event_periods(id) ON DELETE RESTRICT,
    stock_date DATE NOT NULL,
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
    initial_stock INTEGER NOT NULL DEFAULT 0,
    real_time_stock INTEGER NOT NULL DEFAULT 0,
    version BIGINT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_event_daily_stocks_1 CHECK (initial_stock >= 0),
    CONSTRAINT ck_event_daily_stocks_2 CHECK (real_time_stock >= 0),
    CONSTRAINT ck_event_daily_stocks_3 CHECK (version > 0)
);

CREATE UNIQUE INDEX uq_event_daily_stocks_period_date_product
    ON public.event_daily_stocks (period_id, stock_date, product_id);

CREATE INDEX idx_event_daily_stocks_product_id
    ON public.event_daily_stocks (product_id);
-- migrate:down
DROP TABLE public.event_daily_stocks;
