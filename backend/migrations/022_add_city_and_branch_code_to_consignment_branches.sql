ALTER TABLE public.consignment_branches
    ADD COLUMN city TEXT,
    ADD COLUMN branch_code TEXT,
    ADD CONSTRAINT ck_consignment_branches_city_nonempty
        CHECK (city IS NULL OR length(trim(city)) > 0),
    ADD CONSTRAINT ck_consignment_branches_branch_code_nonempty
        CHECK (branch_code IS NULL OR length(trim(branch_code)) > 0);

CREATE UNIQUE INDEX uq_consignment_branches_partner_branch_code_ci
    ON public.consignment_branches (partner_id, lower(branch_code))
    WHERE branch_code IS NOT NULL;
-- migrate:down
DROP INDEX IF EXISTS public.uq_consignment_branches_partner_branch_code_ci;

ALTER TABLE public.consignment_branches
    DROP CONSTRAINT IF EXISTS ck_consignment_branches_branch_code_nonempty,
    DROP CONSTRAINT IF EXISTS ck_consignment_branches_city_nonempty,
    DROP COLUMN IF EXISTS branch_code,
    DROP COLUMN IF EXISTS city;
