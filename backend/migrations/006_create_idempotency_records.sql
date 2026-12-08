CREATE TYPE public.request_status AS ENUM (
    'PENDING',
    'SUCCEEDED',
    'FAILED'
);

CREATE TABLE public.idempotency_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_scope TEXT NOT NULL,
    action TEXT NOT NULL,
    key TEXT NOT NULL,
    request_hash TEXT NOT NULL,
    resource_id UUID,
    response_status INTEGER,
    resource_version BIGINT,
    state public.request_status NOT NULL DEFAULT 'PENDING',
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT uq_idempotency_actor_action_key UNIQUE (actor_scope, action, key),
    CONSTRAINT ck_idempotency_actor_scope CHECK (length(trim(actor_scope)) > 0),
    CONSTRAINT ck_idempotency_action CHECK (length(trim(action)) > 0),
    CONSTRAINT ck_idempotency_key CHECK (length(trim(key)) > 0),
    CONSTRAINT ck_idempotency_request_hash CHECK (length(trim(request_hash)) > 0),
    CONSTRAINT ck_idempotency_response_status CHECK (response_status IS NULL OR (response_status >= 100 AND response_status <= 599)),
    CONSTRAINT ck_idempotency_resource_version CHECK (resource_version IS NULL OR resource_version > 0),
    CONSTRAINT ck_idempotency_completed_state CHECK ((state = 'PENDING' AND completed_at IS NULL) OR (state IN ('SUCCEEDED', 'FAILED') AND completed_at IS NOT NULL))
);
-- migrate:down
DROP TABLE public.idempotency_records;
DROP TYPE public.request_status;
