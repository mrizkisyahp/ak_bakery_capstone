CREATE TABLE public.audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id UUID REFERENCES public.users(id) ON DELETE RESTRICT,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id UUID NOT NULL,
    before_data JSONB,
    after_data JSONB,
    reason TEXT,
    operation_id UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_audit_logs_action CHECK (length(trim(action)) > 0),
    CONSTRAINT ck_audit_logs_entity_type CHECK (length(trim(entity_type)) > 0)
);

CREATE INDEX idx_audit_logs_entity_created ON public.audit_logs (entity_type, entity_id, created_at);
CREATE INDEX idx_audit_logs_actor_created ON public.audit_logs (actor_id, created_at);
CREATE INDEX idx_audit_logs_operation_id ON public.audit_logs (operation_id);
CREATE INDEX idx_audit_logs_created_at_id ON public.audit_logs (created_at DESC, id DESC);
-- migrate:down
DROP TABLE public.audit_logs;
