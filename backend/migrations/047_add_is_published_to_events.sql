ALTER TABLE public.events
    ADD COLUMN is_published BOOLEAN NOT NULL DEFAULT false;
-- migrate:down
ALTER TABLE public.events
    DROP COLUMN IF EXISTS is_published;
