import { database, env, equalSecret, json, validUuid } from '../_shared/payments.ts';

const validProviderId = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value);

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json({}, 405);
  try {
    if (!await equalSecret(request.headers.get('x-callback-token'), env('XENDIT_CALLBACK_TOKEN'))) return json({}, 401);
    const { event, business_id, data } = await request.json();
    if (business_id !== env('XENDIT_BUSINESS_ID')) return json({}, 401);
    const db = database();

    if (event === 'recurring.cycle.succeeded') {
      if (!validUuid(data?.reference_id) || data.currency !== 'IDR' || data.status !== 'SUCCEEDED' ||
          !Number.isSafeInteger(data.amount) || !validProviderId(data.id) || !validProviderId(data.plan_id) ||
          !Number.isFinite(Date.parse(data.scheduled_timestamp))) return json({}, 400);
      const { error } = await db.rpc('record_xendit_cycle', {
        p_ref: data.reference_id, p_plan: data.plan_id, p_cycle: data.id,
        p_amount: data.amount, p_scheduled: data.scheduled_timestamp,
      });
      if (error) throw error;
    } else if (event === 'recurring.plan.activated' || event === 'recurring.plan.inactivated') {
      if (!validUuid(data?.reference_id) || !validProviderId(data.id) || data.currency !== 'IDR') return json({}, 400);
      const update = db.from('xendit_subscriptions').update({
        status: event === 'recurring.plan.activated' ? 'active' : 'closed',
        provider_plan_id: data.id,
      }).eq('id', data.reference_id).eq('amount', data.amount)
        .or(`provider_plan_id.is.null,provider_plan_id.eq.${data.id}`);
      const { error } = await (event === 'recurring.plan.activated' ? update.neq('status', 'closed') : update);
      if (error) throw error;
    }
    return json({ received: true });
  } catch {
    console.error('Xendit subscription webhook failed');
    return json({}, 503);
  }
});
