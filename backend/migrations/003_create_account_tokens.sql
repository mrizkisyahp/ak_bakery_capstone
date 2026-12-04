CREATE TYPE account_token_purpose as ENUM (
    'PASSWORD_RESET'
);

CREATE TABLE account_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    purpose account_token_purpose NOT NULL,
    target_email TEXT NOT NULL,
    token TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_account_tokens_1 CHECK (expires_at > created_at)
);

CREATE INDEX idx_account_tokens_user_id ON account_tokens (user_id);
-- migrate:down
DROP TABLE public.account_tokens;
DROP TYPE public.account_token_purpose;