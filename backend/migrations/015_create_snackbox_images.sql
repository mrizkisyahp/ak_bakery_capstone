CREATE TABLE public.snackbox_images (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    snackbox_id UUID NOT NULL REFERENCES public.snackboxes(id) ON DELETE RESTRICT,
    url TEXT NOT NULL,
    public_id TEXT,
    position INTEGER NOT NULL,
    is_primary BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_snackbox_images_1 CHECK (position >= 0),
    CONSTRAINT ck_snackbox_images_url CHECK (length(trim(url)) > 0),
    CONSTRAINT uq_snackbox_images_snackbox_position UNIQUE (snackbox_id, position)
);

CREATE UNIQUE INDEX uq_snackbox_images_primary
    ON public.snackbox_images (snackbox_id)
    WHERE is_primary = true;
-- migrate:down
DROP TABLE public.snackbox_images;
