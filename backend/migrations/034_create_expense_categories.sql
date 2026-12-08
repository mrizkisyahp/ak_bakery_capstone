CREATE TABLE public.expense_categories (
    version BIGINT NOT NULL DEFAULT 1,
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    report_treatment TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_expense_categories_version CHECK (version > 0),
    CONSTRAINT ck_expense_categories_1 CHECK (length(trim(name)) > 0),
    CONSTRAINT ck_expense_categories_report_treatment CHECK (
        report_treatment IS NULL
        OR report_treatment IN ('OPERATING_EXPENSE', 'COGS_PURCHASE', 'OWNER_DRAW_OR_PETTY_CASH')
    )
);

CREATE UNIQUE INDEX uq_expense_categories_name_ci
    ON public.expense_categories (lower(name));
-- migrate:down
DROP TABLE public.expense_categories;
