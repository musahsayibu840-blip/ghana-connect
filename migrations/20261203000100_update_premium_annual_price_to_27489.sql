-- LOVERS GH annual Premium price alignment.
-- Review before applying to the production database.
-- This migration updates exactly one active GHS price for premium_yearly.
-- It does not alter subscriptions, payment history, or monthly pricing.

DO $$
DECLARE
    v_count integer;
BEGIN
    SELECT count(*)
      INTO v_count
      FROM public.subscription_prices AS price
      JOIN public.subscription_plans AS plan ON plan.id = price.plan_id
     WHERE plan.plan_code = 'premium_yearly'
       AND plan.is_active = true
       AND price.currency = 'GHS'
       AND price.is_active = true;

    IF v_count <> 1 THEN
        RAISE EXCEPTION
          'Expected exactly one active GHS price for premium_yearly; found % rows. No price was changed.',
          v_count;
    END IF;

    UPDATE public.subscription_prices AS price
       SET amount_minor = 27489
      FROM public.subscription_plans AS plan
     WHERE plan.id = price.plan_id
       AND plan.plan_code = 'premium_yearly'
       AND plan.is_active = true
       AND price.currency = 'GHS'
       AND price.is_active = true;
END;
$$;
