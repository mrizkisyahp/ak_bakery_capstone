ALTER TABLE public.users
    ADD CONSTRAINT ck_users_username_no_at CHECK (strpos(username, '@') = 0);
-- migrate:down
ALTER TABLE public.users
    DROP CONSTRAINT ck_users_username_no_at;
