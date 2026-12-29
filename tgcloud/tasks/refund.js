import { refundPayment } from '../lib/billing.js';
export default async function ({ id, charge }) {
  await refundPayment(id, charge);
  return 'Refunded';
}
