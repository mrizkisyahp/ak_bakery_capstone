CREATE TABLE public.stock_deliveries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    period_id UUID NOT NULL REFERENCES public.event_periods(id) ON DELETE RESTRICT,
    sent_by UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    sent_at TIMESTAMPTZ NOT NULL,
    dispatch_note TEXT,
    version BIGINT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_stock_deliveries_1 CHECK (version > 0)
);

CREATE INDEX idx_stock_deliveries_period_sent_at
    ON public.stock_deliveries (period_id, sent_at);
-- migrate:down
DROP TABLE public.stock_deliveries;
