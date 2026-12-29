import { checkout } from '../lib/billing.js';
export default async function (query) {
  await checkout(query);
}
