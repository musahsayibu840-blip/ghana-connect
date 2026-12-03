-- LOVERS GH: manual Paystack subscription helpers (legacy project identifiers retained)
-- Additive migration. Does not drop tables or delete existing records.
-- Apply only after confirming the existing subscription table columns match
-- the schema documented in README/DEPLOYMENT-GUIDE.

CREATE OR REPLACE FUNCTION public.has_premium_access()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.user_subscriptions AS subscription
        WHERE subscription.user_id = auth.uid()
          AND subscription.status = 'active'
          AND subscription.current_period_end > now()
    );
$$;

GRANT EXECUTE ON FUNCTION public.has_premium_access() TO authenticated;

CREATE OR REPLACE FUNCTION public.expire_elapsed_subscriptions()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    affected_rows integer;
BEGIN
    UPDATE public.user_subscriptions
       SET status = 'expired', updated_at = now()
     WHERE status = 'active'
       AND current_period_end IS NOT NULL
       AND current_period_end <= now();

    GET DIAGNOSTICS affected_rows = ROW_COUNT;
    RETURN affected_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.expire_elapsed_subscriptions() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_elapsed_subscriptions() TO service_role;

CREATE OR REPLACE FUNCTION public.activate_subscription_after_paystack_payment(
    p_provider_reference text,
    p_paid_at timestamptz DEFAULT now()
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_payment public.subscription_payments%ROWTYPE;
    v_subscription public.user_subscriptions%ROWTYPE;
    v_interval text;
    v_expected_amount bigint;
    v_expected_currency text;
    v_period_start timestamptz;
    v_period_end timestamptz;
    v_payment_time timestamptz;
BEGIN
    IF p_provider_reference IS NULL OR length(trim(p_provider_reference)) = 0 THEN
        RAISE EXCEPTION 'Payment reference is required';
    END IF;

    v_payment_time := COALESCE(p_paid_at, now());

    SELECT * INTO v_payment
      FROM public.subscription_payments
     WHERE provider_reference = p_provider_reference
     FOR UPDATE;

    IF NOT FOUND THEN RAISE EXCEPTION 'Payment reference not found'; END IF;
    IF lower(v_payment.provider) <> 'paystack' THEN RAISE EXCEPTION 'Payment provider is not Paystack'; END IF;
    IF v_payment.status = 'success' THEN RETURN true; END IF;
    IF v_payment.status <> 'pending' THEN RAISE EXCEPTION 'Payment is not pending'; END IF;

    SELECT * INTO v_subscription
      FROM public.user_subscriptions
     WHERE id = v_payment.subscription_id
     FOR UPDATE;

    IF NOT FOUND THEN RAISE EXCEPTION 'Subscription record not found'; END IF;
    IF v_subscription.user_id <> v_payment.user_id THEN RAISE EXCEPTION 'Payment and subscription user do not match'; END IF;

    SELECT plan.billing_interval, price.amount_minor, price.currency
      INTO v_interval, v_expected_amount, v_expected_currency
      FROM public.subscription_prices AS price
      JOIN public.subscription_plans AS plan ON plan.id = price.plan_id
     WHERE price.id = COALESCE(v_payment.price_id, v_subscription.price_id)
       AND plan.id = v_subscription.plan_id
       AND price.is_active = true
       AND plan.is_active = true;

    IF NOT FOUND THEN RAISE EXCEPTION 'Active subscription price or plan not found'; END IF;
    IF v_payment.amount_minor <> v_expected_amount THEN RAISE EXCEPTION 'Payment amount does not match subscription price'; END IF;
    IF upper(v_payment.currency) <> upper(v_expected_currency) THEN RAISE EXCEPTION 'Payment currency does not match subscription price'; END IF;
    IF upper(v_expected_currency) <> 'GHS' THEN RAISE EXCEPTION 'Unexpected subscription currency'; END IF;
    IF v_interval NOT IN ('monthly', 'yearly') THEN RAISE EXCEPTION 'Unsupported billing interval'; END IF;

    -- Early manual renewal starts after the existing paid-through date.
    -- Expired/new subscriptions start at the verified payment time.
    v_period_start := GREATEST(v_payment_time, COALESCE(v_subscription.current_period_end, v_payment_time));
    IF v_interval = 'monthly' THEN
        v_period_end := v_period_start + interval '1 month';
    ELSE
        v_period_end := v_period_start + interval '1 year';
    END IF;

    UPDATE public.subscription_payments
       SET status = 'success', paid_at = v_payment_time
     WHERE id = v_payment.id;

    UPDATE public.user_subscriptions
       SET status = 'active',
           provider = 'paystack',
           started_at = COALESCE(started_at, v_payment_time),
           current_period_start = v_period_start,
           current_period_end = v_period_end,
           cancel_at_period_end = false,
           cancelled_at = NULL,
           updated_at = now()
     WHERE id = v_subscription.id;

    RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.activate_subscription_after_paystack_payment(text, timestamptz)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.activate_subscription_after_paystack_payment(text, timestamptz)
TO service_role;
