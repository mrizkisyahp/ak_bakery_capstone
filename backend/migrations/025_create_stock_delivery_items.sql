CREATE TYPE public.delivery_status AS ENUM (
    'IN_TRANSIT',
    'NEEDS_REVIEW',
    'RECEIVED',
    'CANCELLED'
);

CREATE TABLE public.stock_delivery_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    delivery_id UUID NOT NULL REFERENCES public.stock_deliveries(id) ON DELETE RESTRICT,
    daily_stock_id UUID NOT NULL REFERENCES public.event_daily_stocks(id) ON DELETE RESTRICT,
    quantity INTEGER NOT NULL,
    status public.delivery_status NOT NULL DEFAULT 'IN_TRANSIT',
    reported_quantity INTEGER,
    review_note TEXT,
    received_on DATE,
    received_at TIMESTAMPTZ,
    confirmed_by UUID REFERENCES public.users(id) ON DELETE RESTRICT,
    confirmed_at TIMESTAMPTZ,
    confirmation_reason TEXT,
    cancelled_by UUID REFERENCES public.users(id) ON DELETE RESTRICT,
    cancelled_at TIMESTAMPTZ,
    cancel_reason TEXT,
    version BIGINT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_stock_delivery_items_1 CHECK (quantity > 0),
    CONSTRAINT ck_stock_delivery_items_2 CHECK (version > 0),
    CONSTRAINT ck_stock_delivery_items_3 CHECK (reported_quantity IS NULL OR reported_quantity >= 0),
    CONSTRAINT ck_stock_delivery_items_4 CHECK (
        status <> 'NEEDS_REVIEW'
        OR (review_note IS NOT NULL AND length(trim(review_note)) > 0)
    ),
    CONSTRAINT ck_stock_delivery_items_5 CHECK (
        status <> 'RECEIVED'
        OR (received_on IS NOT NULL AND confirmed_by IS NOT NULL AND confirmed_at IS NOT NULL)
    ),
    CONSTRAINT ck_stock_delivery_items_6 CHECK (
        status <> 'CANCELLED'
        OR (
            cancelled_by IS NOT NULL
            AND cancelled_at IS NOT NULL
            AND cancel_reason IS NOT NULL
            AND length(trim(cancel_reason)) > 0
        )
    )
);

CREATE UNIQUE INDEX uq_stock_delivery_items_delivery_daily_stock
    ON public.stock_delivery_items (delivery_id, daily_stock_id);

CREATE INDEX idx_stock_delivery_items_daily_stock_status
    ON public.stock_delivery_items (daily_stock_id, status);
-- migrate:down
DROP TABLE public.stock_delivery_items;
DROP TYPE public.delivery_status;
