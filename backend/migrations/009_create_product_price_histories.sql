CREATE TABLE public.product_price_histories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
    retail_price NUMERIC(15,2) NOT NULL,
    hpp NUMERIC(15,2) NOT NULL,
    effective_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    changed_by UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT ck_product_price_histories_1 CHECK (retail_price >= 0),
    CONSTRAINT ck_product_price_histories_2 CHECK (hpp >= 0),
    CONSTRAINT uq_product_price_histories_id_product UNIQUE (id, product_id),
    CONSTRAINT uq_product_price_histories_product_effective UNIQUE (product_id, effective_at)
);

CREATE FUNCTION public.record_product_price_history()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_actor_raw TEXT;
    v_actor_id UUID;
    v_effective_at TIMESTAMPTZ;
    v_last_effective_at TIMESTAMPTZ;
BEGIN
    IF TG_OP = 'UPDATE' AND NOT (
        NEW.retail_price IS DISTINCT FROM OLD.retail_price
        OR NEW.hpp IS DISTINCT FROM OLD.hpp
    ) THEN
        RETURN NEW;
    END IF;

    v_actor_raw := NULLIF(trim(COALESCE(current_setting('app.current_actor_id', true), '')), '');
    IF v_actor_raw IS NULL THEN
        RAISE EXCEPTION 'Actor transaksi (app.current_actor_id) wajib diisi saat mencatat histori harga produk.'
            USING ERRCODE = '22023';
    END IF;

    v_actor_id := v_actor_raw::uuid;
    v_effective_at := now();

    SELECT max(effective_at)
    INTO v_last_effective_at
    FROM public.product_price_histories
    WHERE product_id = NEW.id;

    IF v_last_effective_at IS NOT NULL AND v_effective_at <= v_last_effective_at THEN
        v_effective_at := GREATEST(clock_timestamp(), v_last_effective_at + interval '1 microsecond');
    END IF;

    INSERT INTO public.product_price_histories (
        product_id,
        retail_price,
        hpp,
        effective_at,
        changed_by
    )
    VALUES (
        NEW.id,
        NEW.retail_price,
        NEW.hpp,
        v_effective_at,
        v_actor_id
    );

    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_products_price_history_insert
AFTER INSERT ON public.products
FOR EACH ROW
EXECUTE FUNCTION public.record_product_price_history();

CREATE TRIGGER trg_products_price_history_update
AFTER UPDATE OF retail_price, hpp ON public.products
FOR EACH ROW
WHEN (NEW.retail_price IS DISTINCT FROM OLD.retail_price OR NEW.hpp IS DISTINCT FROM OLD.hpp)
EXECUTE FUNCTION public.record_product_price_history();
-- migrate:down
DROP TRIGGER IF EXISTS trg_products_price_history_update ON public.products;
DROP TRIGGER IF EXISTS trg_products_price_history_insert ON public.products;
DROP FUNCTION IF EXISTS public.record_product_price_history();
DROP TABLE public.product_price_histories;
