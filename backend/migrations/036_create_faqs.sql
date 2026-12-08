CREATE TABLE public.faqs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    question text NOT NULL,
    answer text NOT NULL,
    is_active boolean NOT NULL DEFAULT true,
    version bigint NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_faqs_question CHECK (length(trim(question)) > 0),
    CONSTRAINT ck_faqs_answer CHECK (length(trim(answer)) > 0),
    CONSTRAINT ck_faqs_version CHECK (version > 0)
);

-- migrate:down
DROP TABLE IF EXISTS public.faqs;
