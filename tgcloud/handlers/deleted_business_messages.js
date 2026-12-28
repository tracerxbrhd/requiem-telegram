import { receive } from '../lib/events.js';

export default async function (payload, ctx) {
  await receive(payload, ctx, 'delete');
}
