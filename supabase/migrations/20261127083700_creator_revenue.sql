ALTER TABLE public.games ADD COLUMN creator_id uuid REFERENCES auth.users(id);
ALTER TABLE public.games ALTER COLUMN creator_id SET DEFAULT auth.uid();
CREATE INDEX games_creator_id_idx ON public.games (creator_id);

DROP POLICY "games_insert_anon" ON public.games;
DROP POLICY "games_update_public" ON public.games;
DROP POLICY "games_delete_public" ON public.games;
REVOKE INSERT, UPDATE, DELETE ON public.games FROM anon, authenticated;
GRANT INSERT ON public.games TO authenticated;

CREATE POLICY games_insert_owner ON public.games FOR INSERT TO authenticated
WITH CHECK (creator_id = (SELECT auth.uid()) AND published AND plays = 0);
CREATE POLICY games_select_owner ON public.games FOR SELECT TO authenticated
USING (creator_id = (SELECT auth.uid()));

DROP POLICY "game_files_insert" ON storage.objects;
CREATE POLICY game_files_insert ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'game-files' AND lower(name) LIKE '%.html');

CREATE TABLE public.game_subscription_payments (
  payment_reference text PRIMARY KEY CHECK (length(trim(payment_reference)) > 0),
  game_id uuid NOT NULL REFERENCES public.games(id),
  creator_id uuid NOT NULL REFERENCES auth.users(id),
  subscriber_id uuid NOT NULL REFERENCES auth.users(id),
  gross_cents integer NOT NULL CHECK (gross_cents > 0),
  platform_cents integer GENERATED ALWAYS AS (gross_cents / 5) STORED,
  creator_cents integer GENERATED ALWAYS AS (gross_cents - gross_cents / 5) STORED,
  paid_at timestamptz NOT NULL,
  access_until timestamptz NOT NULL CHECK (access_until > paid_at)
);

CREATE INDEX subscription_payments_creator_idx ON public.game_subscription_payments (creator_id);
CREATE INDEX subscription_payments_access_idx ON public.game_subscription_payments (subscriber_id, game_id, access_until);

ALTER TABLE public.game_subscription_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.game_subscription_payments FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.record_game_subscription_payment(
  p_reference text, p_game uuid, p_subscriber uuid, p_gross_cents integer,
  p_paid_at timestamptz, p_access_until timestamptz
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_creator uuid;
BEGIN
  SELECT creator_id INTO v_creator FROM public.games WHERE id = p_game FOR SHARE;
  IF v_creator IS NULL THEN
    RAISE EXCEPTION 'Game must have an assigned creator';
  END IF;
  IF p_paid_at > now() THEN
    RAISE EXCEPTION 'Payment date must not be in the future';
  END IF;
  INSERT INTO public.game_subscription_payments
    (payment_reference, game_id, creator_id, subscriber_id, gross_cents, paid_at, access_until)
  VALUES
    (trim(p_reference), p_game, v_creator, p_subscriber, p_gross_cents, p_paid_at, p_access_until)
  ON CONFLICT (payment_reference) DO NOTHING;

  IF NOT FOUND AND NOT EXISTS (
    SELECT 1 FROM public.game_subscription_payments
    WHERE payment_reference = trim(p_reference)
      AND game_id = p_game AND subscriber_id = p_subscriber
      AND gross_cents = p_gross_cents AND paid_at = p_paid_at AND access_until = p_access_until
  ) THEN
    RAISE EXCEPTION 'Payment reference already has different details';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.record_game_subscription_payment(text, uuid, uuid, integer, timestamptz, timestamptz)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_game_subscription_payment(text, uuid, uuid, integer, timestamptz, timestamptz)
TO service_role;

CREATE FUNCTION public.creator_revenue()
RETURNS TABLE (
  game_id uuid, title text, active_subscribers bigint,
  gross_cents bigint, creator_cents bigint, platform_cents bigint
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  WITH relevant_games AS (
    SELECT id FROM public.games WHERE creator_id = (SELECT auth.uid())
    UNION
    SELECT p.game_id FROM public.game_subscription_payments p WHERE p.creator_id = (SELECT auth.uid())
  )
  SELECT g.id, g.title,
    count(DISTINCT p.subscriber_id) FILTER (WHERE p.access_until > now()),
    coalesce(sum(p.gross_cents), 0),
    coalesce(sum(p.creator_cents), 0),
    coalesce(sum(p.platform_cents), 0)
  FROM relevant_games r
  JOIN public.games g ON g.id = r.id
  LEFT JOIN public.game_subscription_payments p
    ON p.game_id = g.id AND p.creator_id = (SELECT auth.uid())
  GROUP BY g.id, g.title
  ORDER BY g.title, g.id;
$$;
REVOKE ALL ON FUNCTION public.creator_revenue() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.creator_revenue() TO authenticated;

CREATE FUNCTION public.has_game_subscription(p_game uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.game_subscription_payments
    WHERE subscriber_id = (SELECT auth.uid()) AND game_id = p_game AND access_until > now()
  );
$$;
REVOKE ALL ON FUNCTION public.has_game_subscription(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_game_subscription(uuid) TO authenticated;
