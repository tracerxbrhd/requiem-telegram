import { api, kv } from 'sdk';
import { clock, read } from './accounts.js';

const period = 30 * 86400;
const ledger = (id) => 'billing:' + id;
export const shop = async () => (await read('shop')) || { price: 0, support: '' };
export function expiry(rows = []) {
  return rows
    .filter((r) => !r.refund)
    .sort((a, b) => a.at - b.at)
    .reduce((until, r) => Math.max(until, r.at) + period, 0);
}
export const until = async (id) => expiry((await read(ledger(id))) || []);
export const premium = async (id) => (await until(id)) > clock();

export async function invoice(id, price, accepted) {
  const cfg = await shop();
  if (!cfg.price || cfg.price !== price || accepted !== true || (await premium(id)))
    throw new Error('ORDER');
  if (!(await kv.add('invoice:' + id, 1, { ttl: 5 }))) throw new Error('ORDER');
  const payload = 'plus:' + id + ':' + (await kv.incr('sales:seq', 1));
  await kv.set(payload, { id, price, at: clock() }, { ttl: 2592000 });
  return api.createInvoiceLink({
    title: 'Requiem Plus',
    description: '30 дней · 20 правил · 30 напоминаний · аналитика за 30 дней',
    payload,
    currency: 'XTR',
    provider_token: '',
    prices: [{ label: 'Plus', amount: price }],
  });
}

export async function checkout(q) {
  let ok = false;
  try {
    const id = q.from.id,
      p = q.invoice_payload;
    if (q.currency === 'XTR' && /^plus:\d+:\d+$/.test(p)) {
      const [order, cfg, paid] = await Promise.all([read(p), shop(), premium(id)]);
      if (
        !paid &&
        cfg.price &&
        order?.id === id &&
        order.price === q.total_amount &&
        cfg.price === order.price &&
        clock() - order.at < 900
      ) {
        const lock = 'check:' + p;
        ok = (await kv.add(lock, q.id, { ttl: 1800 })) || (await read(lock)) === q.id;
      }
    }
  } catch {
    ok = false;
  }
  return api.answerPreCheckoutQuery({
    pre_checkout_query_id: q.id,
    ok,
    ...(ok ? {} : { error_message: 'Счёт устарел или Plus уже активен. Проверь тариф.' }),
  });
}

// A single CAS records both charge identity and entitlement. Refunds take precedence.
export async function receipt(id, p, refund, at) {
  const charge = p.telegram_payment_charge_id;
  if (
    !charge ||
    p.currency !== 'XTR' ||
    !/^plus:\d+:\d+$/.test(p.invoice_payload) ||
    Number(p.invoice_payload.split(':')[1]) !== id
  )
    return false;
  const order = await read(p.invoice_payload);
  const key = ledger(id);
  for (let i = 0; i < 8; i++) {
    const old = await read(key);
    const rows = old || [];
    const found = rows.find((r) => r.charge === charge);
    if (found && (!refund || found.refund)) return false;
    if (
      found
        ? found.amount !== p.total_amount
        : !refund && (order?.id !== id || order.price !== p.total_amount)
    )
      return false;
    const entry = { charge, at, amount: p.total_amount, refund };
    const next = found ? rows.map((r) => (r === found ? { ...r, refund: true } : r)) : [...rows, entry];
    if ((await kv.compareAndSwap(key, old, next)).ok) return true;
  }
  throw new Error('PAYMENT_BUSY');
}
export async function refundPayment(id, charge) {
  const entry = (await read(ledger(id)))?.find((r) => r.charge === charge);
  if (!entry || entry.refund) throw new Error('CHARGE');
  await api.refundStarPayment({ user_id: id, telegram_payment_charge_id: charge });
  await receipt(
    id,
    {
      telegram_payment_charge_id: charge,
      total_amount: entry.amount,
      currency: 'XTR',
      invoice_payload: 'plus:' + id + ':0',
    },
    true,
    clock(),
  );
}
