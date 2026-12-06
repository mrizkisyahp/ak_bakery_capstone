CREATE TABLE public.expenses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category_id UUID NOT NULL REFERENCES public.expense_categories(id) ON DELETE RESTRICT,
    transaction_date DATE NOT NULL,
    amount NUMERIC(18, 2) NOT NULL,
    payment_method public.payment_method NOT NULL,
    description TEXT,
    period_id UUID REFERENCES public.event_periods(id) ON DELETE RESTRICT,
    branch_id UUID REFERENCES public.consignment_branches(id) ON DELETE RESTRICT,
    status public.financial_status NOT NULL DEFAULT 'POSTED',
    version BIGINT NOT NULL DEFAULT 1,
    created_by UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    voided_by UUID REFERENCES public.users(id) ON DELETE RESTRICT,
    voided_at TIMESTAMPTZ,
    void_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_expenses_posted_void_fields CHECK (
        (status = 'POSTED' AND voided_by IS NULL AND voided_at IS NULL AND void_reason IS NULL)
        OR status = 'VOID'
    ),
    CONSTRAINT ck_expenses_1 CHECK (amount > 0),
    CONSTRAINT ck_expenses_2 CHECK (period_id IS NULL OR branch_id IS NULL),
    CONSTRAINT ck_expenses_3 CHECK (version > 0),
    CONSTRAINT ck_expenses_4 CHECK (
        status <> 'VOID'
        OR (
            voided_by IS NOT NULL
            AND voided_at IS NOT NULL
            AND void_reason IS NOT NULL
            AND length(trim(void_reason)) > 0
        )
    )
);

CREATE INDEX idx_expenses_transaction_date_status
    ON public.expenses (transaction_date, status);

CREATE INDEX idx_expenses_category_id
    ON public.expenses (category_id);

CREATE INDEX idx_expenses_period_id
    ON public.expenses (period_id);

CREATE INDEX idx_expenses_branch_id
    ON public.expenses (branch_id);
-- migrate:down
DROP TABLE public.expenses;
