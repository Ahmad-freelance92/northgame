ALTER TABLE public.creator_payout_accounts
  ADD COLUMN verified_at timestamptz,
  DROP CONSTRAINT creator_payout_accounts_bank_code_check,
  ADD CONSTRAINT creator_payout_accounts_channel_check
    CHECK (bank_code IN ('002', '008', '009', '014', '022', '451', 'DANA', 'OVO', 'GOPAY', 'SHOPEEPAY')),
  ADD CONSTRAINT creator_payout_wallet_number_check
    CHECK (bank_code ~ '^[0-9]{3}$' OR account_number ~ '^08[1-9][0-9]{7,10}$');

ALTER TABLE public.creator_payouts ADD COLUMN first_attempt_at timestamptz, ADD COLUMN last_attempt_at timestamptz;
-- Earlier jobs may already have been sent even when the database has no response.
UPDATE public.creator_payouts SET first_attempt_at = created_at WHERE status IN ('queued', 'submitted');

REVOKE SELECT ON public.creator_payout_accounts FROM service_role;
REVOKE SELECT, UPDATE ON public.creator_payouts FROM service_role;
GRANT SELECT (id, provider_id, amount, status, created_at, checked_at),
  UPDATE (status, provider_id, checked_at) ON public.creator_payouts TO service_role;

CREATE FUNCTION public.payout_destination_ready(p_creator uuid, p_verified_at timestamptz)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT coalesce(p_verified_at <= now() - interval '24 hours', false)
    AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_creator AND u.email_confirmed_at IS NOT NULL)
    AND EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = p_creator AND f.factor_type = 'totp' AND f.status = 'verified'
      AND f.created_at <= p_verified_at);
$$;

CREATE OR REPLACE FUNCTION public.save_creator_payout_account(p_bank_code text, p_account_holder text, p_account_number text, p_accept_fee boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  creator uuid := auth.uid();
  channel text := upper(trim(p_bank_code));
  holder text := trim(p_account_holder);
  number text := trim(p_account_number);
  existing public.creator_payout_accounts;
  changed boolean;
BEGIN
  IF p_accept_fee IS DISTINCT FROM true THEN RAISE EXCEPTION 'Activation fee consent required'; END IF;
  IF (auth.jwt()->>'aal') IS DISTINCT FROM 'aal2'
    OR NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(coalesce(auth.jwt()->'amr', '[]'::jsonb)) method
      WHERE method->>'method' = 'mfa/totp'
        AND CASE WHEN method->>'timestamp' ~ '^[0-9]{1,12}$'
          THEN (method->>'timestamp')::bigint BETWEEN extract(epoch FROM now() - interval '5 minutes') AND extract(epoch FROM now()) + 10
          ELSE false END
    )
    OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id = creator AND email_confirmed_at IS NOT NULL)
    OR NOT EXISTS (SELECT 1 FROM auth.mfa_factors WHERE user_id = creator AND factor_type = 'totp' AND status = 'verified')
  THEN RAISE EXCEPTION 'Fresh authenticator verification required'; END IF;
  IF holder IS NULL OR holder ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'Invalid destination holder'; END IF;
  IF channel IN ('DANA', 'OVO', 'GOPAY', 'SHOPEEPAY') THEN
    number := regexp_replace(number, '^([+]62|62)', '0');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(creator::text, 42));
  SELECT * INTO existing FROM public.creator_payout_accounts WHERE creator_id = creator FOR UPDATE;
  changed := (existing.bank_code, existing.account_holder, existing.account_number) IS DISTINCT FROM (channel, holder, number);
  IF changed AND EXISTS (
    SELECT 1 FROM public.creator_payouts WHERE creator_id = creator AND status IN ('queued', 'submitted')
  ) THEN
    RAISE EXCEPTION 'Payout in progress';
  END IF;

  INSERT INTO public.creator_payout_accounts (creator_id, bank_code, account_holder, account_number, verified_at)
  VALUES (creator, channel, holder, number, now())
  ON CONFLICT (creator_id) DO UPDATE SET
    bank_code = EXCLUDED.bank_code, account_holder = EXCLUDED.account_holder, account_number = EXCLUDED.account_number,
    saved_at = CASE WHEN EXISTS (
      SELECT 1 FROM public.creator_payouts WHERE creator_id = creator AND status IN ('queued', 'submitted')
    ) THEN existing.saved_at ELSE now() END,
    verified_at = now();
END;
$$;

DROP FUNCTION public.creator_wallet();
CREATE FUNCTION public.creator_wallet()
RETURNS TABLE (balance bigint, bank_code text, last_digits text, activation_paid boolean, payout_history jsonb,
  available_at timestamptz, requires_verification boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT public.creator_idr_balance(u.id), a.bank_code, right(a.account_number, 4), a.activation_paid_at IS NOT NULL,
    coalesce((SELECT jsonb_agg(to_jsonb(h) ORDER BY h.created_at DESC) FROM (
      SELECT id, amount, status, created_at FROM public.creator_payouts
      WHERE creator_id = u.id ORDER BY created_at DESC LIMIT 20
    ) h), '[]'::jsonb),
    a.verified_at + interval '24 hours',
    a.creator_id IS NOT NULL AND (a.verified_at IS NULL OR NOT EXISTS (
      SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = u.id AND f.factor_type = 'totp'
        AND f.status = 'verified' AND f.created_at <= a.verified_at
    ))
  FROM (SELECT auth.uid() AS id) u
  LEFT JOIN public.creator_payout_accounts a ON a.creator_id = u.id;
$$;

DROP FUNCTION public.prepare_creator_payouts(integer);
CREATE FUNCTION public.prepare_creator_payouts(p_minimum integer)
RETURNS TABLE (id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  account public.creator_payout_accounts;
  balance bigint;
BEGIN
  IF p_minimum IS NULL OR p_minimum NOT BETWEEN 10000 AND 50000000 THEN RAISE EXCEPTION 'Invalid payout minimum'; END IF;
  FOR account IN
    SELECT a.* FROM public.creator_payout_accounts a
    WHERE public.payout_destination_ready(a.creator_id, a.verified_at)
    AND NOT EXISTS (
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
        VALUES (account.creator_id, least(balance, CASE WHEN account.bank_code ~ '^[0-9]{3}$' THEN 50000000 ELSE 2000000 END), account.bank_code, account.account_holder, account.account_number, account.saved_at)
        ON CONFLICT DO NOTHING;
    END IF;
  END LOOP;
  RETURN QUERY SELECT p.id FROM public.creator_payouts p
    JOIN public.creator_payout_accounts a ON a.creator_id = p.creator_id
    WHERE p.status = 'queued' AND coalesce(p.first_attempt_at, now()) > now() - interval '23 hours'
      AND public.payout_destination_ready(a.creator_id, a.verified_at)
    ORDER BY p.created_at LIMIT 50;
END;
$$;


CREATE FUNCTION public.claim_creator_payout(p_id uuid)
RETURNS TABLE (id uuid, amount bigint, bank_code text, account_holder text, account_number text, first_attempt boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  account public.creator_payout_accounts;
  job public.creator_payouts;
BEGIN
  SELECT a.* INTO account FROM public.creator_payout_accounts a
    JOIN public.creator_payouts p ON p.creator_id = a.creator_id WHERE p.id = p_id FOR UPDATE OF a;
  IF NOT FOUND OR NOT public.payout_destination_ready(account.creator_id, account.verified_at) THEN RETURN; END IF;

  SELECT p.* INTO job FROM public.creator_payouts p WHERE p.id = p_id AND p.status = 'queued' FOR UPDATE;
  IF NOT FOUND OR job.provider_id IS NOT NULL OR job.first_attempt_at <= now() - interval '23 hours'
    OR job.last_attempt_at > now() - interval '2 minutes'
    OR (job.bank_code, job.account_holder, job.account_number, job.account_saved_at)
       IS DISTINCT FROM (account.bank_code, account.account_holder, account.account_number, account.saved_at)
  THEN RETURN; END IF;

  UPDATE public.creator_payouts p SET first_attempt_at = coalesce(p.first_attempt_at, now()), last_attempt_at = now() WHERE p.id = p_id;
  RETURN QUERY SELECT job.id, job.amount, job.bank_code, job.account_holder, job.account_number, job.first_attempt_at IS NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.payout_destination_ready(uuid, timestamptz), public.claim_creator_payout(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_creator_payout(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.prepare_creator_payouts(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_creator_payouts(integer) TO service_role;
REVOKE ALL ON FUNCTION public.creator_wallet() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.creator_wallet() TO authenticated;
