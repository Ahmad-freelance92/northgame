-- Existing USD invoices retain their original accounting and entitlements.
ALTER TABLE public.games ADD COLUMN price_idr integer CHECK (price_idr = 0 OR price_idr BETWEEN 10000 AND 100000000);
UPDATE public.games SET price_idr = 0 WHERE price_usd = 0;
ALTER TABLE public.creator_payout_accounts ADD COLUMN activation_paid_at timestamptz;

CREATE TABLE public.xendit_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id uuid NOT NULL REFERENCES public.games(id),
  subscriber_id uuid NOT NULL REFERENCES auth.users(id),
  creator_id uuid NOT NULL REFERENCES auth.users(id),
  amount integer NOT NULL CHECK (amount > 0),
  status text NOT NULL DEFAULT 'creating' CHECK (status IN ('creating', 'pending', 'active', 'closed')),
  checkout_url text,
  provider_session_id text,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '30 minutes',
  provider_plan_id text UNIQUE
);

CREATE UNIQUE INDEX xendit_subscription_open_idx ON public.xendit_subscriptions (subscriber_id, game_id)
WHERE status <> 'closed';

CREATE TABLE public.xendit_subscription_cycles (
  id text PRIMARY KEY,
  subscription_id uuid NOT NULL REFERENCES public.xendit_subscriptions(id),
  amount integer NOT NULL CHECK (amount > 0),
  platform_amount integer GENERATED ALWAYS AS (amount / 5) STORED,
  creator_amount integer GENERATED ALWAYS AS (amount - amount / 5) STORED,
  access_until timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX xendit_cycles_subscription_idx ON public.xendit_subscription_cycles (subscription_id, access_until);
CREATE INDEX xendit_subscriptions_creator_idx ON public.xendit_subscriptions (creator_id);

CREATE TABLE public.creator_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL REFERENCES auth.users(id),
  amount bigint NOT NULL CHECK (amount > 0),
  bank_code text NOT NULL,
  account_holder text NOT NULL,
  account_number text NOT NULL,
  account_saved_at timestamptz NOT NULL,
  provider_id text UNIQUE,
  checked_at timestamptz,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'submitted', 'paid', 'failed', 'reversed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX creator_payout_in_flight_idx ON public.creator_payouts (creator_id)
WHERE status IN ('queued', 'submitted');
CREATE INDEX creator_payout_owner_idx ON public.creator_payouts (creator_id, created_at DESC);

ALTER TABLE public.xendit_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.xendit_subscription_cycles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creator_payouts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.xendit_subscriptions, public.xendit_subscription_cycles, public.creator_payouts
FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, UPDATE ON public.xendit_subscriptions, public.creator_payouts TO service_role;

CREATE FUNCTION public.begin_xendit_subscription(p_subscriber uuid, p_game uuid, p_request uuid)
RETURNS public.xendit_subscriptions
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  game public.games;
  plan public.xendit_subscriptions;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_subscriber::text || p_game::text, 0));
  UPDATE public.xendit_subscriptions SET status = 'closed'
    WHERE subscriber_id = p_subscriber AND game_id = p_game
      AND status = 'creating' AND expires_at < now() - interval '5 minutes';
  SELECT * INTO plan FROM public.xendit_subscriptions
    WHERE subscriber_id = p_subscriber AND game_id = p_game AND status <> 'closed';
  IF FOUND THEN RETURN plan; END IF;
  SELECT * INTO game FROM public.games
    WHERE id = p_game AND published AND price_idr > 0 AND creator_id IS NOT NULL;
  IF NOT FOUND OR game.creator_id = p_subscriber THEN
    RAISE EXCEPTION 'Game is unavailable for checkout';
  END IF;
  INSERT INTO public.xendit_subscriptions (id, game_id, subscriber_id, creator_id, amount)
    VALUES (p_request, p_game, p_subscriber, game.creator_id, game.price_idr)
    RETURNING * INTO plan;
  RETURN plan;
END;
$$;

CREATE FUNCTION public.record_xendit_cycle(p_ref uuid, p_plan text, p_cycle text, p_amount integer, p_scheduled timestamptz)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  plan public.xendit_subscriptions;
BEGIN
  SELECT * INTO plan FROM public.xendit_subscriptions WHERE id = p_ref FOR UPDATE;
  IF NOT FOUND OR plan.amount <> p_amount
    OR (plan.provider_plan_id IS NOT NULL AND plan.provider_plan_id <> p_plan) THEN
    RAISE EXCEPTION 'Subscription details do not match payment';
  END IF;
  UPDATE public.xendit_subscriptions SET
    provider_plan_id = p_plan,
    status = CASE WHEN status = 'closed' THEN status ELSE 'active' END
    WHERE id = p_ref;
  INSERT INTO public.xendit_subscription_cycles (id, subscription_id, amount, access_until)
    VALUES (p_cycle, p_ref, p_amount, p_scheduled + interval '1 month')
    ON CONFLICT (id) DO NOTHING;
END;
$$;

CREATE OR REPLACE FUNCTION public.has_game_subscription(p_game uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.game_subscription_payments
    WHERE subscriber_id = (SELECT auth.uid()) AND game_id = p_game AND access_until > now()
    UNION ALL
    SELECT 1 FROM public.xendit_subscriptions s JOIN public.xendit_subscription_cycles c ON c.subscription_id = s.id
    WHERE s.subscriber_id = (SELECT auth.uid()) AND s.game_id = p_game AND c.access_until > now()
  );
$$;

CREATE FUNCTION public.creator_idr_revenue()
RETURNS TABLE (game_id uuid, title text, price_idr integer, editable boolean, active_subscribers bigint, gross_idr bigint, creator_idr bigint, platform_idr bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  WITH my_games AS (
    SELECT id FROM public.games WHERE creator_id = (SELECT auth.uid())
    UNION
    SELECT game_id FROM public.xendit_subscriptions WHERE creator_id = (SELECT auth.uid())
  )
  SELECT g.id, g.title, g.price_idr, coalesce(g.creator_id = (SELECT auth.uid()), false),
    count(DISTINCT s.subscriber_id) FILTER (WHERE c.access_until > now()),
    coalesce(sum(c.amount), 0), coalesce(sum(c.creator_amount), 0), coalesce(sum(c.platform_amount), 0)
  FROM my_games m JOIN public.games g ON g.id = m.id
  LEFT JOIN public.xendit_subscriptions s ON s.game_id = g.id AND s.creator_id = (SELECT auth.uid())
  LEFT JOIN public.xendit_subscription_cycles c ON c.subscription_id = s.id
  GROUP BY g.id, g.title ORDER BY g.title, g.id;
$$;

CREATE FUNCTION public.creator_idr_balance(p_creator uuid)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT coalesce((
    SELECT sum(c.creator_amount) FROM public.xendit_subscription_cycles c
    JOIN public.xendit_subscriptions s ON s.id = c.subscription_id
    WHERE s.creator_id = p_creator
  ), 0) - coalesce((
    SELECT sum(p.amount) FROM public.creator_payouts p
    WHERE p.creator_id = p_creator AND p.status IN ('queued', 'submitted', 'paid')
  ), 0) - CASE WHEN EXISTS (
    SELECT 1 FROM public.creator_payout_accounts a WHERE a.creator_id = p_creator AND a.activation_paid_at IS NOT NULL
  ) THEN 10000 ELSE 0 END;
$$;

CREATE FUNCTION public.creator_wallet()
RETURNS TABLE (balance bigint, bank_code text, last_digits text, activation_paid boolean, payout_history jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT public.creator_idr_balance(u.id), a.bank_code, right(a.account_number, 4), a.activation_paid_at IS NOT NULL,
    coalesce((SELECT jsonb_agg(to_jsonb(h) ORDER BY h.created_at DESC) FROM (
      SELECT id, amount, status, created_at FROM public.creator_payouts
      WHERE creator_id = u.id ORDER BY created_at DESC LIMIT 20
    ) h), '[]'::jsonb)
  FROM (SELECT auth.uid() AS id) u
  LEFT JOIN public.creator_payout_accounts a ON a.creator_id = u.id;
$$;

CREATE FUNCTION public.prepare_creator_payouts(p_minimum integer)
RETURNS SETOF public.creator_payouts
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  account public.creator_payout_accounts;
  balance bigint;
BEGIN
  IF p_minimum IS NULL OR p_minimum NOT BETWEEN 10000 AND 50000000 THEN RAISE EXCEPTION 'Invalid payout minimum'; END IF;
  FOR account IN
    SELECT a.* FROM public.creator_payout_accounts a
    WHERE NOT EXISTS (
      SELECT 1 FROM public.creator_payouts p WHERE p.creator_id = a.creator_id
        AND (p.status IN ('queued', 'submitted') OR (
          p.status IN ('failed', 'reversed') AND p.account_saved_at = a.saved_at
          AND p.created_at = (SELECT max(old.created_at) FROM public.creator_payouts old WHERE old.creator_id = a.creator_id)
        ))
    )
    AND public.creator_idr_balance(a.creator_id) >=
      CASE WHEN a.activation_paid_at IS NULL THEN 10000 ELSE p_minimum END
    ORDER BY a.saved_at LIMIT 50 FOR UPDATE OF a SKIP LOCKED
  LOOP
    balance := public.creator_idr_balance(account.creator_id);
    IF account.activation_paid_at IS NULL AND balance >= 10000 THEN
      UPDATE public.creator_payout_accounts SET activation_paid_at = now() WHERE creator_id = account.creator_id;
      balance := balance - 10000;
    END IF;
    IF balance >= p_minimum THEN
      INSERT INTO public.creator_payouts (creator_id, amount, bank_code, account_holder, account_number, account_saved_at)
        VALUES (account.creator_id, least(balance, 50000000), account.bank_code, account.account_holder, account.account_number, account.saved_at)
        ON CONFLICT DO NOTHING;
    END IF;
  END LOOP;
  RETURN QUERY SELECT * FROM public.creator_payouts
    WHERE status = 'queued' AND created_at > now() - interval '23 hours'
    ORDER BY created_at LIMIT 50;
END;
$$;

REVOKE ALL ON FUNCTION public.begin_xendit_subscription(uuid, uuid, uuid),
  public.record_xendit_cycle(uuid, text, text, integer, timestamptz), public.prepare_creator_payouts(integer),
  public.creator_idr_balance(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.begin_xendit_subscription(uuid, uuid, uuid),
  public.record_xendit_cycle(uuid, text, text, integer, timestamptz),
  public.prepare_creator_payouts(integer) TO service_role;
REVOKE ALL ON FUNCTION public.creator_idr_revenue(), public.creator_wallet() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.creator_idr_revenue(), public.creator_wallet() TO authenticated;

CREATE FUNCTION public.set_game_price_idr(p_game uuid, p_price integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF p_price IS NULL THEN RAISE EXCEPTION 'Price required'; END IF;
  UPDATE public.games SET price_idr = p_price
    WHERE id = p_game AND creator_id = (SELECT auth.uid());
  IF NOT FOUND THEN RAISE EXCEPTION 'Game not found'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.set_game_price_idr(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_game_price_idr(uuid, integer) TO authenticated;
