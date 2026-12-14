ALTER TABLE public.feedbacks
    ADD COLUMN organization VARCHAR(120),
    ADD CONSTRAINT ck_feedbacks_organization
        CHECK (organization IS NULL OR length(trim(organization)) > 0);

-- migrate:down
ALTER TABLE public.feedbacks
    DROP CONSTRAINT IF EXISTS ck_feedbacks_organization,
    DROP COLUMN IF EXISTS organization;
