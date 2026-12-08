CREATE TABLE public.stock_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    daily_stock_id UUID NOT NULL REFERENCES public.event_daily_stocks(id) ON DELETE RESTRICT,
    delivery_item_id UUID REFERENCES public.stock_delivery_items(id) ON DELETE RESTRICT,
    sale_id UUID,
    action TEXT NOT NULL,
    initial_before INTEGER NOT NULL,
    initial_after INTEGER NOT NULL,
    available_before INTEGER NOT NULL,
    available_after INTEGER NOT NULL,
    actor_id UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    reason TEXT,
    occurred_at TIMESTAMPTZ NOT NULL,
    operation_key TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_stock_history_1 CHECK (initial_before >= 0 AND initial_after >= 0),
    CONSTRAINT ck_stock_history_2 CHECK (available_before >= 0 AND available_after >= 0)
);

CREATE UNIQUE INDEX uq_stock_history_operation_daily_stock
    ON public.stock_history (operation_key, daily_stock_id);

CREATE INDEX idx_stock_history_daily_stock_occurred_at
    ON public.stock_history (daily_stock_id, occurred_at);

CREATE INDEX idx_stock_history_sale_id
    ON public.stock_history (sale_id);
-- migrate:down
DROP TABLE public.stock_history;
