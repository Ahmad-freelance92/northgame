import { appUrl, database, json, ProviderError, validUuid, xendit } from '../_shared/payments.ts';

interface PaymentSession {
  payment_session_id: string;
  payment_link_url: string;
  expires_at: string;
  subscription_plan_id?: string;
  status: string;
}

Deno.serve(async (request) => {
  let headers: Record<string, string> = {};
  try {
    const app = appUrl();
    headers = {
      'Access-Control-Allow-Origin': app.origin,
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      Vary: 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'POST') return json({}, 405, headers);

    const token = request.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1];
    if (!token) return json({ message: 'Masuk untuk melanjutkan.' }, 401, headers);
    const db = database();
    const { data: { user }, error: authError } = await db.auth.getUser(token);
    if (authError || !user?.email || !user.email_confirmed_at) {
      return json({ message: 'Masuk dengan akun email terverifikasi.' }, 401, headers);
    }
    const input = await request.json();
    if (!validUuid(input.gameId)) return json({ message: 'Game tidak valid.' }, 400, headers);

    if (input.action === 'status' || input.action === 'cancel') {
      const { data: plan, error } = await db.from('xendit_subscriptions')
        .select('id,status,provider_plan_id').eq('subscriber_id', user.id).eq('game_id', input.gameId)
        .neq('status', 'closed').maybeSingle();
      if (error) throw error;
      if (input.action === 'status') return json({ status: plan?.status ?? 'none' }, 200, headers);
      if (!plan?.provider_plan_id) return json({ message: 'Langganan aktif belum ditemukan.' }, 409, headers);
      await xendit(`/recurring/plans/${encodeURIComponent(plan.provider_plan_id)}/deactivate`, {
        method: 'POST', headers: { 'api-version': '2026-01-01' },
      });
      const { error: closeError } = await db.from('xendit_subscriptions').update({ status: 'closed' }).eq('id', plan.id);
      if (closeError) throw closeError;
      return json({ status: 'closed' }, 200, headers);
    }

    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (name.length < 2 || name.length > 70) return json({ message: 'Isi nama pelanggan.' }, 400, headers);
    const { data: previous, error: previousError } = await db.from('xendit_subscriptions')
      .select('id,provider_session_id,expires_at').eq('subscriber_id', user.id).eq('game_id', input.gameId)
      .eq('status', 'pending').maybeSingle();
    if (previousError) throw previousError;
    if (previous?.provider_session_id && Date.parse(previous.expires_at) <= Date.now()) {
      const session = await xendit<PaymentSession>(`/sessions/${encodeURIComponent(previous.provider_session_id)}`);
      if (session.status === 'EXPIRED' || session.status === 'CANCELED') {
        const { error: expireError } = await db.from('xendit_subscriptions')
          .update({ status: 'closed' }).eq('id', previous.id).eq('status', 'pending');
        if (expireError) throw expireError;
      }
    }

    const id = crypto.randomUUID();
    const { data: plan, error } = await db.rpc('begin_xendit_subscription', {
      p_subscriber: user.id, p_game: input.gameId, p_request: id,
    });
    if (error) return json({ message: 'Game ini belum dapat dibeli lewat checkout.' }, 409, headers);
    if (plan.status === 'active') return json({ message: 'Langganan sudah aktif.' }, 409, headers);
    if (plan.checkout_url && Date.parse(plan.expires_at) > Date.now()) {
      return json({ url: plan.checkout_url }, 200, headers);
    }
    if (plan.id !== id) return json({ message: 'Sesi sedang diproses atau menunggu kedaluwarsa. Coba lagi nanti.' }, 409, headers);

    const returnUrl = new URL(app);
    returnUrl.searchParams.set('langganan', input.gameId);
    try {
      const session = await xendit<PaymentSession>('/sessions', {
        method: 'POST',
        body: JSON.stringify({
          reference_id: id,
          session_type: 'SUBSCRIPTION',
          mode: 'PAYMENT_LINK',
          country: 'ID',
          currency: 'IDR',
          amount: plan.amount,
          expires_at: plan.expires_at,
          customer: {
            reference_id: `npg${user.id.replaceAll('-', '')}`,
            type: 'INDIVIDUAL',
            email: user.email,
            individual_detail: { given_names: name.slice(0, 50) },
          },
          locale: 'id',
          description: 'Langganan bulanan NorthPineGame',
          subscription: { schedule: { interval: 'MONTH', interval_count: 1, timezone: 'Asia/Jakarta' }, failed_cycle_action: 'STOP' },
          success_return_url: returnUrl.href,
          cancel_return_url: returnUrl.href,
        }),
      });
      if (!session.payment_link_url || new URL(session.payment_link_url).protocol !== 'https:') throw new Error('Invalid checkout URL');
      const { error: saveError } = await db.from('xendit_subscriptions').update({
        checkout_url: session.payment_link_url,
        provider_session_id: session.payment_session_id,
        expires_at: session.expires_at || plan.expires_at,
        status: 'pending',
      }).eq('id', id).eq('status', 'creating');
      if (saveError) throw saveError;
      return json({ url: session.payment_link_url }, 200, headers);
    } catch (err) {
      if (err instanceof ProviderError && [400, 401, 403, 422].includes(err.status)) {
        await db.from('xendit_subscriptions').update({ status: 'closed' }).eq('id', id).eq('status', 'creating');
      }
      throw err;
    }
  } catch (error) {
    console.error('Checkout request could not be completed', error instanceof Error ? error.message : 'Database error');
    return json({ message: 'Layanan pembayaran belum dapat diproses. Coba lagi nanti.' }, 503, headers);
  }
});
