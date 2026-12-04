CREATE TYPE user_role as ENUM (
    'SUPERADMIN',
    'ADMIN',
    'SPG'
);

CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    full_name TEXT NOT NULL,
    username TEXT NOT NULL,
    email TEXT NOT NULL,
    password TEXT NOT NULL,
    phone_number TEXT NOT NULL,
    address TEXT NOT NULL,
    role user_role NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    must_change_password BOOLEAN NOT NULL DEFAULT true,
    version BIGINT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_users_version CHECK (version > 0),
    CONSTRAINT ck_users_1 CHECK (length(trim(username)) > 0),
    CONSTRAINT ck_users_2 CHECK (length(trim(email)) > 0)
);

CREATE UNIQUE INDEX uq_users_username_ci ON users (lower(username));
CREATE UNIQUE INDEX uq_users_email_ci ON users (lower(email));
-- migrate:down
DROP TABLE public.users;
DROP TYPE public.user_role;