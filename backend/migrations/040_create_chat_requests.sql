CREATE TABLE public.chat_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id uuid NOT NULL REFERENCES public.chat_sessions(id) ON DELETE CASCADE,
    user_message_id uuid NOT NULL REFERENCES public.chat_messages(id) ON DELETE CASCADE,
    request_key text NOT NULL,
    status public.request_status NOT NULL DEFAULT 'PENDING',
    error_code text,
    finished_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_chat_requests_session_key UNIQUE (session_id, request_key),
    CONSTRAINT ck_chat_requests_request_key CHECK (length(trim(request_key)) > 0),
    CONSTRAINT ck_chat_requests_finished_state CHECK (
        (status = 'PENDING' AND finished_at IS NULL AND error_code IS NULL)
        OR (status = 'SUCCEEDED' AND finished_at IS NOT NULL AND error_code IS NULL)
        OR (status = 'FAILED' AND finished_at IS NOT NULL AND error_code IS NOT NULL AND length(trim(error_code)) > 0)
    )
);

CREATE INDEX idx_chat_requests_user_message
    ON public.chat_requests (user_message_id);

CREATE INDEX idx_chat_requests_session_created
    ON public.chat_requests (session_id, created_at DESC);

CREATE INDEX idx_chat_requests_status_created
    ON public.chat_requests (status, created_at DESC);

-- migrate:down
DROP TABLE IF EXISTS public.chat_requests;
