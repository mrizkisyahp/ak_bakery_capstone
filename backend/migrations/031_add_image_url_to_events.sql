ALTER TABLE public.events
    ADD COLUMN image_url TEXT,
    ADD CONSTRAINT ck_events_image_url_nonempty
        CHECK (image_url IS NULL OR length(trim(image_url)) > 0);
-- migrate:down
ALTER TABLE public.events
    DROP CONSTRAINT IF EXISTS ck_events_image_url_nonempty,
    DROP COLUMN IF EXISTS image_url;