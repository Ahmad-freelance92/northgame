import { payoutChannels, database, env, equalSecret, json, xendit } from '../_shared/payments.ts';

interface ProviderPayout { id: string; status: string; amount: number; currency: string; reference_id: string }
interface Job { id: string; amount?: number; provider_id?: string }
interface ProviderChannel {
  channel_code: string;
  channel_category: string;
  currency: string;
  amount_limits: { minimum: number; maximum: number; minimum_increment: number };
}
interface Destination {
  bank_code: string;
  account_holder: string;
  account_number: string;
  first_attempt: boolean;
}

function payoutStatus(status: string): string {
  switch (status) {
    case 'SUCCEEDED': return 'paid';
    case 'FAILED':
    case 'CANCELLED': return 'failed';
    case 'REVERSED': return 'reversed';
    default: return 'submitted';
  }
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return json({}, 405);
  try {
    if (!await equalSecret(request.headers.get('x-payout-job-secret'), env('PAYOUT_JOB_SECRET'))) return json({}, 401);
    const db = database();
    const minimum = Number(Deno.env.get('PAYOUT_MIN_IDR') ?? 50000);
    if (!Number.isSafeInteger(minimum) || minimum < 10000 || minimum > 50000000) {
      throw new Error('Payout minimum out of range');
    }
    const { data: queued, error } = await db.rpc('prepare_creator_payouts', { p_minimum: minimum });
    if (error) throw error;
    const { data: submitted, error: readError } = await db.from('creator_payouts')
      .select('id,provider_id,amount')
      .or('status.eq.submitted,and(status.eq.paid,created_at.gte.' + new Date(Date.now() - 7 * 86400000).toISOString() + ')')
      .order('checked_at', { ascending: true, nullsFirst: true }).limit(50);
    if (readError) throw readError;
    const jobs = [...queued, ...submitted] as Job[];
    let errors = 0;
    for (let i = 0; i < jobs.length; i += 10) {
      await Promise.all(jobs.slice(i, i + 10).map(async (job) => {
        try {
          let destination: Destination | undefined;
          let amount = job.amount;
          if (!job.provider_id) {
            const { data, error } = await db.rpc('claim_creator_payout', { p_id: job.id });
            if (error) throw error;
            if (!data?.length) return;
            destination = data[0] as Destination;
            amount = Number(data[0].amount);
          }
          const channel = destination && payoutChannels[destination.bank_code];
          if (!job.provider_id && (!channel || !destination)) {
            const { error } = await db.from('creator_payouts').update({ status: 'failed' }).eq('id', job.id).eq('status', 'queued');
            if (error) throw error;
            return;
          }
          if (channel && destination && !/^[0-9]{3}$/.test(destination.bank_code)) {
            const query = new URLSearchParams({ currency: 'IDR', channel_code: channel });
            const available = await xendit<ProviderChannel[]>(`/payouts_channels?${query}`, {}, 'XENDIT_PAYOUT_KEY');
            const limits = available.find((item) =>
              item.channel_code === channel && item.currency === 'IDR' && item.channel_category === 'EWALLET'
            )?.amount_limits;
            if (!limits || amount === undefined || !Number.isSafeInteger(amount) || amount < limits.minimum || amount > limits.maximum ||
              (limits.minimum_increment > 0 && amount % limits.minimum_increment !== 0)) {
              if (!destination.first_attempt) throw new Error('Wallet payout needs reconciliation');
              const { error } = await db.from('creator_payouts').update({ status: 'failed' })
                .eq('id', job.id).eq('status', 'queued');
              if (error) throw error;
              return;
            }
          }
          const payout = !destination && job.provider_id
            ? await xendit<ProviderPayout>(`/v2/payouts/${encodeURIComponent(job.provider_id)}`, {}, 'XENDIT_PAYOUT_KEY')
            : await xendit<ProviderPayout>('/v2/payouts', {
                method: 'POST',
                headers: { 'idempotency-key': job.id },
                body: JSON.stringify({
                  reference_id: job.id,
                  currency: 'IDR',
                  amount,
                  channel_code: channel,
                  channel_properties: { account_holder_name: destination?.account_holder, account_number: destination?.account_number },
                  description: destination?.bank_code.match(/^[0-9]{3}$/) ? 'Pencairan kreator NorthPineGame' : 'NorthPineGame',
                }),
              }, 'XENDIT_PAYOUT_KEY');
          if (payout.reference_id !== job.id || payout.currency !== 'IDR' || Number(payout.amount) !== Number(amount) || !payout.id) {
            throw new Error('Payout reply does not match the reserved amount');
          }
          const status = payoutStatus(payout.status);
          const predecessors = status === 'reversed' ? ['queued', 'submitted', 'paid'] : ['queued', 'submitted'];
          const { error } = await db.from('creator_payouts').update({
            status, provider_id: payout.id, checked_at: new Date().toISOString(),
          }).eq('id', job.id).in('status', predecessors);
          if (error) throw error;
          // Advance polling for previously settled payouts without regressing their status.
          if (status === 'paid') {
            const { error: checkError } = await db.from('creator_payouts').update({
              checked_at: new Date().toISOString(),
            }).eq('id', job.id).eq('status', 'paid');
            if (checkError) throw checkError;
          }
        } catch {
          errors += 1;
          console.error('Payout needs reconciliation', job.id);
          // A missing response leaves the reservation in place. Retrying uses the same key.
        }
      }));
    }
    return json({ processed: jobs.length, errors }, errors ? 502 : 200);
  } catch {
    console.error('Payout worker could not complete');
    return json({}, 503);
  }
});
