CREATE TABLE user_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    token TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    last_seen_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_user_sessions_1 CHECK (expires_at > created_at)
);

CREATE INDEX idx_user_sessions_user_revoked ON user_sessions(user_id, revoked_at);
-- migrate:down
DROP TABLE public.user_sessions;
