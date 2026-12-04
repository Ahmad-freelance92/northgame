CREATE TABLE public.creator_payout_accounts (
  creator_id uuid PRIMARY KEY REFERENCES auth.users(id),
  bank_code text NOT NULL CHECK (bank_code IN ('002', '008', '009', '014', '022', '451')),
  account_holder text NOT NULL CHECK (char_length(account_holder) BETWEEN 2 AND 120),
  account_number text NOT NULL CHECK (account_number ~ '^[0-9]{5,25}$'),
  saved_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.creator_payout_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.creator_payout_accounts FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.creator_payout_accounts TO service_role;

CREATE FUNCTION public.save_creator_payout_account(p_bank_code text, p_account_holder text, p_account_number text, p_accept_fee boolean)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF p_accept_fee IS DISTINCT FROM true THEN RAISE EXCEPTION 'Activation fee consent required'; END IF;
  INSERT INTO public.creator_payout_accounts (creator_id, bank_code, account_holder, account_number)
  VALUES (auth.uid(), trim(p_bank_code), trim(p_account_holder), trim(p_account_number))
  ON CONFLICT (creator_id) DO UPDATE
    SET bank_code = EXCLUDED.bank_code,
        account_holder = EXCLUDED.account_holder,
        account_number = EXCLUDED.account_number,
        saved_at = now();
END;
$$;

CREATE FUNCTION public.creator_payout_account()
RETURNS TABLE (bank_code text, last_digits text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT a.bank_code, right(a.account_number, 4)
  FROM public.creator_payout_accounts a
  WHERE a.creator_id = (SELECT auth.uid());
$$;

REVOKE ALL ON FUNCTION public.save_creator_payout_account(text, text, text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.creator_payout_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_creator_payout_account(text, text, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.creator_payout_account() TO authenticated;
