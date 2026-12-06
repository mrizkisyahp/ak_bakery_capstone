CREATE TABLE public.chat_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    token_hash text NOT NULL,
    last_activity_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_chat_sessions_token_hash UNIQUE (token_hash),
    CONSTRAINT ck_chat_sessions_token_hash CHECK (length(trim(token_hash)) > 0),
    CONSTRAINT ck_chat_sessions_expires_at CHECK (expires_at IS NULL OR expires_at > created_at)
);

CREATE INDEX idx_chat_sessions_expires_at
    ON public.chat_sessions (expires_at)
    WHERE expires_at IS NOT NULL;

CREATE INDEX idx_chat_sessions_last_activity
    ON public.chat_sessions (last_activity_at DESC);

-- migrate:down
DROP TABLE IF EXISTS public.chat_sessions;
