CREATE TABLE public.forecast_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scope_key TEXT NOT NULL,
    as_of_date DATE NOT NULL,
    target_week_start DATE NOT NULL,
    partner_id UUID,
    input_hash CHAR(64) NOT NULL,
    model_name TEXT,
    model_version TEXT,
    payload JSONB NOT NULL,
    generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT uq_forecast_snapshots_scope_hash UNIQUE (scope_key, input_hash),
    CONSTRAINT ck_forecast_snapshots_scope_key CHECK (length(trim(scope_key)) > 0),
    CONSTRAINT ck_forecast_snapshots_input_hash CHECK (input_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT ck_forecast_snapshots_payload_obj CHECK (jsonb_typeof(payload) = 'object')
);

CREATE INDEX idx_forecast_snapshots_scope_generated
    ON public.forecast_snapshots (scope_key, generated_at DESC, id DESC);
-- migrate:down
DROP TABLE IF EXISTS public.forecast_snapshots;
