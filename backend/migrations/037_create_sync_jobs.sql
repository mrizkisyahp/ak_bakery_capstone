CREATE TYPE public.sync_operation AS ENUM ('UPSERT', 'DELETE');
CREATE TYPE public.sync_job_status AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');

CREATE TABLE public.sync_jobs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entity_type text NOT NULL,
    entity_id uuid NOT NULL,
    operation public.sync_operation NOT NULL,
    entity_version bigint,
    status public.sync_job_status NOT NULL DEFAULT 'PENDING',
    attempt_count integer NOT NULL DEFAULT 0,
    next_retry_at timestamptz,
    locked_until timestamptz,
    last_error text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_sync_jobs_entity UNIQUE (entity_type, entity_id),
    CONSTRAINT ck_sync_jobs_entity_type CHECK (length(trim(entity_type)) > 0),
    CONSTRAINT ck_sync_jobs_entity_version CHECK (entity_version IS NULL OR entity_version > 0),
    CONSTRAINT ck_sync_jobs_attempt_count CHECK (attempt_count >= 0)
);

CREATE INDEX idx_sync_jobs_pending_retry
    ON public.sync_jobs (next_retry_at)
    WHERE status = 'PENDING';

CREATE INDEX idx_sync_jobs_processing_lock
    ON public.sync_jobs (locked_until)
    WHERE status = 'PROCESSING';

-- migrate:down
DROP TABLE IF EXISTS public.sync_jobs;
DROP TYPE IF EXISTS public.sync_job_status;
DROP TYPE IF EXISTS public.sync_operation;
