CREATE TYPE public.payment_method AS ENUM (
    'TUNAI',
    'QRIS',
    'TRANSFER'
);

CREATE TYPE public.financial_status AS ENUM (
    'POSTED',
    'VOID'
);

CREATE TYPE public.timing_basis AS ENUM (
    'EXACT',
    'DATE_ONLY'
);

CREATE TABLE public.sales (
    entry_mode TEXT NOT NULL,
    entry_reason TEXT,
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    channel_id UUID NOT NULL REFERENCES public.sales_channels(id) ON DELETE RESTRICT,
    branch_id UUID REFERENCES public.consignment_branches(id) ON DELETE RESTRICT,
    period_id UUID REFERENCES public.event_periods(id) ON DELETE RESTRICT,
    transaction_date DATE NOT NULL,
    transaction_at TIMESTAMPTZ,
    timing_basis public.timing_basis NOT NULL,
    payment_method public.payment_method NOT NULL,
    customer_name TEXT,
    customer_whatsapp TEXT,
    total_amount NUMERIC(18, 2) NOT NULL,
    status public.financial_status NOT NULL DEFAULT 'POSTED',
    version BIGINT NOT NULL DEFAULT 1,
    created_by UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    voided_by UUID REFERENCES public.users(id) ON DELETE RESTRICT,
    voided_at TIMESTAMPTZ,
    void_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_sales_posted_void_fields CHECK (
        (status = 'POSTED' AND voided_by IS NULL AND voided_at IS NULL AND void_reason IS NULL)
        OR status = 'VOID'
    ),
    CONSTRAINT ck_sales_1 CHECK (total_amount >= 0),
    CONSTRAINT ck_sales_2 CHECK (branch_id IS NULL OR period_id IS NULL),
    CONSTRAINT ck_sales_3 CHECK (
        (timing_basis = 'EXACT' AND transaction_at IS NOT NULL)
        OR (timing_basis = 'DATE_ONLY' AND transaction_at IS NULL)
    ),
    CONSTRAINT ck_sales_4 CHECK (version > 0),
    CONSTRAINT ck_sales_5 CHECK (
        status <> 'VOID'
        OR (
            voided_by IS NOT NULL
            AND voided_at IS NOT NULL
            AND void_reason IS NOT NULL
            AND length(trim(void_reason)) > 0
        )
    )
);

CREATE INDEX idx_sales_transaction_date_status
    ON public.sales (transaction_date, status);

CREATE INDEX idx_sales_channel_transaction_date
    ON public.sales (channel_id, transaction_date);

CREATE INDEX idx_sales_period_transaction_date
    ON public.sales (period_id, transaction_date);

CREATE INDEX idx_sales_branch_transaction_date
    ON public.sales (branch_id, transaction_date);

CREATE INDEX idx_sales_created_by
    ON public.sales (created_by);
-- migrate:down
DROP TABLE public.sales;
DROP TYPE public.timing_basis;
DROP TYPE public.financial_status;
DROP TYPE public.payment_method;
