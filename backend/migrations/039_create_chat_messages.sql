CREATE TYPE public.chat_role AS ENUM ('USER', 'ASSISTANT');

CREATE TABLE public.chat_messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id uuid NOT NULL REFERENCES public.chat_sessions(id) ON DELETE CASCADE,
    role public.chat_role NOT NULL,
    content text NOT NULL,
    reply_to_id uuid REFERENCES public.chat_messages(id) ON DELETE SET NULL,
    model_name text,
    intent text,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_chat_messages_content CHECK (length(trim(content)) > 0),
    CONSTRAINT ck_chat_messages_no_self_reply CHECK (reply_to_id IS NULL OR reply_to_id <> id)
);

CREATE INDEX idx_chat_messages_session_created
    ON public.chat_messages (session_id, created_at);

CREATE INDEX idx_chat_messages_created_at
    ON public.chat_messages (created_at);

CREATE INDEX idx_chat_messages_reply_to
    ON public.chat_messages (reply_to_id)
    WHERE reply_to_id IS NOT NULL;

-- migrate:down
DROP TABLE IF EXISTS public.chat_messages;
DROP TYPE IF EXISTS public.chat_role;
