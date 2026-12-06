CREATE TABLE public.incomes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category_id UUID NOT NULL REFERENCES public.income_categories(id) ON DELETE RESTRICT,
    transaction_date DATE NOT NULL,
    amount NUMERIC(18, 2) NOT NULL,
    payment_method public.payment_method NOT NULL,
    description TEXT,
    status public.financial_status NOT NULL DEFAULT 'POSTED',
    version BIGINT NOT NULL DEFAULT 1,
    created_by UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    voided_by UUID REFERENCES public.users(id) ON DELETE RESTRICT,
    voided_at TIMESTAMPTZ,
    void_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_incomes_posted_void_fields CHECK (
        (status = 'POSTED' AND voided_by IS NULL AND voided_at IS NULL AND void_reason IS NULL)
        OR status = 'VOID'
    ),
    CONSTRAINT ck_incomes_1 CHECK (amount > 0),
    CONSTRAINT ck_incomes_2 CHECK (version > 0),
    CONSTRAINT ck_incomes_3 CHECK (
        status <> 'VOID'
        OR (
            voided_by IS NOT NULL
            AND voided_at IS NOT NULL
            AND void_reason IS NOT NULL
            AND length(trim(void_reason)) > 0
        )
    )
);

CREATE INDEX idx_incomes_transaction_date_status
    ON public.incomes (transaction_date, status);

CREATE INDEX idx_incomes_category_id
    ON public.incomes (category_id);
-- migrate:down
DROP TABLE public.incomes;
