CREATE TABLE public.website_settings (
    version bigint NOT NULL DEFAULT 1,
    key text PRIMARY KEY,
    value jsonb NOT NULL,
    updated_by uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    updated_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT ck_website_settings_version CHECK (version > 0),
    CONSTRAINT ck_website_settings_key CHECK (length(trim(key)) > 0)
);

-- migrate:down
DROP TABLE IF EXISTS public.website_settings;
