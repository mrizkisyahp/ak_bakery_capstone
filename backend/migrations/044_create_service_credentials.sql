CREATE TABLE public.service_credentials (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    label TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    scope TEXT NOT NULL DEFAULT 'DS_READ',
    created_by UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    last_used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_service_credentials_label CHECK (length(trim(label)) > 0),
    CONSTRAINT ck_service_credentials_1 CHECK (scope = 'DS_READ'),
    CONSTRAINT ck_service_credentials_2 CHECK (expires_at > created_at)
);

CREATE INDEX idx_service_credentials_created_by
    ON public.service_credentials (created_by);

CREATE INDEX idx_service_credentials_active_expiry
    ON public.service_credentials (expires_at)
    WHERE revoked_at IS NULL;
-- migrate:down
DROP TABLE public.service_credentials;
